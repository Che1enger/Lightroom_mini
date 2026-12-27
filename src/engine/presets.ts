import type { AdjustKey, Band, Channel, CurvePoint } from './edit.ts';

/* Подписи, цвета и готовые кривые: общие для редактора и его обложки в портфолио. */

export const CHANNEL_COLORS: Record<Channel, string> = { rgb: '#f0f1eb', red: '#ff5a52', green: '#2fcf8a', blue: '#4aa8ff', luma: '#fcba00' };
export const CHANNEL_LABELS: Record<Channel, string> = { rgb: 'RGB', red: 'Red', green: 'Green', blue: 'Blue', luma: 'Luma' };
export const BAND_COLORS: Record<Band, string> = { red: '#f2493f', orange: '#f58a2c', yellow: '#f5cf2e', green: '#3fbf58', aqua: '#35c3c1', blue: '#3b82f0', purple: '#8d5cf0', magenta: '#e054b8' };

export const CURVE_PRESETS: [string, CurvePoint[]][] = [
    ['Soft contrast', [[0, 0], [0.25, 0.2], [0.75, 0.8], [1, 1]]],
    ['Strong contrast', [[0, 0], [0.25, 0.13], [0.75, 0.87], [1, 1]]],
    ['Lighter', [[0, 0], [0.5, 0.62], [1, 1]]],
    ['Darker', [[0, 0], [0.5, 0.38], [1, 1]]],
    ['Matte', [[0, 0.12], [0.3, 0.29], [1, 0.95]]],
    ['Negative', [[0, 1], [1, 0]]],
];

export const RAINBOW = `linear-gradient(90deg, ${Array.from({ length: 13 }, (_, i) => `oklch(0.74 0.15 ${i * 30})`).join(', ')})`;

/** Значок инструмента в icons.svg. */
export const iconOf = (key: AdjustKey) => (key === 'warmth' ? 'temperature' : key);

/** Контур гистограммы для path. */
export function hills(bins: Float32Array, size: number) {
    // Корень сглаживает пики: иначе один чёрный угол снимка прижал бы остальное ко дну.
    const top = Math.max(...bins.subarray(1, 63), 1);
    const steps = [...bins].map((count, i) => `L${((i + 0.5) / 64) * size},${size - Math.min(1, Math.sqrt(count / top)) * size * 0.55}`);
    return `M0,${size}${steps.join('')}L${size},${size}Z`;
}
