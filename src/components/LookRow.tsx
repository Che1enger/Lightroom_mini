import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { emptyEdit } from '../engine/edit.ts';
import type { Frame } from '../engine/edit.ts';
import { turnedSize } from '../engine/frame.ts';
import type { Look } from '../engine/looks.ts';
import type { PhotoRenderer } from '../engine/renderer.ts';
import { Icon } from './Icon.tsx';
import { ToolButton, ToolRow } from './Tools.tsx';

const SIDE = 104;

interface Props {
    renderer: RefObject<PhotoRenderer | null>;
    version: number;
    frame: Frame;
    looks: Look[];
    chosen: string | null;
    onChoose: (id: string | null) => void;
    onSave: () => void;
    canSave: boolean;
}

/** Образы показаны на самом снимке: каждая миниатюра проходит ту же обработку, что и он. */
export function LookRow({ renderer, version, frame, looks, chosen, onChoose, onSave, canSave }: Props) {
    const canvases = useRef(new Map<string, HTMLCanvasElement>());

    useEffect(() => {
        const engine = renderer.current;
        if (!engine || !version) return;
        const [w, h] = turnedSize(frame, engine.width, engine.height);
        const { crop } = frame;
        const side = Math.min(crop.w * w, crop.h * h);
        const [sw, sh] = [side / w, side / h];
        const square = { x: crop.x + (crop.w - sw) / 2, y: crop.y + (crop.h - sh) / 2, w: sw, h: sh };
        const edit = { ...emptyEdit(), frame: { ...frame, crop: square } };
        const queue: (Look | undefined)[] = [undefined, ...looks];
        let id = 0;
        // По одной за кадр, чтобы вкладка открывалась сразу.
        const next = () => {
            const look = queue.shift();
            canvases.current.get(look?.id ?? '')?.getContext('2d')?.putImageData(engine.thumbnail(edit, look, SIDE, SIDE), 0, 0);
            if (queue.length) id = requestAnimationFrame(next);
        };
        id = requestAnimationFrame(next);
        return () => cancelAnimationFrame(id);
    }, [renderer, version, frame, looks]);

    const art = (id: string) => (
        <canvas
            className="look"
            width={SIDE}
            height={SIDE}
            ref={canvas => {
                if (canvas) canvases.current.set(id, canvas);
                else canvases.current.delete(id);
            }}
        />
    );
    return (
        <ToolRow label="Looks">
            <ToolButton label="None" art={art('')} pressed={!chosen} onClick={() => onChoose(null)} />
            {looks.map(({ id, label }) => (
                <ToolButton key={id} label={label} art={art(id)} pressed={chosen === id} onClick={() => onChoose(id)} />
            ))}
            <ToolButton label="Save look" art={<span className="look look--add"><Icon name="plus" /></span>} disabled={!canSave} onClick={onSave} />
        </ToolRow>
    );
}
