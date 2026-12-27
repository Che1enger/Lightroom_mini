import type { Crop, Frame } from './edit.ts';

/** Аффинное преобразование: [a, b, c, d, e, f] переводит (x, y) в (ax + cy + e, bx + dy + f). */
export type Matrix = [number, number, number, number, number, number];

export const multiply = (m: Matrix, n: Matrix): Matrix => [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
];

export const invert = ([a, b, c, d, e, f]: Matrix): Matrix => {
    const det = a * d - b * c;
    return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
};

export const apply = ([a, b, c, d, e, f]: Matrix, x: number, y: number): [number, number] => [a * x + c * y + e, b * x + d * y + f];

/** Размер снимка после четвертей оборота, до обрезки. */
export const turnedSize = ({ turns }: Frame, width: number, height: number): [number, number] =>
    turns % 2 ? [height, width] : [width, height];

/** Размер готового кадра в точках исходного снимка. */
export function outputSize(frame: Frame, width: number, height: number): [number, number] {
    const [w, h] = turnedSize(frame, width, height);
    const scale = 1 / coverScale(frame.angle, w, h);
    return [Math.max(1, Math.round(w * frame.crop.w * scale)), Math.max(1, Math.round(h * frame.crop.h * scale))];
}

/** Во сколько раз увеличить повёрнутый снимок, чтобы в углах кадра не осталось пустоты. */
export function coverScale(angle: number, width: number, height: number): number {
    const a = (Math.abs(angle) * Math.PI) / 180;
    return Math.cos(a) + Math.sin(a) * Math.max(width / height, height / width);
}

const TURNS: Matrix[] = [
    [1, 0, 0, 1, 0, 0],
    [0, -1, 1, 0, 0, 1],
    [-1, 0, 0, -1, 1, 1],
    [0, 1, -1, 0, 1, 0],
];

/** Из точки готового кадра в точку исходного снимка; обе в долях от 0 до 1, начало слева сверху. */
export function outputToSource(frame: Frame, width: number, height: number): Matrix {
    const { crop, flipX, flipY, angle, turns } = frame;
    const [w, h] = turnedSize(frame, width, height);
    const a = (-angle * Math.PI) / 180;
    const scale = 1 / coverScale(angle, w, h);
    const [cos, sin] = [Math.cos(a) * scale, Math.sin(a) * scale];
    const steps: Matrix[] = [
        TURNS[((turns % 4) + 4) % 4],
        [flipX ? -1 : 1, 0, 0, flipY ? -1 : 1, flipX ? 1 : 0, flipY ? 1 : 0],
        [1 / w, 0, 0, 1 / h, 0.5, 0.5],
        [cos, sin, -sin, cos, 0, 0],
        [w, 0, 0, h, -w / 2, -h / 2],
        [crop.w, 0, 0, crop.h, crop.x, crop.y],
    ];
    return steps.reduce(multiply);
}

/** Наибольший кадр с заданным отношением сторон вокруг центра прежнего. */
export function cropToRatio(crop: Crop, ratio: number, width: number, height: number): Crop {
    const inFrame = (ratio * height) / width; // отношение в долях снимка, а не в точках
    const [w, h] = inFrame > 1 ? [1, 1 / inFrame] : [inFrame, 1];
    return keepInside({ x: crop.x + crop.w / 2 - w / 2, y: crop.y + crop.h / 2 - h / 2, w, h });
}

export const keepInside = ({ x, y, w, h }: Crop): Crop => ({
    x: Math.min(Math.max(x, 0), 1 - w),
    y: Math.min(Math.max(y, 0), 1 - h),
    w,
    h,
});

export const MIN_CROP = 0.06;

/**
 * Тянем край или угол кадра. dirX и dirY говорят, за что взялись: −1 — левый или верхний край,
 * 1 — правый или нижний, 0 — сторона не участвует. ratio — отношение сторон в долях снимка.
 */
export function resizeCrop(crop: Crop, dirX: number, dirY: number, dx: number, dy: number, ratio: number | null): Crop {
    const right = crop.x + crop.w;
    const bottom = crop.y + crop.h;
    const roomX = dirX < 0 ? right : 1 - crop.x;
    const roomY = dirY < 0 ? bottom : 1 - crop.y;
    let w = dirX ? Math.min(Math.max(crop.w + dx * dirX, MIN_CROP), roomX) : crop.w;
    let h = dirY ? Math.min(Math.max(crop.h + dy * dirY, MIN_CROP), roomY) : crop.h;
    if (ratio) {
        if (!dirX) w = h * ratio;
        else if (!dirY) h = w / ratio;
        else if (w / h > ratio) h = w / ratio;
        else w = h * ratio;
        // За край снимка не выходим: уменьшаем обе стороны вместе.
        const fit = Math.min(1, (dirX ? roomX : 1) / w, (dirY ? roomY : 1) / h);
        w *= fit;
        h *= fit;
    }
    const x = dirX < 0 ? right - w : dirX > 0 ? crop.x : crop.x + (crop.w - w) / 2;
    const y = dirY < 0 ? bottom - h : dirY > 0 ? crop.y : crop.y + (crop.h - h) / 2;
    return keepInside({ x, y, w, h });
}
