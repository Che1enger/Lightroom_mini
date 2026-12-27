import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { Edit } from '../engine/edit.ts';
import { outputSize } from '../engine/frame.ts';
import type { Look } from '../engine/looks.ts';
import type { PhotoRenderer } from '../engine/renderer.ts';

export interface View {
    /** Размер снимка на экране без увеличения, в пикселях страницы. */
    width: number;
    height: number;
    zoom: number;
}
interface Props {
    renderer: RefObject<PhotoRenderer | null>;
    canvas: RefObject<HTMLCanvasElement | null>;
    version: number;
    edit: Edit;
    look: Look | undefined;
    plain: boolean;
    /** Можно ли сейчас увеличивать: при обрезке и кривых снимок стоит на месте. */
    zoomable: boolean;
    /** Проводят пальцем по снимку. Доля ширины со знаком; null — жест отменён. */
    onSwipe: ((part: number | null) => void) | null;
    onSwipeEnd: () => void;
    onTap: ((x: number, y: number) => void) | null;
    /** Слой в координатах снимка: увеличивается вместе с ним. */
    children: (view: View) => ReactNode;
    /** Слой поверх сцены. */
    overlay?: (stage: { width: number; height: number }) => ReactNode;
}

const TAP_SHIFT = 6;
const MAX_ZOOM = 8;
const MAX_SIDE = 3072;
const DOUBLE_TAP = 300;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

type Gesture =
    | { kind: 'press' | 'swipe' | 'pan'; x: number; y: number; fromX: number; fromY: number }
    | { kind: 'pinch'; distance: number; x: number; y: number; from: { zoom: number; x: number; y: number } };

