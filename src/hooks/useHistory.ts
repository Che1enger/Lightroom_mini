import { useCallback, useReducer } from 'react';

const LIMIT = 100;

interface State<T> {
    past: T[];
    present: T;
    future: T[];
    tag: string | null;
}
type Action<T> =
    | { type: 'change'; next: (now: T) => T; tag: string | null }
    | { type: 'undo' | 'redo' | 'seal' }
    | { type: 'reset'; value: T };

function reduce<T>(state: State<T>, action: Action<T>): State<T> {
    const { past, present, future, tag } = state;
    switch (action.type) {
        case 'change': {
            const next = action.next(present);
            if (next === present) return state;
            // Пока тянут один ползунок, все промежуточные значения — это один шаг истории.
            const same = action.tag !== null && action.tag === tag;
            return { past: same ? past : [...past, present].slice(-LIMIT), present: next, future: [], tag: action.tag };
        }
        case 'undo':
            return past.length ? { past: past.slice(0, -1), present: past.at(-1)!, future: [present, ...future], tag: null } : state;
        case 'redo':
            return future.length ? { past: [...past, present], present: future[0], future: future.slice(1), tag: null } : state;
        case 'seal':
            return tag === null ? state : { ...state, tag: null };
        case 'reset':
            return { past: [], present: action.value, future: [], tag: null };
    }
}

/** Правки с отменой и возвратом. */
export function useHistory<T>(initial: () => T) {
    const [state, dispatch] = useReducer(reduce<T>, null, () => ({ past: [], present: initial(), future: [], tag: null }) as State<T>);
    return {
        value: state.present,
        canUndo: state.past.length > 0,
        canRedo: state.future.length > 0,
        /** tag склеивает подряд идущие изменения в один шаг, пока не вызван seal. */
        change: useCallback((next: (now: T) => T, tag: string | null = null) => dispatch({ type: 'change', next, tag }), []),
        seal: useCallback(() => dispatch({ type: 'seal' }), []),
        undo: useCallback(() => dispatch({ type: 'undo' }), []),
        redo: useCallback(() => dispatch({ type: 'redo' }), []),
        reset: useCallback((value: T) => dispatch({ type: 'reset', value }), []),
    };
}
