import { createRequire } from 'node:module';
import sharp from 'sharp';

// Use the same packaged typeface on CI and local machines. Neither the font nor
// the renderer is sent to browsers.
const fontfile = createRequire(import.meta.url).resolve(
  '@expo-google-fonts/lxgw-marker-gothic/400Regular/LXGWMarkerGothic_400Regular.ttf',
);
let background;

async function stationery() {
  const wash = Buffer.from(`<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="paper" x2="1" y2="0.09" gradientUnits="objectBoundingBox">
      <stop stop-color="#fffcf6"/>
      <stop offset=".55" stop-color="#fffcf6" stop-opacity=".97"/>
      <stop offset=".71" stop-color="#fffcf6" stop-opacity=".86"/>
      <stop offset=".9" stop-color="#fffcf6" stop-opacity="0"/>
    </linearGradient></defs>
    <rect width="1200" height="630" fill="url(#paper)"/>
    <rect x="76" y="498" width="470" height="2" fill="#a8c6c7"/>
  </svg>`);
  const leaf = await sharp('public/shore.svg').resize(64, 64).png().toBuffer();
  return sharp('public/images/shore-day-1600.webp')
    .resize(1200, 630, { position: 'right' })
    .composite([{ input: wash }, { input: leaf, left: 68, top: 48 }])
    .raw()
    .toBuffer({ resolveWithObject: true });
}

// Let Pango wrap CJK and Latin words together. Measure the actual glyphs,
// reducing the size only when needed for long titles and unbroken identifiers.
async function label(value, size, color, width, height) {
  const escaped = value.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  for (;;) {
    const { data, info } = await sharp({
      text: {
        text: `<span foreground="${color}">${escaped}</span>`,
        font: `LXGW Marker Gothic ${size}`,
        fontfile,
        width,
        wrap: 'word-char',
        spacing: Math.round(size * 0.2),
        rgba: true,
      },
    })
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (info.height <= height && info.width <= width) return { input: data, raw: info };
    if (size <= 12) throw new Error('Share image text exceeds its bounds');
    size = Math.max(12, Math.floor(size * 0.88));
  }
}

export async function renderShareImage({ title, category, author, site, date }) {
  const paper = await (background ??= stationery());
  const heading = await label(title.replace(/：(?=.{6})/u, '：\n'), 68, '#1a3544', 760, 264);
  const top = Math.round(335 - heading.raw.height / 2);
  return (
    sharp(paper.data, { raw: paper.info })
      .composite([
        { ...(await label(site, 40, '#23495a', 620, 52)), left: 144, top: 63 },
        { ...(await label(category, 32, '#a24a3b', 710, 42)), left: 76, top: top - 63 },
        { ...heading, left: 74, top },
        { ...(await label(`${author}   ·   ${date}`, 30, '#385a65', 710, 45)), left: 76, top: 532 },
      ])
      // Keep the sky and paper gradients in truecolour. Palette dithering speckles both.
      .removeAlpha()
      .png({ compressionLevel: 9, adaptiveFiltering: true })
      .toBuffer()
  );
}
