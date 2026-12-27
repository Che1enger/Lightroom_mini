export const VERTEX = /* glsl */ `#version 300 es
uniform float u_flip;
out vec2 v_uv;
void main() {
    vec2 corner = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
    v_uv = corner * .5 + .5;
    gl_Position = vec4(corner.x, corner.y * u_flip, 0., 1.);
}`;

const HEAD = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 color;
const vec3 LUMA = vec3(.2126, .7152, .0722);
`;

/** Кадр: поворот, горизонт и обрезка. Прозрачные места ложатся на белое. */
export const FRAME = /* glsl */ `${HEAD}
uniform sampler2D u_image;
uniform mat3 u_map;
void main() {
    vec4 pixel = texture(u_image, (u_map * vec3(v_uv, 1.)).xy);
    color = vec4(mix(vec3(1.), pixel.rgb, pixel.a), 1.);
}`;

/** Размытие по Гауссу за два прохода: по горизонтали и по вертикали. */
export const BLUR = /* glsl */ `${HEAD}
uniform sampler2D u_image;
uniform vec2 u_step;
uniform float u_sigma;
void main() {
    vec3 sum = texture(u_image, v_uv).rgb;
    float total = 1.;
    int reach = int(min(ceil(u_sigma * 2.6), 40.));
    for (int i = 1; i <= reach; i++) {
        float w = exp(-.5 * float(i * i) / (u_sigma * u_sigma));
        sum += (texture(u_image, v_uv + u_step * float(i)).rgb + texture(u_image, v_uv - u_step * float(i)).rgb) * w;
        total += w * 2.;
    }
    color = vec4(sum / total, 1.);
}`;

/** Шумоподавление: соседи смешиваются, только если похожи по цвету, поэтому края остаются резкими. */
export const DENOISE = /* glsl */ `${HEAD}
uniform sampler2D u_image;
uniform vec2 u_step;
uniform float u_amount;
void main() {
    vec3 center = texture(u_image, v_uv).rgb;
    vec3 sum = center;
    float total = 1.;
    float spread = mix(.02, .14, u_amount);
    for (int y = -3; y <= 3; y++) {
        for (int x = -3; x <= 3; x++) {
            if (x == 0 && y == 0) continue;
            vec3 near = texture(u_image, v_uv + vec2(x, y) * u_step).rgb;
            vec3 diff = near - center;
            float w = exp(-dot(vec2(x, y), vec2(x, y)) / 8. - dot(diff, diff) / (2. * spread * spread));
            sum += near * w;
            total += w;
        }
    }
    color = vec4(sum / total, 1.);
}`;

/** Все правки цвета за один проход. Порядок важен: свет, точки, кривые, цвет, эффекты. */
export const GRADE = /* glsl */ `${HEAD}
uniform sampler2D u_base;    // кадр
uniform sampler2D u_soft;    // он же, сильно размытый: по нему видно, где тень, а где свет
uniform sampler2D u_blurred; // он же для эффекта Blur
uniform sampler2D u_curve;
uniform vec2 u_size;
uniform bool u_plain;
uniform float u_brightness, u_contrast, u_saturation, u_warmth, u_hue, u_exposure, u_highlights, u_shadows, u_whites, u_blacks;
uniform float u_tint, u_vibrance, u_structure, u_sharpness, u_dehaze, u_blur, u_glow, u_fade, u_vignette, u_grain;
uniform vec3 u_mixer[8];
uniform vec2 u_tones[3];
uniform int u_spots;
uniform vec3 u_place[8];
uniform vec4 u_levels[8];

const float BANDS[9] = float[9](25., 55., 100., 145., 195., 255., 300., 345., 385.);

float luma(vec3 c) { return dot(c, LUMA); }
vec3 toLinear(vec3 c) {
    c = max(c, 0.);
    return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c));
}
vec3 toGamma(vec3 c) {
    c = max(c, 0.);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
}
vec3 toLab(vec3 c) {
    vec3 lms = mat3(.4122214708, .2119034982, .0883024619, .5363325363, .6806995451, .2817188376, .0514459929, .1073969566, .6299787005) * c;
    lms = pow(max(lms, 0.), vec3(1. / 3.));
    return mat3(.2104542553, 1.9779984951, .0259040371, .793617785, -2.428592205, .7827717662, -.0040720468, .4505937099, -.808675766) * lms;
}
vec3 fromLab(vec3 c) {
    vec3 lms = mat3(1., 1., 1., .3963377774, -.1055613458, -.0894841775, .2158037573, -.0638541728, -1.291485548) * c;
    lms = lms * lms * lms;
    return mat3(4.0767416621, -1.2684380046, -.0041960863, -3.3077115913, 2.6097574011, -.7034186147, .2309699292, -.3413193965, 1.707614701) * lms;
}
vec3 contrasted(vec3 c, float amount) {
    vec3 steep = mix(2. * c * c, 1. - 2. * (1. - c) * (1. - c), step(.5, c));
    return amount > 0. ? mix(c, steep, amount * .9) : mix(c, .5 + (c - .5) * .25, -amount);
}
float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
float grainAt(vec2 p) {
    vec2 cell = floor(p), f = smoothstep(0., 1., fract(p));
    return mix(mix(hash(cell), hash(cell + vec2(1, 0)), f.x), mix(hash(cell + vec2(0, 1)), hash(cell + 1.), f.x), f.y);
}

