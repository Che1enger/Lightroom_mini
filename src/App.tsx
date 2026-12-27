import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CHANNEL_COLORS, CHANNEL_LABELS, CurveEditor } from './components/CurveEditor.tsx';
import { CropFrame } from './components/CropFrame.tsx';
import { ExportSheet } from './components/ExportSheet.tsx';
import { Histogram } from './components/Histogram.tsx';
import { Icon } from './components/Icon.tsx';
import { LookRow } from './components/LookRow.tsx';
import { Scale } from './components/Scale.tsx';
import { Spots } from './components/Spots.tsx';
import { Stage } from './components/Stage.tsx';
import { ToolButton, ToolRow } from './components/Tools.tsx';
import { BANDS, CHANNELS, EFFECTS, LIGHT, MAX_SPOTS, TOOLS, ZONES, emptyEdit, isStraight, straightLine } from './engine/edit.ts';
import type { AdjustKey, Band, Channel, Crop, CurvePoint, Edit, Mix, Spot, SpotKey, Tone, Zone } from './engine/edit.ts';
import { apply, cropToRatio, outputSize, outputToSource, turnedSize } from './engine/frame.ts';
import { LOOKS, makeLook } from './engine/looks.ts';
import type { Look } from './engine/looks.ts';
import { PhotoRenderer, wholeFrame } from './engine/renderer.ts';
import { useHistory } from './hooks/useHistory.ts';
import { openPhoto, openSample } from './photo.ts';
import type { Photo } from './photo.ts';

const TABS = [
    ['looks', 'Looks'], ['adjust', 'Adjust'], ['curves', 'Curves'], ['colour', 'Colour'],
    ['toning', 'Toning'], ['spots', 'Selective'], ['effects', 'Effects'], ['crop', 'Crop'],
] as const;
type Tab = (typeof TABS)[number][0];

const BAND_COLORS: Record<Band, string> = { red: '#f2493f', orange: '#f58a2c', yellow: '#f5cf2e', green: '#3fbf58', aqua: '#35c3c1', blue: '#3b82f0', purple: '#8d5cf0', magenta: '#e054b8' };
const SPOT_TOOLS: [SpotKey, string, string][] = [
    ['brightness', 'Brightness', 'brightness'], ['contrast', 'Contrast', 'contrast'], ['saturation', 'Saturation', 'saturation'],
    ['warmth', 'Warmth', 'temperature'], ['size', 'Size', 'size'],
];
const ICONS: Partial<Record<AdjustKey, string>> = { warmth: 'temperature' };
const RATIOS: [string, number | null][] = [['Free', null], ['Original', 0], ['1:1', 1], ['4:5', 4 / 5], ['5:4', 5 / 4], ['2:3', 2 / 3], ['3:2', 3 / 2], ['9:16', 9 / 16], ['16:9', 16 / 9]];
const CURVE_PRESETS: [string, CurvePoint[]][] = [
    ['Soft contrast', [[0, 0], [0.25, 0.2], [0.75, 0.8], [1, 1]]],
    ['Strong contrast', [[0, 0], [0.25, 0.13], [0.75, 0.87], [1, 1]]],
    ['Lighter', [[0, 0], [0.5, 0.62], [1, 1]]],
    ['Darker', [[0, 0], [0.5, 0.38], [1, 1]]],
    ['Matte', [[0, 0.12], [0.3, 0.29], [1, 0.95]]],
    ['Negative', [[0, 1], [1, 0]]],
];
const RAINBOW = `linear-gradient(90deg, ${Array.from({ length: 13 }, (_, i) => `oklch(0.74 0.15 ${i * 30})`).join(', ')})`;
const LOOKS_KEY = 'photo-editor-looks';
const UNTOUCHED = JSON.stringify(emptyEdit());

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function savedLooks(): Look[] {
    try {
        const looks = JSON.parse(localStorage.getItem(LOOKS_KEY) ?? '[]');
        return Array.isArray(looks) ? looks : [];
    } catch {
        return [];
    }
}

