import type { Channel, CurvePoint, Curves } from './edit.ts';

export const LUT_SIZE = 256;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Плавная кривая через точки. Интерполяция монотонная (Фрич — Карлсон): между точками линия
 * не выгибается выше и ниже соседей, поэтому в тонах не появляется лишних полос.
 */
export function curveThrough(points: CurvePoint[]): (x: number) => number {
    const sorted = [...points].sort((a, b) => a[0] - b[0]);
    const n = sorted.length;
    if (n === 0) return x => x;
    if (n === 1) return () => sorted[0][1];
    const slopes = sorted.slice(1).map(([x, y], i) => (y - sorted[i][1]) / Math.max(x - sorted[i][0], 1e-6));
    const tangents = sorted.map((_, i) => {
        if (i === 0) return slopes[0];
        if (i === n - 1) return slopes[n - 2];
        const [left, right] = [slopes[i - 1], slopes[i]];
        return left * right <= 0 ? 0 : (2 * left * right) / (left + right);
    });
    return x => {
        if (x <= sorted[0][0]) return sorted[0][1];
        if (x >= sorted[n - 1][0]) return sorted[n - 1][1];
        const i = sorted.findIndex(([px]) => px > x) - 1;
        const width = sorted[i + 1][0] - sorted[i][0];
        const t = (x - sorted[i][0]) / width;
        const [t2, t3] = [t * t, t * t * t];
        const y =
            (2 * t3 - 3 * t2 + 1) * sorted[i][1] +
            (t3 - 2 * t2 + t) * width * tangents[i] +
            (3 * t2 - 2 * t3) * sorted[i + 1][1] +
            (t3 - t2) * width * tangents[i + 1];
        return clamp01(y);
    };
}

/**
 * Таблица для видеокарты: в каждой ячейке выход красного, зелёного, синего и яркости.
 * Кривые образа применяются первыми, вполсилы — если образ включён не полностью.
 */
export function buildLut(curves: Curves, look: Partial<Curves> = {}, strength = 1): Float32Array {
    const make = (channel: Channel) => {
        const own = curveThrough(curves[channel]);
        const points = look[channel];
        if (!points) return own;
        const preset = curveThrough(points);
        return (x: number) => own(x + (preset(x) - x) * strength);
    };
    const [rgb, red, green, blue, luma] = (['rgb', 'red', 'green', 'blue', 'luma'] as const).map(make);
    const lut = new Float32Array(LUT_SIZE * 4);
    for (let i = 0; i < LUT_SIZE; i++) {
        const x = i / (LUT_SIZE - 1);
        const common = rgb(x);
        lut.set([red(common), green(common), blue(common), luma(x)], i * 4);
    }
    return lut;
}
