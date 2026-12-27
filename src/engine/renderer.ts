import { LUT_SIZE } from './curves.ts';
import { BANDS, FULL_FRAME, TOOLS, ZONES } from './edit.ts';
import type { Edit, Frame, Spot } from './edit.ts';
import { apply, invert, multiply, outputToSource } from './frame.ts';
import type { Matrix } from './frame.ts';
import { mixRecipe } from './looks.ts';
import type { Look, Recipe } from './looks.ts';
import { BLUR, DENOISE, FRAME, GRADE, VERTEX } from './shaders.ts';

const MAX_SOURCE = 6000; // длиннее этого снимок уменьшается: видеопамять телефона не бесконечна
const SOFT_SIDE = 512;
const SOFT_SIGMA = 7;
const BLUR_SIDE = 1024;
const HISTOGRAM_SIDE = 160;

interface Program {
    handle: WebGLProgram;
    at: (name: string) => WebGLUniformLocation | null;
}
interface Target {
    texture: WebGLTexture;
    buffer: WebGLFramebuffer;
    width: number;
    height: number;
}
/** Промежуточные картинки одного размера. Кадр пересчитывается, только когда меняется сам. */
interface Stage {
    targets: Map<string, Target>;
    baseKey: string;
    blurKey: string;
    base: string;
}
interface Paint {
    width: number;
    height: number;
    plain?: boolean;
}

export type Picture = ImageBitmap | HTMLImageElement | HTMLCanvasElement;

/** Обрабатывает снимок на видеокарте. Про интерфейс ничего не знает. */
export class PhotoRenderer {
    readonly canvas: HTMLCanvasElement;
    private gl: WebGL2RenderingContext;
    private programs!: Record<'frame' | 'blur' | 'denoise' | 'grade', Program>;
    private half = false;
    private image: WebGLTexture | null = null;
    private curve: WebGLTexture | null = null;
    private picture: Picture | null = null;
    private main!: Stage;
    private small!: Stage;
    private version = 0;
    width = 1;
    height = 1;

    constructor(canvas: HTMLCanvasElement, onRestore?: () => void) {
        const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
        if (!gl) throw new Error('WebGL 2 is not available');
        this.canvas = canvas;
        this.gl = gl;
        this.setup();
        canvas.addEventListener('webglcontextlost', event => event.preventDefault());
        canvas.addEventListener('webglcontextrestored', () => {
            this.setup();
            if (this.picture) this.setPicture(this.picture);
            onRestore?.();
        });
    }

    private setup() {
        const { gl } = this;
        this.half = Boolean(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'));
        const shader = (type: number, source: string) => {
            const handle = gl.createShader(type)!;
            gl.shaderSource(handle, source);
            gl.compileShader(handle);
            return handle;
        };
        const program = (fragment: string): Program => {
            const handle = gl.createProgram()!;
            gl.attachShader(handle, shader(gl.VERTEX_SHADER, VERTEX));
            const part = shader(gl.FRAGMENT_SHADER, fragment);
            gl.attachShader(handle, part);
            gl.linkProgram(handle);
            if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) {
                throw new Error(gl.getShaderInfoLog(part) || gl.getProgramInfoLog(handle) || 'Shader error');
            }
            const places = new Map<string, WebGLUniformLocation | null>();
            return {
                handle,
                at: name => {
                    if (!places.has(name)) places.set(name, gl.getUniformLocation(handle, name));
                    return places.get(name)!;
                },
            };
        };
        this.programs = { frame: program(FRAME), blur: program(BLUR), denoise: program(DENOISE), grade: program(GRADE) };
        const stage = (): Stage => ({ targets: new Map(), baseKey: '', blurKey: '', base: 'base' });
        this.main = stage();
        this.small = stage();
        this.image = null;
        this.curve = this.texture(gl.LINEAR);
        gl.bindVertexArray(gl.createVertexArray());
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    }

    private texture(min: number) {
        const { gl } = this;
        const texture = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return texture;
    }