/** Значение, которое сейчас меняют шкала и движение по снимку. */
interface Control {
    id: string;
    label: string;
    title?: ReactNode;
    value: number;
    min: number;
    max: number;
    zero?: number;
    rest?: number;
    unit?: string;
    track?: string;
    set: (value: number) => void;
}

export function App() {
    const canvas = useRef<HTMLCanvasElement>(null);
    const renderer = useRef<PhotoRenderer | null>(null);
    const input = useRef<HTMLInputElement>(null);
    const [photo, setPhoto] = useState<Photo | null>(null);
    const [version, setVersion] = useState(0);
    const [unsupported, setUnsupported] = useState(false);
    const { value: edit, change, seal, undo, redo, reset, canUndo, canRedo } = useHistory<Edit>(emptyEdit);

    const [tab, setTab] = useState<Tab>('adjust');
    const [light, setLight] = useState<AdjustKey>('brightness');
    const [effect, setEffect] = useState<AdjustKey>('structure');
    const [channel, setChannel] = useState<Channel>('rgb');
    const [point, setPoint] = useState<number | null>(null);
    const [band, setBand] = useState<Band>('red');
    const [mix, setMix] = useState<keyof Mix>('saturation');
    const [zone, setZone] = useState<Zone>('shadows');
    const [tone, setTone] = useState<keyof Tone>('hue');
    const [spotId, setSpotId] = useState<number | null>(null);
    const [spotKey, setSpotKey] = useState<SpotKey>('brightness');
    const [ratio, setRatio] = useState('Free');

    const [plain, setPlain] = useState(false);
    const [showBins, setShowBins] = useState(false);
    const [bins, setBins] = useState<Float32Array[] | null>(null);
    const [exporting, setExporting] = useState(false);
    const [dropping, setDropping] = useState(false);
    const [ownLooks, setOwnLooks] = useState(savedLooks);
    const [message, setMessage] = useState('');

    const looks = useMemo(() => [...LOOKS, ...ownLooks], [ownLooks]);
    const look = looks.find(({ id }) => id === edit.look);
    const spot = edit.spots.find(({ id }) => id === spotId);
    const edited = useMemo(() => JSON.stringify(edit) !== UNTOUCHED, [edit]);

    /* Снимок */

    const show = useCallback(
        (next: Photo) => {
            try {
                renderer.current ??= new PhotoRenderer(canvas.current!, () => setVersion(now => now + 1));
                renderer.current.setPicture(next.picture);
            } catch (error) {
                console.error(error);
                setUnsupported(true);
                return;
            }
            setPhoto(next);
            setVersion(now => now + 1);
            reset(emptyEdit());
            setSpotId(null);
            setPoint(null);
            setRatio('Free');
        },
        [reset],
    );
    const open = useCallback(
        async (file: File | undefined | null) => {
            if (!file) return;
            try {
                show(await openPhoto(file, file.name));
            } catch {
                setMessage('This file won’t open as a photo. Try JPEG, PNG or WebP');
            }
        },
        [show],
    );
    useEffect(() => {
        let stale = false;
        openSample().then(sample => !stale && show(sample), () => setMessage('Open a photo to start'));
        return () => void (stale = true);
    }, [show]);

    useEffect(() => {
        const onPaste = (event: ClipboardEvent) => {
            const file = [...(event.clipboardData?.files ?? [])].find(({ type }) => type.startsWith('image/'));
            if (file) open(file);
        };
        const onDrag = (event: DragEvent) => {
            if (!event.dataTransfer?.types.includes('Files')) return;
            event.preventDefault();
            setDropping(event.type === 'dragover');
            if (event.type === 'drop') open(event.dataTransfer.files[0]);
        };
        addEventListener('paste', onPaste);
        for (const name of ['dragover', 'dragleave', 'drop'] as const) addEventListener(name, onDrag);
        return () => {
            removeEventListener('paste', onPaste);
            for (const name of ['dragover', 'dragleave', 'drop'] as const) removeEventListener(name, onDrag);
        };
    }, [open]);

    // Правки своего снимка жалко потерять, случайно закрыв вкладку.
    const unsaved = Boolean(photo?.own && edited);
    useEffect(() => {
        if (!unsaved) return;
        const onLeave = (event: BeforeUnloadEvent) => event.preventDefault();
        addEventListener('beforeunload', onLeave);
        return () => removeEventListener('beforeunload', onLeave);
    }, [unsaved]);

    useEffect(() => {
        if (!message) return;
        const timer = setTimeout(() => setMessage(''), 3200);
        return () => clearTimeout(timer);
    }, [message]);

    /* Гистограмма: под кривой — снимок до кривых, в углу — готовый. */

    const needBins = tab === 'curves' || showBins;
    useEffect(() => {
        if (!needBins || !version) return;
        const timer = setTimeout(() => {
            const engine = renderer.current!;
            const [w, h] = outputSize(edit.frame, engine.width, engine.height);
            const source = tab === 'curves' && !showBins ? { ...edit, curves: emptyEdit().curves } : edit;
            setBins(engine.histogram(source, look, w / h));
        }, 60);
        return () => clearTimeout(timer);
    }, [needBins, version, edit, look, tab, showBins]);

    /* Правки */

    const setAdjust = (key: AdjustKey, value: number) =>
        change(now => (now.adjust[key] === value ? now : { ...now, adjust: { ...now.adjust, [key]: value } }), `adjust-${key}`);
    const setCurve = (points: CurvePoint[], tag: string | null = `curve-${channel}`) =>
        change(now => ({ ...now, curves: { ...now.curves, [channel]: points } }), tag);
    const setSpot = (id: number, part: Partial<Spot>, tag: string) =>
        change(now => ({ ...now, spots: now.spots.map(item => (item.id === id ? { ...item, ...part } : item)) }), `spot-${id}-${tag}`);
    const setCrop = (crop: Crop) => change(now => ({ ...now, frame: { ...now.frame, crop } }), 'crop');

    const size = renderer.current && version ? { width: renderer.current.width, height: renderer.current.height } : { width: 3, height: 2 };
    const [turnedWidth, turnedHeight] = turnedSize(edit.frame, size.width, size.height);
    const ratioOf = (name: string) => {
        const value = RATIOS.find(([label]) => label === name)![1];
        return value === 0 ? turnedWidth / turnedHeight : value;
    };
    const locked = ratioOf(ratio);

    const chooseRatio = (name: string) => {
        setRatio(name);
        const value = ratioOf(name);
        if (value) change(now => ({ ...now, frame: { ...now.frame, crop: cropToRatio(now.frame.crop, value, turnedWidth, turnedHeight) } }));
    };
    const turn = () => {
        if (ratio !== 'Original' && ratio !== '1:1') setRatio('Free');
        change(now => {
            const { crop, turns, flipX, flipY } = now.frame;
            // Отражения считаются после поворота, поэтому при четверти оборота они меняются местами.
            return { ...now, frame: { ...now.frame, turns: (turns + 1) % 4, flipX: flipY, flipY: flipX, crop: { x: 1 - crop.y - crop.h, y: crop.x, w: crop.h, h: crop.w } } };
        });
    };
    const mirror = (axis: 'x' | 'y') =>
        change(now => {
            const { crop, angle, flipX, flipY } = now.frame;
            const flipped = axis === 'x' ? { ...crop, x: 1 - crop.x - crop.w } : { ...crop, y: 1 - crop.y - crop.h };
            return { ...now, frame: { ...now.frame, flipX: axis === 'x' ? !flipX : flipX, flipY: axis === 'y' ? !flipY : flipY, angle: angle ? -angle : 0, crop: flipped } };
        });

    const saveLook = () => {
        const label = `My look ${ownLooks.length + 1}`;
        const next = [...ownLooks, makeLook(edit, look, `own-${Date.now()}`, label)];
        setOwnLooks(next);
        try {
            localStorage.setItem(LOOKS_KEY, JSON.stringify(next));
            setMessage(`Saved as ${label}`);
        } catch {
            setMessage(`${label} will stay until you close the page`);
        }
    };
    const removeLook = (id: string) => {
        const next = ownLooks.filter(item => item.id !== id);
        change(now => ({ ...now, look: null }));
        setOwnLooks(next);
        try {
            localStorage.setItem(LOOKS_KEY, JSON.stringify(next));
        } catch {
            // хранилище закрыто: образ исчезнет вместе со страницей
        }
    };

    const map = outputToSource(edit.frame, size.width, size.height);
    const addSpot = (x: number, y: number) => {
        if (edit.spots.length >= MAX_SPOTS) {
            setMessage(`A photo can have ${MAX_SPOTS} points. Delete one to add another`);
            return;
        }
        const [sx, sy] = apply(map, x, y);
        const id = Math.max(0, ...edit.spots.map(item => item.id)) + 1;
        change(now => ({ ...now, spots: [...now.spots, { id, x: sx, y: sy, size: 40, brightness: 0, contrast: 0, saturation: 0, warmth: 0 }] }));
        setSpotId(id);
        if (spotKey === 'size') setSpotKey('brightness');
    };

    /* Шкала */

    const params = <T extends string>(options: [T, string, string][], chosen: T, choose: (value: T) => void) => (
        <span className="params">
            {options.map(([value, label, full]) => (
                <button key={value} type="button" aria-label={full} aria-pressed={value === chosen} onClick={() => choose(value)}>
                    {label}
                </button>
            ))}
        </span>
    );
    const adjustControl = (key: AdjustKey): Control => {
        const { label, min } = TOOLS.find(tool => tool.key === key)!;
        return { id: key, label, value: edit.adjust[key], min, max: 100, set: value => setAdjust(key, value) };
    };
    const control = ((): Control | null => {
        switch (tab) {
            case 'adjust':
                return adjustControl(light);
            case 'effects':
                return adjustControl(effect);
            case 'looks':
                return look
                    ? { id: 'strength', label: 'Strength', value: edit.strength, min: 0, max: 100, rest: 100, set: strength => change(now => ({ ...now, strength }), 'strength') }
                    : null;
            case 'colour':
                return {
                    id: `${band}-${mix}`,
                    label: `${band} ${mix}`,
                    title: params([['hue', 'Hue', 'Hue'], ['saturation', 'Sat', 'Saturation'], ['lightness', 'Light', 'Lightness']], mix, setMix),
                    value: edit.mixer[band][mix],
                    min: -100,
                    max: 100,
                    set: value => change(now => ({ ...now, mixer: { ...now.mixer, [band]: { ...now.mixer[band], [mix]: value } } }), `mix-${band}-${mix}`),
                };
            case 'toning': {
                const now = edit.tones[zone];
                const set = (part: Partial<Tone>) =>
                    change(all => ({ ...all, tones: { ...all.tones, [zone]: { ...all.tones[zone], ...part } } }), `tone-${zone}-${tone}`);
                return {
                    id: `${zone}-${tone}`,
                    label: `${zone} ${tone}`,
                    title: params([['hue', 'Hue', 'Hue'], ['strength', 'Strength', 'Strength']], tone, setTone),
                    value: now[tone],
                    min: 0,
                    max: tone === 'hue' ? 360 : 100,
                    rest: tone === 'hue' ? now.hue : 0,
                    unit: tone === 'hue' ? '°' : '',
                    track: tone === 'hue' ? RAINBOW : undefined,
                    // Оттенок без силы не виден, поэтому первая же правка оттенка её включает.
                    set: value => set(tone === 'hue' ? { hue: value, strength: now.strength || 40 } : { strength: value }),
                };
            }
            case 'spots': {
                if (!spot) return null;
                const [, label] = SPOT_TOOLS.find(([key]) => key === spotKey)!;
                const range = spotKey === 'size' ? { min: 5, zero: 5, rest: 40 } : { min: -100 };
                return { id: `${spot.id}-${spotKey}`, label, value: spot[spotKey], ...range, max: 100, set: value => setSpot(spot.id, { [spotKey]: value }, spotKey) };
            }
            case 'crop':
                return {
                    id: 'angle', label: 'Straighten', value: edit.frame.angle, min: -45, max: 45, unit: '°',
                    set: angle => change(now => ({ ...now, frame: { ...now.frame, angle } }), 'angle'),
                };
            case 'curves':
                return null;
        }
    })();

    const swipeFrom = useRef<number | null>(null);
    const swipe = (part: number | null) => {
        if (!control) return;
        if (part === null) {
            if (swipeFrom.current !== null) control.set(swipeFrom.current);
            endSwipe();
            return;
        }
        swipeFrom.current ??= control.value;
        control.set(Math.round(clamp(swipeFrom.current + part * (control.max - control.min) * 1.1, control.min, control.max)));
    };
    const endSwipe = () => {
        swipeFrom.current = null;
        seal();
    };

    /* Клавиатура */

    const shortcut = useRef<(event: KeyboardEvent) => void>(() => {});
    shortcut.current = event => {
        if (exporting) return;
        const key = event.key.toLowerCase();
        if (event.ctrlKey || event.metaKey) {
            const actions: Record<string, () => void> = {
                z: event.shiftKey ? redo : undo,
                y: redo,
                o: () => input.current?.click(),
                s: () => photo && setExporting(true),
            };
            if (!actions[key]) return;
            event.preventDefault();
            actions[key]();
        } else if (event.key === '\\') setPlain(event.type === 'keydown');
    };
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.type === 'keydown' || event.key === '\\') shortcut.current(event);
        };
        addEventListener('keydown', onKey);
        addEventListener('keyup', onKey);
        return () => {
            removeEventListener('keydown', onKey);
            removeEventListener('keyup', onKey);
        };
    }, []);

    /* Разметка */

    const cropping = tab === 'crop';
    const shownFrame = useMemo(() => (cropping ? { ...edit, frame: wholeFrame(edit.frame) } : edit), [cropping, edit]);
    const points = edit.curves[channel];
    const chosenPoint = point === null ? undefined : points[point];
    const changedTab: Record<Tab, boolean> = {
        looks: Boolean(edit.look),
        adjust: LIGHT.some(({ key }) => edit.adjust[key]),
        curves: CHANNELS.some(name => !isStraight(edit.curves[name])),
        colour: BANDS.some(name => Object.values(edit.mixer[name]).some(Boolean)),
        toning: ZONES.some(name => edit.tones[name].strength),
        spots: edit.spots.length > 0,
        effects: EFFECTS.some(({ key }) => edit.adjust[key]),
        crop: outputSize(edit.frame, size.width, size.height).join() !== [size.width, size.height].join() || edit.frame.flipX || edit.frame.flipY || edit.frame.turns > 0,
    };

    if (unsupported) {
        return (
            <main className="blocked">
                <h1>Photo editor</h1>
                <p>The editor works on the graphics card and needs WebGL 2. Turn on hardware acceleration in the browser settings or open the page in a newer browser.</p>
            </main>
        );
    }

    return (
        <main className="app">
            <h1 className="hidden">Photo editor</h1>
            <div className="bar">
                <div className="bar__group">
                    <button type="button" className="round-button" aria-label="Undo" disabled={!canUndo} onClick={undo}><Icon name="undo" /></button>
                    <button type="button" className="round-button" aria-label="Redo" disabled={!canRedo} onClick={redo}><Icon name="redo" /></button>
                    <button
                        type="button"
                        className="round-button"
                        aria-label="Hold to see the original"
                        aria-pressed={plain}
                        disabled={!edited}
                        onPointerDown={event => {
                            event.currentTarget.setPointerCapture(event.pointerId);
                            setPlain(true);
                        }}
                        onPointerUp={() => setPlain(false)}
                        onPointerCancel={() => setPlain(false)}
                        onKeyDown={event => event.key === ' ' && setPlain(true)}
                        onKeyUp={() => setPlain(false)}
                        onBlur={() => setPlain(false)}
                        onContextMenu={event => event.preventDefault()}
                    >
                        <Icon name="compare" />
                    </button>
                    <button type="button" className="round-button" aria-label="Histogram" aria-pressed={showBins} onClick={() => setShowBins(!showBins)}><Icon name="histogram" /></button>
                    <button type="button" className="round-button" aria-label="Reset all edits" disabled={!edited} onClick={() => change(emptyEdit)}><Icon name="reset" /></button>
                </div>
                <div className="bar__group">
                    <label className="pill">
                        <Icon name="image" />
                        <span>Use your photo</span>
                        <input
                            ref={input}
                            type="file"
                            accept="image/*"
                            aria-label="Use your photo"
                            onChange={event => {
                                open(event.target.files?.[0]);
                                event.target.value = '';
                            }}
                        />
                    </label>
                    <button type="button" className="pill pill--sun" disabled={!photo} onClick={() => setExporting(true)}>
                        Export
                    </button>
                </div>
            </div>

            <Stage
                renderer={renderer}
                canvas={canvas}
                version={version}
                edit={shownFrame}
                look={look}
                plain={plain}
                zoomable={tab !== 'curves' && !cropping}
                onSwipe={control && !cropping ? swipe : null}
                onSwipeEnd={endSwipe}
                onTap={tab === 'spots' ? addSpot : null}
                overlay={area =>
                    tab === 'curves' && !plain && (
                        <CurveEditor
                            size={Math.floor(Math.min(area.width - 44, area.height - 28, 440))}
                            channel={channel}
                            points={points}
                            bins={bins}
                            chosen={point}
                            onChoose={setPoint}
                            onChange={setCurve}
                            onSeal={seal}
                        />
                    )
                }
            >
                {view => (
                    <>
                        {cropping && (
                            <CropFrame crop={edit.frame.crop} ratio={locked && (locked * turnedHeight) / turnedWidth} width={view.width} height={view.height} onChange={setCrop} onSeal={seal} />
                        )}
                        {tab === 'spots' && !plain && (
                            <Spots
                                spots={edit.spots}
                                chosen={spotId}
                                toSource={map}
                                source={size}
                                view={view}
                                onChoose={setSpotId}
                                onMove={(id, x, y) => setSpot(id, { x, y }, 'place')}
                                onSeal={seal}
                            />
                        )}
                    </>
                )}
            </Stage>
            {showBins && bins && <Histogram bins={bins} />}

            <div className="panel">
                <div className="panel__strip">
                    {control && (
                        <Scale key={control.id} {...control} onChange={control.set} onSeal={seal} />
                    )}
                    {tab === 'looks' && look?.own && (
                        <button type="button" className="text-button panel__remove" onClick={() => removeLook(look.id)}>Delete {look.label}</button>
                    )}
                    {!control && tab === 'looks' && <p className="hint">Pick a look. You can change its strength and keep editing on top.</p>}
                    {!control && tab === 'spots' && <p className="hint">Tap the part of the photo you want to change. Similar colours around it change too.</p>}
                    {tab === 'curves' && (
                        <>
                            <div className="scale__row">
                                <span>{CHANNEL_LABELS[channel]}</span>
                                <output>{chosenPoint ? `${Math.round(chosenPoint[0] * 255)} → ${Math.round(chosenPoint[1] * 255)}` : 'Tap the line'}</output>
                                <button
                                    type="button"
                                    className="text-button"
                                    hidden={isStraight(points)}
                                    onClick={() => {
                                        setPoint(null);
                                        setCurve(straightLine(), null);
                                    }}
                                >
                                    Reset
                                </button>
                            </div>
                            <div className="chips" role="group" aria-label="Ready curves">
                                {CURVE_PRESETS.map(([label, preset]) => (
                                    <button
                                        key={label}
                                        type="button"
                                        onClick={() => {
                                            setPoint(null);
                                            setCurve(preset, null);
                                        }}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                        </>
                    )}
                </div>

                {(tab === 'adjust' || tab === 'effects') && (
                    <ToolRow key={tab} label="Tools">
                        {(tab === 'adjust' ? LIGHT : EFFECTS).map(({ key, label }) => (
                            <ToolButton
                                key={key}
                                label={label}
                                icon={ICONS[key] ?? key}
                                pressed={key === (tab === 'adjust' ? light : effect)}
                                changed={edit.adjust[key] !== 0}
                                onClick={() => (tab === 'adjust' ? setLight(key) : setEffect(key))}
                            />
                        ))}
                    </ToolRow>
                )}
                {tab === 'looks' && (
                    <LookRow
                        renderer={renderer}
                        version={version}
                        frame={edit.frame}
                        looks={looks}
                        chosen={edit.look}
                        onChoose={id => change(now => ({ ...now, look: id, strength: 100 }))}
                        onSave={saveLook}
                        canSave={edited}
                    />
                )}
                {tab === 'curves' && (
                    <ToolRow label="Channel">
                        {CHANNELS.map(name => (
                            <ToolButton
                                key={name}
                                label={CHANNEL_LABELS[name]}
                                art={<i className="swatch" style={{ background: CHANNEL_COLORS[name] }} />}
                                pressed={name === channel}
                                changed={!isStraight(edit.curves[name])}
                                onClick={() => {
                                    setChannel(name);
                                    setPoint(null);
                                }}
                            />
                        ))}
                    </ToolRow>
                )}
                {tab === 'colour' && (
                    <ToolRow label="Colour">
                        {BANDS.map(name => (
                            <ToolButton
                                key={name}
                                label={name[0].toUpperCase() + name.slice(1)}
                                art={<i className="swatch" style={{ background: BAND_COLORS[name] }} />}
                                pressed={name === band}
                                changed={Object.values(edit.mixer[name]).some(Boolean)}
                                onClick={() => setBand(name)}
                            />
                        ))}
                    </ToolRow>
                )}
                {tab === 'toning' && (
                    <ToolRow label="Tones">
                        {ZONES.map((name, i) => (
                            <ToolButton
                                key={name}
                                label={name[0].toUpperCase() + name.slice(1)}
                                art={<i className="swatch" style={{ background: `oklch(${0.42 + i * 0.22} ${(edit.tones[name].strength / 100) * 0.17} ${edit.tones[name].hue})` }} />}
                                pressed={name === zone}
                                changed={edit.tones[name].strength > 0}
                                onClick={() => setZone(name)}
                            />
                        ))}
                    </ToolRow>
                )}
                {tab === 'spots' && (
                    <ToolRow label="Point">
                        {SPOT_TOOLS.map(([key, label, icon]) => (
                            <ToolButton key={key} label={label} icon={icon} disabled={!spot} pressed={Boolean(spot) && key === spotKey} changed={Boolean(key !== 'size' && spot?.[key])} onClick={() => setSpotKey(key)} />
                        ))}
                        <ToolButton
                            label="Delete"
                            icon="trash"
                            disabled={!spot}
                            onClick={() => {
                                change(now => ({ ...now, spots: now.spots.filter(({ id }) => id !== spotId) }));
                                setSpotId(null);
                            }}
                        />
                    </ToolRow>
                )}
                {cropping && (
                    <ToolRow label="Crop">
                        <ToolButton label="Rotate" icon="rotate" onClick={turn} />
                        <ToolButton label="Mirror" icon="mirror" onClick={() => mirror('x')} />
                        <ToolButton label="Flip" icon="flip" onClick={() => mirror('y')} />
                        {RATIOS.map(([name]) => {
                            const value = ratioOf(name);
                            return (
                                <ToolButton
                                    key={name}
                                    label={name}
                                    art={<i className={value ? 'ratio' : 'ratio ratio--free'} style={{ aspectRatio: value ?? 1, [value && value > 1 ? 'width' : 'height']: 20 }} />}
                                    pressed={name === ratio}
                                    onClick={() => chooseRatio(name)}
                                />
                            );
                        })}
                    </ToolRow>
                )}

                <nav className="tabs" aria-label="Sections">
                    {TABS.map(([id, label]) => (
                        <button
                            key={id}
                            type="button"
                            aria-pressed={id === tab}
                            className={changedTab[id] ? 'is-changed' : ''}
                            onClick={event => {
                                setTab(id);
                                seal();
                                event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
                            }}
                        >
                            {label}
                        </button>
                    ))}
                </nav>
            </div>

            {exporting && photo && (
                <ExportSheet
                    photo={photo}
                    edit={edit}
                    look={look}
                    onClose={() => setExporting(false)}
                    onDone={text => {
                        setExporting(false);
                        setMessage(text);
                    }}
                />
            )}
            {dropping && <p className="drop">Drop the photo to open it</p>}
            <p className={message ? 'toast is-shown' : 'toast'} role="status">{message}</p>
        </main>
    );
}
