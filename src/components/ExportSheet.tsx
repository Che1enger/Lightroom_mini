import { useEffect, useRef, useState } from 'react';
import type { Edit } from '../engine/edit.ts';
import type { Look } from '../engine/looks.ts';
import { EXTENSIONS, Exporter } from '../photo.ts';
import type { Format, Photo } from '../photo.ts';
import { Icon } from './Icon.tsx';
import { Scale } from './Scale.tsx';

const FORMATS: [Format, string][] = [['image/jpeg', 'JPEG'], ['image/webp', 'WebP'], ['image/png', 'PNG']];
const SIZES: [number, string][] = [[Infinity, 'Full size'], [2048, '2048 px'], [1080, '1080 px']];

function Choice<T extends string | number>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T; onChange: (value: T) => void }) {
    return (
        <div className="segmented" role="group" aria-label={label}>
            {options.map(([option, name]) => (
                <button key={name} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>
                    {name}
                </button>
            ))}
        </div>
    );
}

const weight = (bytes: number) => (bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

interface Props {
    photo: Photo;
    edit: Edit;
    look: Look | undefined;
    onClose: () => void;
    onDone: (message: string) => void;
}

export function ExportSheet({ photo, edit, look, onClose, onDone }: Props) {
    const dialog = useRef<HTMLDialogElement>(null);
    const exporter = useRef<Exporter | null>(null);
    const [format, setFormat] = useState<Format>('image/jpeg');
    const [size, setSize] = useState(Infinity);
    const [quality, setQuality] = useState(92);
    const [file, setFile] = useState<File | null>(null);
    const [problem, setProblem] = useState(false);

    useEffect(() => {
        const element = dialog.current!;
        if (!element.open) element.showModal();
        return () => {
            exporter.current?.dispose();
            exporter.current = null;
        };
    }, []);

    useEffect(() => {
        let stale = false;
        setFile(null);
        const timer = setTimeout(async () => {
            try {
                exporter.current ??= new Exporter(photo.picture, edit, look);
                const blob = await exporter.current.encode(size, format, quality);
                // Safari не умеет WebP и молча отдаёт PNG, поэтому расширение берём у готового файла.
                if (!stale) setFile(new File([blob], `${photo.name}-edited.${EXTENSIONS[blob.type]}`, { type: blob.type }));
            } catch {
                if (!stale) setProblem(true);
            }
        }, 150);
        return () => {
            stale = true;
            clearTimeout(timer);
        };
    }, [photo, edit, look, size, format, quality]);

    const download = () => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(file!);
        link.download = file!.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
        onDone('Photo downloaded');
    };
    const copy = async () => {
        try {
            const png = exporter.current!.encode(size, 'image/png', 100);
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
            onDone('Photo copied');
        } catch {
            onDone('The browser did not allow copying. Download the photo instead');
        }
    };
    const canShare = Boolean(file && navigator.canShare?.({ files: [file] }));
    const [width, height] = exporter.current?.size(size) ?? [0, 0];

    return (
        <dialog
            ref={dialog}
            className="sheet-dialog"
            aria-labelledby="export-title"
            onClose={onClose}
            onClick={event => event.target === dialog.current && dialog.current.close()}
        >
            <div className="export">
                <div className="export__head">
                    <h2 id="export-title">Export</h2>
                    <button type="button" className="round-button" aria-label="Close" onClick={() => dialog.current!.close()}>
                        <Icon name="close" />
                    </button>
                </div>
                <Choice label="Format" options={FORMATS} value={format} onChange={setFormat} />
                <Choice label="Size" options={SIZES} value={size} onChange={setSize} />
                {format !== 'image/png' && <Scale label="Quality" value={quality} min={40} max={100} zero={40} rest={92} onChange={setQuality} onSeal={() => {}} />}
                <p className="export__file" aria-live="polite">
                    {problem ? 'The photo is too large for this device. Choose a smaller size.' : file ? `${width} × ${height}, ${weight(file.size)}` : 'Preparing the file'}
                </p>
                <div className="export__actions">
                    <button type="button" className="button button--go" disabled={!file} onClick={download}>
                        <Icon name="download" />
                        Download
                    </button>
                    {canShare ? (
                        <button type="button" className="button" onClick={() => navigator.share({ files: [file!] }).then(() => onDone('Photo shared'), () => {})}>
                            <Icon name="share" />
                            Share
                        </button>
                    ) : (
                        <button type="button" className="button" disabled={!file} onClick={copy}>
                            <Icon name="copy" />
                            Copy
                        </button>
                    )}
                </div>
            </div>
        </dialog>
    );
}
