# Photo editor

A photo editor that runs entirely in the browser. Photos are processed on your graphics card and never leave the device.

![The editor with a contrast curve open over a photo](docs/editor.webp)

## What it can do

- **Looks:** 13 ready looks with live previews and adjustable strength. You can save your own edits as a look.
- **Adjust:** brightness, contrast, saturation, warmth, hue, exposure, highlights, shadows, whites, blacks, vibrance and tint.
- **Curves:** RGB, red, green, blue and luma, with a histogram under the line and six ready curves.
- **Colour:** hue, saturation and lightness for each of eight colours.
- **Toning:** a separate tint for shadows, midtones and highlights.
- **Selective:** up to eight points that change only similar colours around them.
- **Effects:** structure, sharpness, denoise, dehaze, vignette, grain, fade, glow and blur.
- **Crop:** nine ratios, rotation, mirroring and straightening.
- **Export:** JPEG, WebP or PNG in full size, 2048 px or 1080 px. You can also copy or share the result.

Drag across the photo to change the selected value. Pinch or scroll to zoom, double-tap to fit. Open a photo with the button, by dropping it on the page or by pasting it.

| Keys | Action |
| --- | --- |
| Ctrl/Cmd + Z, Ctrl/Cmd + Shift + Z | Undo, redo |
| Hold `\` | Show the original |
| Ctrl/Cmd + O | Open a photo |
| Ctrl/Cmd + S | Export |
| Arrows, Delete | Move or delete the selected curve point |

## How it works

React and TypeScript draw the interface. The photo is processed by WebGL 2 shaders written for this project, without image libraries. `src/engine` knows nothing about React, so the same code also runs on the project cover in my [portfolio](https://ivan-synenko.vercel.app).

Every edit is stored as numbers and applied to the original photo each time, so quality is not lost and any step can be undone.

## Run it

You need Node.js 22.18 or newer.

```bash
npm install
npm run dev
```

`npm test` checks the curves, crop and looks. `npm run build` checks the types and builds the site into `dist`.
