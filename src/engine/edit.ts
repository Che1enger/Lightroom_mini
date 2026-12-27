/** Все правки снимка одним объектом. Ноль и пустота значат «снимок как есть». */

export type AdjustKey =
    | 'brightness' | 'contrast' | 'saturation' | 'warmth' | 'hue' | 'exposure' | 'highlights' | 'shadows'
    | 'whites' | 'blacks' | 'tint' | 'vibrance'
    | 'structure' | 'sharpness' | 'noise' | 'dehaze' | 'blur' | 'glow' | 'fade' | 'vignette' | 'grain';
export type Adjust = Record<AdjustKey, number>;

export interface Tool {
    key: AdjustKey;
    label: string;
    min: number;
}

const both = (key: AdjustKey, label: string): Tool => ({ key, label, min: -100 });
const up = (key: AdjustKey, label: string): Tool => ({ key, label, min: 0 });

export const LIGHT: Tool[] = [
    both('brightness', 'Brightness'), both('contrast', 'Contrast'), both('saturation', 'Saturation'),
    both('warmth', 'Warmth'), both('hue', 'Hue'), both('exposure', 'Exposure'), both('highlights', 'Highlights'),
    both('shadows', 'Shadows'), both('whites', 'Whites'), both('blacks', 'Blacks'), both('vibrance', 'Vibrance'),
    both('tint', 'Tint'),
];
export const EFFECTS: Tool[] = [
    both('structure', 'Structure'), up('sharpness', 'Sharpness'), up('noise', 'Denoise'), both('dehaze', 'Dehaze'),
    both('vignette', 'Vignette'), up('grain', 'Grain'), up('fade', 'Fade'), up('glow', 'Glow'), up('blur', 'Blur'),
];
export const TOOLS = [...LIGHT, ...EFFECTS];

/** Точка кривой: вход и выход от 0 до 1. */
export type CurvePoint = [x: number, y: number];
export const CHANNELS = ['rgb', 'red', 'green', 'blue', 'luma'] as const;
export type Channel = (typeof CHANNELS)[number];
export type Curves = Record<Channel, CurvePoint[]>;

export const BANDS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'] as const;
export type Band = (typeof BANDS)[number];
export interface Mix {
    hue: number;
    saturation: number;
    lightness: number;
}
export type Mixer = Record<Band, Mix>;

export const ZONES = ['shadows', 'midtones', 'highlights'] as const;
export type Zone = (typeof ZONES)[number];
export interface Tone {
    hue: number; // 0–360
    strength: number; // 0–100
}
export type Tones = Record<Zone, Tone>;

/** Точечная правка: место на исходном снимке и размер в процентах от длинной стороны. */
export interface Spot {
    id: number;
    x: number;
    y: number;
    size: number;
    brightness: number;
    contrast: number;
    saturation: number;
    warmth: number;
}
export type SpotKey = 'brightness' | 'contrast' | 'saturation' | 'warmth' | 'size';
export const MAX_SPOTS = 8;

export interface Crop {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** Кадр: сначала четверти оборота и отражения, потом горизонт, потом обрезка. */
export interface Frame {
    turns: number;
    flipX: boolean;
    flipY: boolean;
    angle: number;
    crop: Crop;
}

export interface Edit {
    look: string | null;
    strength: number;
    adjust: Adjust;
    curves: Curves;
    mixer: Mixer;
    tones: Tones;
    spots: Spot[];
    frame: Frame;
}

const record = <K extends string, V>(keys: readonly K[], make: () => V) =>
    Object.fromEntries(keys.map(key => [key, make()])) as Record<K, V>;

export const straightLine = (): CurvePoint[] => [[0, 0], [1, 1]];
export const isStraight = (points: CurvePoint[]) =>
    points.length === 2 && points[0][0] === 0 && points[0][1] === 0 && points[1][0] === 1 && points[1][1] === 1;

export const FULL_FRAME: Frame = { turns: 0, flipX: false, flipY: false, angle: 0, crop: { x: 0, y: 0, w: 1, h: 1 } };

export const emptyEdit = (): Edit => ({
    look: null,
    strength: 100,
    adjust: record(TOOLS.map(tool => tool.key), () => 0),
    curves: record(CHANNELS, straightLine),
    mixer: record(BANDS, () => ({ hue: 0, saturation: 0, lightness: 0 })),
    tones: record(ZONES, () => ({ hue: 60, strength: 0 })),
    spots: [],
    frame: FULL_FRAME,
});
