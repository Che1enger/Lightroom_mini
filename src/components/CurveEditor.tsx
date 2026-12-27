import { useMemo, useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { curveThrough } from '../engine/curves.ts';
import type { Channel, CurvePoint } from '../engine/edit.ts';

export const CHANNEL_COLORS: Record<Channel, string> = { rgb: '#f0f1eb', red: '#ff5a52', green: '#2fcf8a', blue: '#4aa8ff', luma: '#fcba00' };
export const CHANNEL_LABELS: Record<Channel, string> = { rgb: 'RGB', red: 'Red', green: 'Green', blue: 'Blue', luma: 'Luma' };

const GAP = 0.02; // точки не слипаются
const REACH = 24; // насколько мимо точки можно попасть, px
const THROW = 36; // оттащили точку за край настолько — она удаляется, px
const MAX_POINTS = 12;

interface Props {
    size: number;
    channel: Channel;
    points: CurvePoint[];
    bins: Float32Array[] | null;
    chosen: number | null;
    onChoose: (index: number | null) => void;
    onChange: (points: CurvePoint[]) => void;
    onSeal: () => void;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function hills(bins: Float32Array, size: number) {
    // Корень сглаживает пики: иначе один чёрный угол снимка прижал бы остальное ко дну.
    const top = Math.max(...bins.subarray(1, 63), 1);
    const steps = [...bins].map((count, i) => `L${((i + 0.5) / 64) * size},${size - Math.min(1, Math.sqrt(count / top)) * size * 0.55}`);
    return `M0,${size}${steps.join('')}L${size},${size}Z`;
}

/** Кривая поверх снимка, как в Snapseed. Точка добавляется касанием и удаляется, если вытащить её за край. */
export function CurveEditor({ size, channel, points, bins, chosen, onChoose, onChange, onSeal }: Props) {
    const svg = useRef<SVGSVGElement>(null);
    const drag = useRef<{ index: number; dx: number; dy: number; rest: CurvePoint[] } | null>(null);
    const curve = useMemo(() => curveThrough(points), [points]);
    const line = useMemo(
        () => Array.from({ length: 101 }, (_, i) => `${i ? 'L' : 'M'}${(i / 100) * size},${(1 - curve(i / 100)) * size}`).join(''),
        [curve, size],
    );
    const color = CHANNEL_COLORS[channel];

    const at = (event: PointerEvent) => {
        const box = svg.current!.getBoundingClientRect();
        return [(event.clientX - box.left) / box.width, 1 - (event.clientY - box.top) / box.height] as const;
    };
    const move = (list: CurvePoint[], index: number, x: number, y: number) => {
        const min = index ? list[index - 1][0] + GAP : 0;
        const max = index < list.length - 1 ? list[index + 1][0] - GAP : 1;
        return list.map((point, i): CurvePoint => (i === index ? [clamp(x, min, max), clamp(y, 0, 1)] : point));
    };
    const remove = (index: number) => {
        if (index === 0 || index === points.length - 1) return;
        onChange(points.filter((_, i) => i !== index));
        onChoose(null);
    };
    const press = (event: KeyboardEvent, index: number) => {
        const step = event.shiftKey ? 0.05 : 0.01;
        const [x, y] = points[index];
        const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
        if (moves[event.key]) onChange(move(points, index, x + moves[event.key][0], y + moves[event.key][1]));
        else if (event.key === 'Delete' || event.key === 'Backspace') remove(index);
        else return;
        event.preventDefault();
    };

    return (
        <div className="curve" style={{ width: size, height: size }} onPointerDown={event => event.stopPropagation()}>
            <svg
                ref={svg}
                viewBox={`0 0 ${size} ${size}`}
                onPointerDown={event => {
                    event.currentTarget.setPointerCapture(event.pointerId);
                    const [x, y] = at(event);
                    const far = points.map(([px, py]) => Math.hypot(px - x, py - y) * size);
                    let index = far.indexOf(Math.min(...far));
                    let list = points;
                    if (far[index] > REACH) {
                        index = points.findIndex(([px]) => px > x);
                        const free = index > 0 && x - points[index - 1][0] > GAP && points[index][0] - x > GAP;
                        if (!free || points.length >= MAX_POINTS) return;
                        // Новая точка встаёт на линию, поэтому касание само по себе ничего не портит.
                        list = points.toSpliced(index, 0, [x, curve(x)]);
                        onChange(list);
                    }
                    drag.current = { index, dx: list[index][0] - x, dy: list[index][1] - y, rest: list };
                    onChoose(index);
                }}
                onPointerMove={event => {
                    const now = drag.current;
                    if (!now) return;
                    const [x, y] = at(event);
                    const out = THROW / size;
                    const inner = now.index > 0 && now.index < now.rest.length - 1;
                    if (inner && (x < -out || x > 1 + out || y < -out || y > 1 + out)) {
                        onChange(now.rest.filter((_, i) => i !== now.index));
                        onChoose(null);
                    } else {
                        onChange(move(now.rest, now.index, x + now.dx, y + now.dy));
                        onChoose(now.index);
                    }
                }}
                onPointerUp={() => {
                    // Точку, которую только что трогали, дальше можно двигать стрелками.
                    if (drag.current) svg.current!.querySelectorAll('circle')[chosen ?? -1]?.focus({ preventScroll: true });
                    drag.current = null;
                    onSeal();
                }}
                onPointerCancel={() => {
                    drag.current = null;
                    onSeal();
                }}
            >
                {bins && channel === 'rgb' && [1, 2, 3].map(i => <path key={i} className="curve__hill" d={hills(bins[i - 1], size)} fill={Object.values(CHANNEL_COLORS)[i]} />)}
                {bins && channel !== 'rgb' && <path className="curve__hill" d={hills(bins[['red', 'green', 'blue', 'luma'].indexOf(channel)], size)} fill={color} />}
                <path className="curve__grid" d={[1, 2, 3].map(i => `M${(size * i) / 4},0V${size}M0,${(size * i) / 4}H${size}`).join('')} />
                <path className="curve__grid" d={`M0,${size}L${size},0`} />
                <path className="curve__shade" d={line} />
                <path className="curve__line" d={line} stroke={color} />
                {points.map(([x, y], i) => (
                    <circle
                        key={i}
                        className="curve__point"
                        cx={x * size}
                        cy={(1 - y) * size}
                        r={chosen === i ? 9 : 7}
                        fill={chosen === i ? color : '#121212'}
                        stroke={color}
                        tabIndex={0}
                        role="slider"
                        aria-label={`${CHANNEL_LABELS[channel]} curve, point ${i + 1}`}
                        aria-valuenow={Math.round(y * 255)}
                        aria-valuemin={0}
                        aria-valuemax={255}
                        aria-valuetext={`input ${Math.round(x * 255)}, output ${Math.round(y * 255)}`}
                        onFocus={() => onChoose(i)}
                        onKeyDown={event => press(event, i)}
                        onKeyUp={onSeal}
                        onDoubleClick={() => remove(i)}
                    />
                ))}
            </svg>
        </div>
    );
}