export function Stage({ renderer, canvas, version, edit, look, plain, zoomable, onSwipe, onSwipeEnd, onTap, children, overlay }: Props) {
    const box = useRef<HTMLDivElement>(null);
    const [area, setArea] = useState({ width: 0, height: 0 });
    const [place, setPlace] = useState({ zoom: 1, x: 0, y: 0 });
    const pointers = useRef(new Map<number, { x: number; y: number }>());
    const gesture = useRef<Gesture | null>(null);
    const lastTap = useRef(0);
    const space = useRef(false);

    useLayoutEffect(() => {
        const observer = new ResizeObserver(([entry]) => setArea({ width: entry.contentRect.width, height: entry.contentRect.height }));
        observer.observe(box.current!);
        return () => observer.disconnect();
    }, []);

    const [outWidth, outHeight] = renderer.current ? outputSize(edit.frame, renderer.current.width, renderer.current.height) : [1, 1];
    const fit = Math.min(area.width / outWidth, area.height / outHeight);
    const width = outWidth * fit;
    const height = outHeight * fit;
    const { zoom } = zoomable ? place : { zoom: 1 };

    // Снимок перерисовывается крупнее ступенями, а не на каждом шаге колеса.
    const detail = 2 ** Math.ceil(Math.log2(Math.max(zoom, 1)));
    const wanted = Math.max(width, height) * Math.min(devicePixelRatio, 2) * detail;
    const side = Math.min(wanted, Math.max(outWidth, outHeight, 1400), MAX_SIDE);
    const scale = side / Math.max(outWidth, outHeight);
    const [pixelWidth, pixelHeight] = [Math.max(1, Math.round(outWidth * scale)), Math.max(1, Math.round(outHeight * scale))];

    useEffect(() => {
        if (!version || !area.width) return;
        const id = requestAnimationFrame(() => renderer.current?.render(edit, look, { width: pixelWidth, height: pixelHeight, plain }));
        return () => cancelAnimationFrame(id);
    }, [renderer, version, edit, look, plain, pixelWidth, pixelHeight, area.width]);

    useEffect(() => setPlace({ zoom: 1, x: 0, y: 0 }), [version, zoomable]);

    const settle = (next: { zoom: number; x: number; y: number }) => {
        const z = clamp(next.zoom, 1, MAX_ZOOM);
        const [roomX, roomY] = [Math.max(0, (width * z - area.width) / 2 + 40), Math.max(0, (height * z - area.height) / 2 + 40)];
        setPlace(z === 1 ? { zoom: 1, x: 0, y: 0 } : { zoom: z, x: clamp(next.x, -roomX, roomX), y: clamp(next.y, -roomY, roomY) });
    };
    const fromCenter = (x: number, y: number) => {
        const rect = box.current!.getBoundingClientRect();
        return { x: x - rect.left - rect.width / 2, y: y - rect.top - rect.height / 2 };
    };
    const zoomAt = (x: number, y: number, factor: number) => {
        const point = fromCenter(x, y);
        const z = clamp(place.zoom * factor, 1, MAX_ZOOM);
        const k = z / place.zoom;
        settle({ zoom: z, x: point.x - (point.x - place.x) * k, y: point.y - (point.y - place.y) * k });
    };

    // React вешает wheel пассивно, а страницу здесь прокручивать нельзя.
    const wheel = useRef<(event: WheelEvent) => void>(() => {});
    wheel.current = event => {
        event.preventDefault();
        if (zoomable) zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002)));
    };
    useEffect(() => {
        const element = box.current!;
        const onWheel = (event: WheelEvent) => wheel.current(event);
        const onKey = (event: KeyboardEvent) => {
            if (event.code === 'Space') space.current = event.type === 'keydown';
        };
        element.addEventListener('wheel', onWheel, { passive: false });
        addEventListener('keydown', onKey);
        addEventListener('keyup', onKey);
        return () => {
            element.removeEventListener('wheel', onWheel);
            removeEventListener('keydown', onKey);
            removeEventListener('keyup', onKey);
        };
    }, []);

    const pinch = () => {
        const [a, b] = [...pointers.current.values()];
        const middle = fromCenter((a.x + b.x) / 2, (a.y + b.y) / 2);
        return { distance: Math.hypot(a.x - b.x, a.y - b.y), ...middle };
    };

    return (
        <div
            ref={box}
            className={onSwipe ? 'stage stage--swipe' : 'stage'}
            onPointerDown={event => {
                if (event.button === 2) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
                if (pointers.current.size === 2 && zoomable) {
                    if (gesture.current?.kind === 'swipe') onSwipe?.(null);
                    gesture.current = { kind: 'pinch', ...pinch(), from: place };
                } else if (pointers.current.size === 1) {
                    const hand = zoomable && place.zoom > 1 && (event.button === 1 || space.current || !onSwipe);
                    gesture.current = { kind: hand ? 'pan' : 'press', x: event.clientX, y: event.clientY, fromX: place.x, fromY: place.y };
                }
            }}
            onPointerMove={event => {
                const now = gesture.current;
                if (!now || !pointers.current.has(event.pointerId)) return;
                pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
                if (now.kind === 'pinch') {
                    if (pointers.current.size < 2) return;
                    const { distance, x, y } = pinch();
                    const z = clamp((now.from.zoom * distance) / now.distance, 1, MAX_ZOOM);
                    const k = z / now.from.zoom;
                    settle({ zoom: z, x: x - (now.x - now.from.x) * k, y: y - (now.y - now.from.y) * k });
                    return;
                }
                const [dx, dy] = [event.clientX - now.x, event.clientY - now.y];
                if (now.kind === 'pan') settle({ zoom: place.zoom, x: now.fromX + dx, y: now.fromY + dy });
                else if (now.kind === 'swipe') onSwipe?.(dx / Math.min(area.width, 700));
                else if (onSwipe && Math.abs(dx) > TAP_SHIFT) gesture.current = { ...now, kind: 'swipe', x: event.clientX };
            }}
            onPointerUp={event => {
                pointers.current.delete(event.pointerId);
                const now = gesture.current;
                if (pointers.current.size) return;
                gesture.current = null;
                if (now?.kind === 'swipe') onSwipeEnd();
                if (now?.kind !== 'press' || Math.hypot(event.clientX - now.x, event.clientY - now.y) > TAP_SHIFT) return;
                const point = fromCenter(event.clientX, event.clientY);
                const [x, y] = [(point.x - place.x) / (width * zoom) + 0.5, (point.y - place.y) / (height * zoom) + 0.5];
                if (onTap) {
                    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) onTap(x, y);
                } else if (zoomable && event.timeStamp - lastTap.current < DOUBLE_TAP) {
                    if (place.zoom > 1) settle({ zoom: 1, x: 0, y: 0 });
                    else zoomAt(event.clientX, event.clientY, 2.5);
                    lastTap.current = 0;
                } else lastTap.current = event.timeStamp;
            }}
            onPointerCancel={event => {
                pointers.current.delete(event.pointerId);
                if (gesture.current?.kind === 'swipe') onSwipeEnd();
                gesture.current = null;
            }}
        >
            <div className="sheet" style={{ width, height, transform: `translate(${zoomable ? place.x : 0}px, ${zoomable ? place.y : 0}px) scale(${zoom})` }}>
                <canvas ref={canvas} role="img" aria-label="Your photo with the edits applied" />
                {area.width > 0 && children({ width, height, zoom })}
            </div>
            {area.width > 0 && overlay?.(area)}
            {zoom > 1 && (
                <button type="button" className="zoom" onPointerDown={event => event.stopPropagation()} onClick={() => settle({ zoom: 1, x: 0, y: 0 })}>
                    {Math.round(zoom * 100)}% <span>Fit</span>
                </button>
            )}
        </div>
    );
}