    /** Загружает новый снимок. Слишком большой сначала уменьшается. */
    setPicture(picture: Picture) {
        const { gl } = this;
        const limit = Math.min(MAX_SOURCE, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
        const [w, h] = picture instanceof HTMLImageElement ? [picture.naturalWidth, picture.naturalHeight] : [picture.width, picture.height];
        const scale = Math.min(1, limit / Math.max(w, h));
        let source = picture;
        if (scale < 1) {
            source = document.createElement('canvas');
            source.width = Math.round(w * scale);
            source.height = Math.round(h * scale);
            const context = source.getContext('2d')!;
            context.imageSmoothingQuality = 'high';
            context.drawImage(picture, 0, 0, source.width, source.height);
        }
        this.picture = source;
        this.width = Math.round(w * scale);
        this.height = Math.round(h * scale);
        if (this.image) gl.deleteTexture(this.image);
        this.image = this.texture(gl.LINEAR_MIPMAP_LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.generateMipmap(gl.TEXTURE_2D);
        this.version++;
    }

    get source() {
        return this.picture;
    }

    /** Рисует снимок с правками на холст. plain — только кадр, без цвета: так видно, что было до правок. */
    render(edit: Edit, look: Look | undefined, { width, height, plain }: Paint) {
        if (!this.image) return;
        if (this.canvas.width !== width || this.canvas.height !== height) {
            this.canvas.width = width;
            this.canvas.height = height;
        }
        this.paint(this.main, edit, mixRecipe(edit, look), width, height, null, plain);
    }

    /** Те же правки на маленькой картинке: для миниатюр образов. */
    thumbnail(edit: Edit, look: Look | undefined, width: number, height: number): ImageData {
        const { gl } = this;
        const target = this.target(this.small, 'result', width, height, false);
        this.paint(this.small, edit, mixRecipe(edit, look), width, height, target);
        const data = new Uint8ClampedArray(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
        return new ImageData(data, width, height);
    }

    /** Сколько точек приходится на каждую ступень: красный, зелёный, синий и яркость, по 64 столбика. */
    histogram(edit: Edit, look: Look | undefined, ratio: number): Float32Array[] {
        const [w, h] = ratio > 1 ? [HISTOGRAM_SIDE, Math.round(HISTOGRAM_SIDE / ratio)] : [Math.round(HISTOGRAM_SIDE * ratio), HISTOGRAM_SIDE];
        const { data } = this.thumbnail(edit, look, Math.max(w, 1), Math.max(h, 1));
        const bins = Array.from({ length: 4 }, () => new Float32Array(64));
        for (let i = 0; i < data.length; i += 4) {
            bins[0][data[i] >> 2]++;
            bins[1][data[i + 1] >> 2]++;
            bins[2][data[i + 2] >> 2]++;
            bins[3][Math.round(data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722) >> 2]++;
        }
        return bins;
    }

    dispose() {
        this.gl.getExtension('WEBGL_lose_context')?.loseContext();
        this.picture = null;
    }

    private target(stage: Stage, name: string, width: number, height: number, half = this.half): Target {
        const { gl } = this;
        const old = stage.targets.get(name);
        if (old && old.width === width && old.height === height) return old;
        if (old) {
            gl.deleteTexture(old.texture);
            gl.deleteFramebuffer(old.buffer);
        }
        const texture = this.texture(gl.LINEAR);
        gl.texStorage2D(gl.TEXTURE_2D, 1, half ? gl.RGBA16F : gl.RGBA8, width, height);
        const buffer = gl.createFramebuffer()!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        const target = { texture, buffer, width, height };
        stage.targets.set(name, target);
        return target;
    }

    private draw(program: Program, target: Target | null, width: number, height: number, textures: Record<string, WebGLTexture>) {
        const { gl } = this;
        gl.bindFramebuffer(gl.FRAMEBUFFER, target?.buffer ?? null);
        gl.viewport(0, 0, width, height);
        // На холсте ряды идут снизу вверх, в текстурах — сверху вниз.
        gl.uniform1f(program.at('u_flip'), target ? 1 : -1);
        Object.entries(textures).forEach(([name, texture], unit) => {
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.uniform1i(program.at(name), unit);
        });
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    private blur(stage: Stage, name: string, from: Target, side: number, sigma: number): Target {
        const { gl } = this;
        const { blur } = this.programs;
        const scale = Math.min(1, side / Math.max(from.width, from.height));
        const [w, h] = [Math.max(1, Math.round(from.width * scale)), Math.max(1, Math.round(from.height * scale))];
        const half = this.target(stage, `${name}-half`, w, h);
        const result = this.target(stage, name, w, h);
        gl.useProgram(blur.handle);
        // Кадр меньше эталона — и размытие уже, иначе миниатюра выглядела бы не как снимок.
        gl.uniform1f(blur.at('u_sigma'), Math.max(sigma * (Math.max(w, h) / side), 0.3));
        gl.uniform2f(blur.at('u_step'), 1 / w, 0);
        this.draw(blur, half, w, h, { u_image: from.texture });
        gl.uniform2f(blur.at('u_step'), 0, 1 / h);
        this.draw(blur, result, w, h, { u_image: half.texture });
        return result;
    }

    private paint(stage: Stage, edit: Edit, recipe: Recipe, width: number, height: number, target: Target | null, plain = false) {
        const { gl } = this;
        const { frame, denoise, grade } = this.programs;
        const { adjust, lut, mixer, tones } = recipe;
        const map = outputToSource(edit.frame, this.width, this.height);

        const baseKey = [this.version, width, height, adjust.noise, ...map].join();
        if (stage.baseKey !== baseKey) {
            stage.baseKey = baseKey;
            stage.blurKey = '';
            const base = this.target(stage, 'base', width, height);
            gl.useProgram(frame.handle);
            const [a, b, c, d, e, f] = map;
            gl.uniformMatrix3fv(frame.at('u_map'), false, [a, b, 0, c, d, 0, e, f, 1]);
            this.draw(frame, base, width, height, { u_image: this.image! });
            stage.base = 'base';
            if (adjust.noise > 0) {
                const clean = this.target(stage, 'clean', width, height);
                const step = Math.max(1, Math.max(width, height) / 2000);
                gl.useProgram(denoise.handle);
                gl.uniform2f(denoise.at('u_step'), step / width, step / height);
                gl.uniform1f(denoise.at('u_amount'), adjust.noise / 100);
                this.draw(denoise, clean, width, height, { u_image: base.texture });
                stage.base = 'clean';
            }
            this.blur(stage, 'soft', stage.targets.get(stage.base)!, SOFT_SIDE, SOFT_SIGMA);
        }
        const base = stage.targets.get(stage.base)!;
        const soft = stage.targets.get('soft')!;
        let blurred = soft;
        if (adjust.blur > 0) {
            const blurKey = String(adjust.blur);
            if (stage.blurKey !== blurKey) {
                stage.blurKey = blurKey;
                this.blur(stage, 'blurred', base, BLUR_SIDE, 0.6 + (adjust.blur / 100) ** 1.6 * 15);
            }
            blurred = stage.targets.get('blurred')!;
        }

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.curve);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, LUT_SIZE, 1, 0, gl.RGBA, gl.FLOAT, lut);

        gl.useProgram(grade.handle);
        gl.uniform2f(grade.at('u_size'), width, height);
        gl.uniform1i(grade.at('u_plain'), plain ? 1 : 0);
        for (const { key } of TOOLS) gl.uniform1f(grade.at(`u_${key}`), adjust[key] / 100);
        gl.uniform3fv(grade.at('u_mixer'), BANDS.flatMap(band => [mixer[band].hue, mixer[band].saturation, mixer[band].lightness].map(value => value / 100)));
        gl.uniform2fv(
            grade.at('u_tones'),
            ZONES.flatMap(zone => {
                const angle = (tones[zone].hue * Math.PI) / 180;
                const strength = tones[zone].strength / 1000;
                return [Math.cos(angle) * strength, Math.sin(angle) * strength];
            }),
        );
        this.setSpots(edit.spots, invert(map), width, height);
        this.draw(grade, target, width, height, { u_base: base.texture, u_soft: soft.texture, u_blurred: blurred.texture, u_curve: this.curve! });
    }

    private setSpots(spots: Spot[], toOutput: Matrix, width: number, height: number) {
        const { gl } = this;
        const { grade } = this.programs;
        gl.uniform1i(grade.at('u_spots'), spots.length);
        if (!spots.length) return;
        gl.uniform3fv(
            grade.at('u_place'),
            spots.flatMap(spot => {
                const [x, y] = apply(toOutput, spot.x, spot.y);
                return [x, y, spotRadius(spot, toOutput, this.width, this.height, width, height) / Math.max(width, height)];
            }),
        );
        gl.uniform4fv(
            grade.at('u_levels'),
            spots.flatMap(spot => [spot.brightness, spot.contrast, spot.saturation, spot.warmth].map(value => value / 100)),
        );
    }
}

/** Радиус точки на готовом кадре, в его пикселях. */
export function spotRadius(spot: Spot, toOutput: Matrix, sourceWidth: number, sourceHeight: number, width: number, height: number) {
    const pixels = multiply(multiply([width, 0, 0, height, 0, 0], toOutput), [1 / sourceWidth, 0, 0, 1 / sourceHeight, 0, 0]);
    const scale = Math.sqrt(Math.abs(pixels[0] * pixels[3] - pixels[1] * pixels[2]));
    return (spot.size / 100) * 0.5 * Math.max(sourceWidth, sourceHeight) * scale;
}

/** Кадр для обрезки: снимок целиком, но уже повёрнутый и выровненный. */
export const wholeFrame = (frame: Frame): Frame => ({ ...frame, crop: FULL_FRAME.crop });
