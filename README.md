# KDJ

Personal website of KDJ (Kim Dongjun).

White page. One Earth in the centre.

## Files

- `index.html`: the page
- `style.css`: layout and the three corner labels
- `globe.js`: the 3D globe, drawn pixel by pixel on a canvas (no libraries). Drag it to spin.
- `favicon.svg`

Land shapes load at runtime from Natural Earth 1:110m (`world-atlas` on jsDelivr). If that fails, a plain sphere is shown.

## Tweak

At the top of `globe.js`:

- `C`: colour palette (ocean, forest, desert, ice, atmosphere)
- `SPEED`: degrees per second
- `START_LON`: longitude facing you on load (132 = Korea)
- `TILT`, `PITCH`: angle of the axis

## Deploy (Cloudflare Pages)

- Framework preset: **None**
- Build command: *(empty)*
- Build output directory: `/`
