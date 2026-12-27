import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildLut, curveThrough } from '../src/engine/curves.ts';
import { FULL_FRAME, emptyEdit } from '../src/engine/edit.ts';
import type { Frame } from '../src/engine/edit.ts';
import { apply, coverScale, cropToRatio, invert, outputSize, outputToSource, resizeCrop } from '../src/engine/frame.ts';
import { LOOKS, makeLook, mixRecipe } from '../src/engine/looks.ts';

const near = (actual: number, expected: number, gap = 1e-3) => assert.ok(Math.abs(actual - expected) < gap, `${actual} ≠ ${expected}`);
const frame = (part: Partial<Frame>): Frame => ({ ...FULL_FRAME, ...part });

test('прямая кривая ничего не меняет', () => {
    const line = curveThrough([[0, 0], [1, 1]]);
    for (const x of [0, 0.2, 0.5, 0.93, 1]) near(line(x), x);
});

test('кривая проходит через свои точки и не выгибается за соседей', () => {
    const points: [number, number][] = [[0, 0], [0.3, 0.1], [0.35, 0.8], [1, 1]];
    const curve = curveThrough(points);
    for (const [x, y] of points) near(curve(x), y);
    let last = 0;
    for (let x = 0; x <= 1; x += 0.005) {
        assert.ok(curve(x) >= last - 1e-9, `спад у ${x}`);
        last = curve(x);
    }
});

test('кривая общего канала и кривая красного складываются', () => {
    const { curves } = emptyEdit();
    const lut = buildLut({ ...curves, rgb: [[0, 1], [1, 0]], red: [[0, 0.5], [1, 0.5]] });
    near(lut[0], 0.5);
    near(lut[1], 1);
    near(lut[255 * 4 + 1], 0);
});

test('без правок кадр совпадает со снимком', () => {
    const map = outputToSource(FULL_FRAME, 300, 200);
    for (const [x, y] of [[0, 0], [1, 1], [0.3, 0.8]]) {
        const [u, v] = apply(map, x, y);
        near(u, x);
        near(v, y);
    }
    assert.deepEqual(outputSize(FULL_FRAME, 300, 200), [300, 200]);
});

test('поворот на четверть: левый верхний угол уходит в правый верхний', () => {
    const map = outputToSource(frame({ turns: 1 }), 300, 200);
    const [u, v] = apply(map, 1, 0);
    near(u, 0);
    near(v, 0);
    assert.deepEqual(outputSize(frame({ turns: 1 }), 300, 200), [200, 300]);
});

test('при любом наклоне в кадре нет пустых углов', () => {
    for (const [w, h] of [[300, 200], [200, 300], [500, 500]]) {
        for (const angle of [-45, -12, 3, 30, 45]) {
            for (const turns of [0, 1, 2, 3]) {
                const map = outputToSource(frame({ angle, turns, flipX: angle > 0 }), w, h);
                for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
                    for (const value of apply(map, x, y)) assert.ok(value > -1e-6 && value < 1 + 1e-6, `${angle}°, ${turns}: ${value}`);
                }
            }
        }
    }
    near(coverScale(0, 3, 2), 1);
});

test('обратное преобразование возвращает точку на место', () => {
    const map = outputToSource(frame({ angle: 17, turns: 3, flipY: true, crop: { x: 0.2, y: 0.1, w: 0.5, h: 0.6 } }), 640, 480);
    const [x, y] = apply(invert(map), ...apply(map, 0.25, 0.7));
    near(x, 0.25);
    near(y, 0.7);
});

test('кадр с заданными сторонами целиком внутри снимка', () => {
    for (const ratio of [1, 16 / 9, 9 / 16, 4 / 5]) {
        const crop = cropToRatio({ x: 0.7, y: 0.7, w: 0.3, h: 0.3 }, ratio, 1200, 800);
        near((crop.w * 1200) / (crop.h * 800), ratio);
        assert.ok(crop.x >= 0 && crop.y >= 0 && crop.x + crop.w <= 1 + 1e-9 && crop.y + crop.h <= 1 + 1e-9);
    }
});

test('край кадра не выходит за снимок и не проходит сквозь другой край', () => {
    const crop = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 };
    const wide = resizeCrop(crop, 1, 0, 5, 0, null);
    near(wide.x + wide.w, 1);
    assert.ok(resizeCrop(crop, -1, -1, 5, 5, null).w > 0.05);
    const locked = resizeCrop(crop, 1, 1, 0.4, 0.05, 1);
    near(locked.w, locked.h);
    assert.ok(locked.x + locked.w <= 1 + 1e-9 && locked.y + locked.h <= 1 + 1e-9);
});

test('сила образа уменьшает его правки, а свои остаются', () => {
    const look = LOOKS.find(({ id }) => id === 'vivid')!;
    const edit = { ...emptyEdit(), strength: 50 };
    edit.adjust = { ...edit.adjust, contrast: 10 };
    const { adjust } = mixRecipe(edit, look);
    near(adjust.contrast, 10 + look.adjust!.contrast! / 2);
    assert.equal(mixRecipe({ ...edit, adjust: { ...edit.adjust, contrast: 95 }, strength: 100 }, look).adjust.contrast, 100);
});

test('сохранённый образ даёт ту же картинку, что и правки, из которых он собран', () => {
    const film = LOOKS.find(({ id }) => id === 'film');
    const edit = emptyEdit();
    edit.adjust.warmth = 30;
    edit.curves.green = [[0, 0], [0.5, 0.7], [1, 1]];
    const before = mixRecipe(edit, film);
    const after = mixRecipe(emptyEdit(), makeLook(edit, film, 'own', 'Own'));
    assert.deepEqual(after.adjust, before.adjust);
    before.lut.forEach((value, i) => near(after.lut[i], value, 0.02));
});
