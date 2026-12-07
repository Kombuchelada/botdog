# GlizzyClicker's pixel art is manifest-driven, with a fallback per surface

`game.js` reads `assets/clicker/manifest.json` at boot. Any PNG it lists and
finds is drawn; a missing PNG reverts that one surface to its hand-drawn SVG or
raw emoji, and a missing manifest or directory reverts them all, never breaking
the page. The recipe and the asset table are in
[docs/clicker-art.md](../clicker-art.md).

## Context

The game's art was hand-drawn SVGs plus raw emoji. It was replaced with
PixelLab pixel art (`24f7755`): a hero mascot, the golden glizzy, 12 building
icons, and about 67 emoji icons, with more added since (`56b2b12`). Generated
art gets regenerated one asset at a time, and the game renders emoji from
upgrade and bonus definitions that grow, so it has to keep working with any
subset of the art present.

Pixel art also only looks right at integer multiples of its native size. A 24px
icon or a 150px golden glizzy shears the pixel grid unevenly, which is visible.

## Decision

- `scripts/clicker-import-art.mjs` imports from a staging directory into
  `assets/clicker/` and writes `manifest.json`. It gates on exact size per kind
  (hero and golden 120×90, buildings 40×40, emoji 32×32), transparent corners,
  and content covering at least 20% of the canvas. It never resamples: a
  wrong-size PNG means regenerate, not stretch. It owns `EMOJI_NAMES`, the
  emoji-character → icon-name table.
- `game.js` keeps only manifest entries whose file exists, and falls back per
  surface: hero and golden to the SVGs, a building to its `BUILDING_SVGS` entry,
  an emoji to the character. Art is served at `/game/art/*`.
- Art draws only at integer multiples of its native size (hero ×3, golden ×2,
  icons ×1 or ÷2), with `.px-art` (`image-rendering: pixelated`).
- The golden glizzy is a programmatic gold hue-remap of the hero, not a
  generation, so its silhouette always matches. If the hero changes, re-run the
  remap, not a prompt.

## Alternatives rejected

- **Replace the SVGs and emoji outright.** One missing or bad file would break
  the page, and the art couldn't land piecemeal.
- **Resample to fit.** Shears the pixel grid; the gate refuses instead.
- **Generate the golden glizzy.** Image-to-image kept the sausage red at every
  strength that kept the face.

## Consequences

- The SVGs and raw emoji stay in the code as fallbacks. Deleting a PNG and its
  manifest line is a supported way to revert one surface.
- A new emoji in the game renders as the raw character until an icon is
  generated and imported.
- An `<img>` size for an icon must be 32 or 16 px; anything else shears.
