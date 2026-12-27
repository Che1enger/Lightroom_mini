import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { Crop } from '../engine/edit.ts';
import { keepInside, resizeCrop } from '../engine/frame.ts';

const HANDLES: [name: string, dirX: number, dirY: number][] = [
    ['top left corner', -1, -1], ['top edge', 0, -1], ['top right corner', 1, -1], ['right edge', 1, 0],
    ['bottom right corner', 1, 1], ['bottom edge', 0, 1], ['bottom left corner', -1, 1], ['left edge', -1, 0],
];
const STEPS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

interface Props {
    crop: Crop;
    ratio: number | null;
    width: number;
    height: number;
    onChange: (crop: Crop) => void;
    onSeal: () => void;
}

/** Рамка обрезки: углы и края тянутся, середина двигается. */
export function CropFrame({ crop, ratio, width, height, onChange, onSeal }: Props) {
    const drag = useRef<{ x: number; y: number; crop: Crop } | null>(null);
    const change = (from: Crop, dirX: number, dirY: number, dx: number, dy: number) =>
        onChange(dirX || dirY ? resizeCrop(from, dirX, dirY, dx, dy, ratio) : keepInside({ ...from, x: from.x + dx, y: from.y + dy }));

    const grip = (dirX: number, dirY: number) => ({
        onPointerDown: (event: PointerEvent) => {
            event.stopPropagation();
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { x: event.clientX, y: event.clientY, crop };
        },
        onPointerMove: (event: PointerEvent) => {
            const now = drag.current;
            if (now) change(now.crop, dirX, dirY, (event.clientX - now.x) / width, (event.clientY - now.y) / height);
        },
        onPointerUp: () => {
            drag.current = null;
            onSeal();
        },
        onPointerCancel: () => {
            drag.current = null;
            onSeal();
        },
        onKeyDown: (event: KeyboardEvent) => {
            const step = STEPS[event.key];
            if (!step) return;
            event.preventDefault();
            event.stopPropagation();
            change(crop, dirX, dirY, step[0] * 0.01, step[1] * 0.01);
        },
        onKeyUp: onSeal,
    });

    return (
        <div className="crop">
            <div className="crop__frame" style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${crop.h * 100}%` }}>
                <button type="button" className="crop__body" aria-label="Move the frame" {...grip(0, 0)} />
                {HANDLES.map(([name, dirX, dirY]) => (
                    <button key={name} type="button" className={dirX && dirY ? 'crop__corner' : 'crop__edge'} data-x={dirX} data-y={dirY} aria-label={`Drag the ${name}`} {...grip(dirX, dirY)} />
                ))}
            </div>
        </div>
    );
}