void main() {
    vec3 base = texture(u_base, v_uv).rgb;
    if (u_plain) {
        color = vec4(base, 1.);
        return;
    }
    vec3 soft = texture(u_soft, v_uv).rgb;
    float longSide = max(u_size.x, u_size.y);
    vec2 pixel = max(1., longSide / 2000.) / u_size;

    vec3 c = u_blur > 0. ? texture(u_blurred, v_uv).rgb : base;
    c += (luma(base) - luma(soft)) * u_structure * (u_structure > 0. ? 1.2 : .8) * (1. - min(u_blur * 4., 1.));
    if (u_sharpness > 0.) {
        float around = luma(texture(u_base, v_uv + vec2(pixel.x, 0.)).rgb + texture(u_base, v_uv - vec2(pixel.x, 0.)).rgb
            + texture(u_base, v_uv + vec2(0., pixel.y)).rgb + texture(u_base, v_uv - vec2(0., pixel.y)).rgb) * .25;
        c += clamp(luma(base) - around, -.12, .12) * u_sharpness * 2.4;
    }

    // Дымка: чем светлее самый тёмный канал вокруг, тем больше её в этом месте.
    float veil = min(soft.r, min(soft.g, soft.b));
    float clear = max(1. - u_dehaze * veil * .85, .25);
    c = u_dehaze > 0. ? (c - .92) / clear + .92 : mix(c, vec3(.9), -u_dehaze * (.2 + .5 * veil));

    // Экспозиция и баланс белого считаются в линейном свете, как в камере.
    vec3 light = toLinear(c) * exp2(u_exposure * 2.);
    vec3 balance = vec3(1. + .34 * u_warmth + .1 * u_tint, 1. + .03 * u_warmth - .16 * u_tint, 1. - .36 * u_warmth + .1 * u_tint);
    light *= balance / luma(balance);
    c = toGamma(light);

    float around = clamp(luma(soft) * exp2(u_exposure * .9), 0., 1.);
    c *= exp2(u_shadows * 1.15 * (1. - smoothstep(0., .6, around)) + u_highlights * .75 * smoothstep(.4, 1., around));
    float l = luma(c);
    c *= 1. + u_whites * .35 * smoothstep(.3, 1., l);
    c += u_blacks * .16 * (1. - smoothstep(0., .5, l));
    c = clamp(c, 0., 1.);
    c = contrasted(pow(c, vec3(exp2(-u_brightness * .9))), u_contrast);

    vec2 aspect = u_size / longSide;
    for (int i = 0; i < u_spots; i++) {
        float far = length((v_uv - u_place[i].xy) * aspect) / u_place[i].z;
        vec3 diff = soft - texture(u_soft, clamp(u_place[i].xy, 0., 1.)).rgb;
        float w = exp(-far * far * 2.2) * exp(-dot(diff, diff) * 9.);
        if (w < .004) continue;
        vec4 level = u_levels[i] * w;
        c = contrasted(pow(max(c, 0.), vec3(exp2(-level.x * 1.3))), level.y);
        c = mix(vec3(luma(c)), c, 1. + level.z);
        c *= vec3(1. + .2 * level.w, 1., 1. - .22 * level.w);
        c = clamp(c, 0., 1.);
    }

    vec3 cell = c * (255. / 256.) + .5 / 256.;
    c = vec3(texture(u_curve, vec2(cell.r, .5)).r, texture(u_curve, vec2(cell.g, .5)).g, texture(u_curve, vec2(cell.b, .5)).b);
    l = luma(c);
    c = clamp(c + texture(u_curve, vec2(l * (255. / 256.) + .5 / 256., .5)).a - l, 0., 1.);

    // Цвет правится в OKLab: там оттенок, насыщенность и светлота не тянут друг друга за собой.
    vec3 lab = toLab(toLinear(c));
    float chroma = length(lab.yz);
    float hue = degrees(atan(lab.z, lab.y));
    hue = mod(hue - 25., 360.) + 25.;
    vec3 mixed = vec3(0.);
    for (int i = 0; i < 8; i++) {
        float t = (hue - BANDS[i]) / (BANDS[i + 1] - BANDS[i]);
        if (t < 0. || t > 1.) continue;
        mixed = mix(u_mixer[i], u_mixer[(i + 1) % 8], smoothstep(0., 1., t));
    }
    mixed *= smoothstep(0., .05, chroma);
    hue += mixed.x * 40. + u_hue * 180.;
    chroma *= (1. + mixed.y) * (1. + u_saturation * (u_saturation > 0. ? 1.1 : 1.)) * (1. + u_vibrance * (1. - smoothstep(0., .22, chroma)) * .9);
    lab = vec3(lab.x * (1. + mixed.z * .35), chroma * cos(radians(hue)), chroma * sin(radians(hue)));
    float dark = 1. - smoothstep(.15, .6, lab.x), bright = smoothstep(.5, .95, lab.x);
    lab.yz += u_tones[0] * dark + u_tones[1] * (1. - dark) * (1. - bright) + u_tones[2] * bright;
    c = clamp(toGamma(fromLab(lab)), 0., 1.);

    float shine = luma(soft);
    c = 1. - (1. - c) * (1. - shine * shine * u_glow * .6);
    c = mix(c, c * .78 + .14, u_fade);
    float edge = smoothstep(.3, 1., length((v_uv - .5) * 1.4142));
    c = u_vignette < 0. ? c * (1. + u_vignette * edge * .9) : mix(c, vec3(1.), u_vignette * edge * .8);
    if (u_grain > 0.) {
        // Зерно привязано к размеру кадра, чтобы в файле оно было таким же, как на экране.
        vec2 at = v_uv * aspect * 900.;
        float noise = grainAt(at) * .6 + grainAt(at * 1.9 + 17.) * .4 - .5;
        c += noise * u_grain * .42 * (1. - abs(luma(c) - .5));
    }
    color = vec4(clamp(c, 0., 1.), 1.);
}`;
