import { useRef } from 'react';
import type { CSSProperties } from 'react';
import type { Spot } from '../engine/edit.ts';
import { apply, invert } from '../engine/frame.ts';
import type { Matrix } from '../engine/frame.ts';
import { spotRadius } from '../engine/renderer.ts';
import type { View } from './Stage.tsx';

interface Props {
    spots: Spot[];
    chosen: number | null;
    toSource: Matrix;
    source: { width: number; height: number };
    view: View;
    onChoose: (id: number) => void;
    onMove: (id: number, x: number, y: number) => void;
    onSeal: () => void;
}

/** Точки выборочной правки. Место хранится на исходном снимке, поэтому обрезка их не сдвигает. */
export function Spots({ spots, chosen, toSource, source, view, onChoose, onMove, onSeal }: Props) {
    const drag = useRef<{ x: number; y: number; from: [number, number] } | null>(null);
    const toOutput = invert(toSource);
    return spots.map((spot, i) => {
        const [x, y] = apply(toOutput, spot.x, spot.y);
        if (x < 0 || x > 1 || y < 0 || y > 1) return null;
        const radius = spotRadius(spot, toOutput, source.width, source.height, view.width, view.height);
        const active = spot.id === chosen;
        const move = (nextX: number, nextY: number) => {
            const inside = (value: number) => Math.min(1, Math.max(0, value));
            onMove(spot.id, ...apply(toSource, inside(nextX), inside(nextY)));
        };
        return (
            <div key={spot.id} className="spot" style={{ left: `${x * 100}%`, top: `${y * 100}%`, '--zoom': view.zoom } as CSSProperties}>
                {active && <i className="spot__reach" style={{ width: radius * 2, height: radius * 2 }} />}
                <button
                    type="button"
                    className="spot__dot"
                    aria-label={`Point ${i + 1}`}
                    aria-pressed={active}
                    onPointerDown={event => {
                        event.stopPropagation();
                        event.currentTarget.setPointerCapture(event.pointerId);
                        drag.current = { x: event.clientX, y: event.clientY, from: [x, y] };
                        onChoose(spot.id);
                    }}
                    onPointerMove={event => {
                        const now = drag.current;
                        if (!now) return;
                        move(now.from[0] + (event.clientX - now.x) / (view.width * view.zoom), now.from[1] + (event.clientY - now.y) / (view.height * view.zoom));
                    }}
                    onPointerUp={() => {
                        drag.current = null;
                        onSeal();
                    }}
                    onFocus={() => onChoose(spot.id)}
                    onKeyDown={event => {
                        const step = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[event.key];
                        if (!step) return;
                        event.preventDefault();
                        move(x + step[0], y + step[1]);
                    }}
                    onKeyUp={onSeal}
                >
                    {i + 1}
                </button>
            </div>
        );
    });
}
