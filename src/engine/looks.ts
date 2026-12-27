import { buildLut } from './curves.ts';
import { BANDS, CHANNELS, TOOLS, ZONES, isStraight } from './edit.ts';
import type { Adjust, Band, Curves, Edit, Mix, Mixer, Tone, Tones, Zone } from './edit.ts';

/** Образ — готовый набор правок. Свои правки ложатся поверх. */
export interface Look {
    id: string;
    label: string;
    adjust?: Partial<Adjust>;
    curves?: Partial<Curves>;
    mixer?: Partial<Record<Band, Partial<Mix>>>;
    tones?: Partial<Record<Zone, Tone>>;
    own?: boolean;
}

export const LOOKS: Look[] = [
    { id: 'vivid', label: 'Vivid', adjust: { contrast: 18, vibrance: 45, saturation: 8, structure: 18, shadows: 12 } },
    { id: 'portrait', label: 'Portrait', adjust: { brightness: 10, contrast: -8, shadows: 18, warmth: 8, structure: -14, glow: 14 }, mixer: { orange: { lightness: 12, saturation: -6 }, red: { saturation: -10 } } },
    { id: 'film', label: 'Film', adjust: { grain: 26, saturation: -14, fade: 20 }, curves: { rgb: [[0, 0.02], [0.25, 0.2], [0.75, 0.8], [1, 0.97]], blue: [[0, 0.07], [0.5, 0.5], [1, 0.92]] } },
    { id: 'cinema', label: 'Cinema', adjust: { contrast: 14, saturation: -6, vignette: -22 }, tones: { shadows: { hue: 205, strength: 42 }, highlights: { hue: 62, strength: 36 } } },
    { id: 'sunny', label: 'Sunny', adjust: { brightness: 16, warmth: 34, vibrance: 24, highlights: -10, glow: 12 } },
    { id: 'dusk', label: 'Dusk', adjust: { exposure: -22, contrast: 16, warmth: -18, vignette: -34 }, tones: { shadows: { hue: 280, strength: 30 } } },
    { id: 'cold', label: 'Cold', adjust: { warmth: -34, contrast: 10, saturation: -10, brightness: 6 } },
    { id: 'matte', label: 'Matte', adjust: { saturation: -18, fade: 34 }, curves: { rgb: [[0, 0.1], [0.3, 0.28], [1, 0.94]] } },
    { id: 'mono', label: 'B&W', adjust: { saturation: -100, contrast: 12, structure: 12 } },
    { id: 'noir', label: 'Noir', adjust: { saturation: -100, contrast: 46, vignette: -46, grain: 30, structure: 26, blacks: -20 } },
    { id: 'sepia', label: 'Sepia', adjust: { saturation: -100, fade: 14 }, tones: { shadows: { hue: 62, strength: 46 }, midtones: { hue: 70, strength: 54 }, highlights: { hue: 80, strength: 34 } } },
    { id: 'dream', label: 'Dream', adjust: { blur: 10, glow: 62, brightness: 8, contrast: -10, vibrance: 12 } },
    { id: 'negative', label: 'Negative', curves: { rgb: [[0, 1], [1, 0]] } },
];

/** То, что получает видеокарта: образ и свои правки, сложенные вместе. */
export interface Recipe {
    adjust: Adjust;
    lut: Float32Array;
    mixer: Mixer;
    tones: Tones;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function blendTone(own: Tone, preset: Tone | undefined, amount: number): Tone {
    if (!preset) return own;
    if (!own.strength) return { hue: preset.hue, strength: preset.strength * amount };
    // Два оттенка складываются как стрелки на цветовом круге.
    const [a, b] = [own, { hue: preset.hue, strength: preset.strength * amount }].map(({ hue, strength }) => {
        const angle = (hue * Math.PI) / 180;
        return [Math.cos(angle) * strength, Math.sin(angle) * strength];
    });
    const [x, y] = [a[0] + b[0], a[1] + b[1]];
    return { hue: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, strength: Math.min(100, Math.hypot(x, y)) };
}

export function mixRecipe(edit: Edit, look?: Look): Recipe {
    const amount = edit.strength / 100;
    const adjust = { ...edit.adjust };
    for (const { key, min } of TOOLS) adjust[key] = clamp(adjust[key] + (look?.adjust?.[key] ?? 0) * amount, min, 100);
    const mixer = Object.fromEntries(
        BANDS.map(band => {
            const [own, preset] = [edit.mixer[band], look?.mixer?.[band]];
            const add = (key: keyof Mix) => clamp(own[key] + (preset?.[key] ?? 0) * amount, -100, 100);
            return [band, { hue: add('hue'), saturation: add('saturation'), lightness: add('lightness') }];
        }),
    ) as Mixer;
    const tones = Object.fromEntries(ZONES.map(zone => [zone, blendTone(edit.tones[zone], look?.tones?.[zone], amount)])) as Tones;
    return { adjust, mixer, tones, lut: buildLut(edit.curves, look?.curves, amount) };
}

/** Собирает свой образ из текущих правок. Кадр и точки в него не входят: они у каждого снимка свои. */
export function makeLook(edit: Edit, base: Look | undefined, id: string, label: string): Look {
    const { adjust, mixer, tones, lut } = mixRecipe(edit, base);
    const curves: Partial<Curves> = {};
    const changed = CHANNELS.some(channel => !isStraight(edit.curves[channel])) || base?.curves;
    if (changed) {
        // Кривые образа и свои уже сложены в таблицу, поэтому снимаем точки прямо с неё.
        const sample = (offset: number) =>
            Array.from({ length: 17 }, (_, i): [number, number] => {
                const cell = Math.round((i / 16) * 255);
                return [cell / 255, lut[cell * 4 + offset]];
            });
        Object.assign(curves, { red: sample(0), green: sample(1), blue: sample(2), luma: sample(3) });
    }
    return { id, label, adjust, mixer, tones, curves, own: true };
}
