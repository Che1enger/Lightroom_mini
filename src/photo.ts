import type { Edit } from './engine/edit.ts';
import { outputSize } from './engine/frame.ts';
import type { Look } from './engine/looks.ts';
import { PhotoRenderer } from './engine/renderer.ts';
import type { Picture } from './engine/renderer.ts';

export interface Photo {
    picture: Picture;
    name: string;
    own: boolean;
}

export async function openPhoto(file: Blob, name: string, own = true): Promise<Photo> {
    // Снимок с телефона часто лежит на боку, а поворот записан отдельно. Браузер учтёт его сам.
    const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { picture, name: name.replace(/\.[^.]+$/, '') || 'photo', own };
}

export async function openSample(): Promise<Photo> {
    const response = await fetch('/sample.webp');
    return openPhoto(await response.blob(), 'underpass', false);
}

export type Format = 'image/jpeg' | 'image/png' | 'image/webp';
export const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Готовит файл в полном размере на отдельном холсте, чтобы не трогать тот, что на экране. */
export class Exporter {
    private canvas = document.createElement('canvas');
    private renderer: PhotoRenderer;
    private edit: Edit;
    private look: Look | undefined;
    private drawn = '';

    constructor(picture: Picture, edit: Edit, look: Look | undefined) {
        this.renderer = new PhotoRenderer(this.canvas);
        this.renderer.setPicture(picture);
        this.edit = edit;
        this.look = look;
    }

    size(longSide: number): [number, number] {
        const [w, h] = outputSize(this.edit.frame, this.renderer.width, this.renderer.height);
        const scale = Math.min(1, longSide / Math.max(w, h));
        return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
    }

    async encode(longSide: number, format: Format, quality: number): Promise<Blob> {
        const [width, height] = this.size(longSide);
        const key = `${width}×${height}`;
        if (this.drawn !== key) {
            this.renderer.render(this.edit, this.look, { width, height });
            this.drawn = key;
        }
        return new Promise((resolve, reject) =>
            this.canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The file could not be created'))), format, quality / 100),
        );
    }

    dispose() {
        this.renderer.dispose();
    }
}
