import type { CSSProperties, ReactNode } from 'react';

interface Props {
    label: string;
    title?: ReactNode;
    value: number;
    min: number;
    max: number;
    /** Откуда идёт заливка. */
    zero?: number;
    /** Куда возвращает Reset; обычно туда же. */
    rest?: number;
    unit?: string;
    track?: string;
    onChange: (value: number) => void;
    onSeal: () => void;
}

/** Шкала Snapseed: деления, жёлтая заливка от нуля и треугольник. Управляет ею обычный input range. */
export function Scale({ label, title, value, min, max, zero = 0, rest = zero, unit = '', track, onChange, onSeal }: Props) {
    const part = (number: number) => (number - min) / (max - min);
    const reset = () => {
        onSeal();
        onChange(rest);
        onSeal();
    };
    const style = { '--p': part(value), '--from': part(zero) } as CSSProperties;
    return (
        <div className="scale">
            <div className="scale__row">
                {title ?? <span>{label}</span>}
                <output>
                    {min < 0 && value > 0 ? '+' : ''}
                    {value}
                    {unit}
                </output>
                <button type="button" className="text-button" hidden={value === rest} onClick={reset}>
                    Reset
                </button>
            </div>
            <div className={track ? 'scale__track scale__track--paint' : 'scale__track'} style={track ? { ...style, background: track } : style}>
                {!track && <i className="scale__fill" />}
                <i className="scale__pointer" />
                <input
                    type="range"
                    min={min}
                    max={max}
                    value={value}
                    aria-label={label}
                    onChange={event => onChange(Number(event.target.value))}
                    onPointerUp={onSeal}
                    onKeyUp={onSeal}
                    onBlur={onSeal}
                    onDoubleClick={reset}
                />
            </div>
        </div>
    );
}
