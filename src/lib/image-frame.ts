/** bg: the color around the picture when it is zoomed out (or shown whole) and doesn't fill its frame. */
export type ImageFrame = { x: number; y: number; zoom: number; fit: 'cover' | 'contain'; bg?: string };

/** How far a picture can be zoomed out (a quarter of the size that fills the frame) and in. */
export const MIN_ZOOM = .25;
export const MAX_ZOOM = 4;

const clamp = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;

export function normalizeImageFrame(value: any = {}): ImageFrame {
  const fit = value?.fit === 'contain' ? 'contain' : 'cover';
  const bg = typeof value?.bg === 'string' && /^#[0-9a-f]{6}$/i.test(value.bg) ? value.bg.toLowerCase() : undefined;
  return { x: clamp(value?.x, 50, 0, 100), y: clamp(value?.y, 50, 0, 100),
    zoom: clamp(value?.zoom, 1, MIN_ZOOM, MAX_ZOOM), fit, ...(bg ? { bg } : {}) };
}

/** The editor and the page use the same non-destructive framing. A picture smaller than its frame gets its color around it
 * (the shadow reaches past the frame, which cuts it off at its edges and corners). */
export function imageFrameStyle(value?: ImageFrame): string {
  const f = normalizeImageFrame(value);
  const around = f.bg && (f.zoom < 1 || f.fit === 'contain') ? `;background-color:${f.bg};box-shadow:0 0 0 400vmax ${f.bg}` : '';
  // Zoomed out below "fill": the whole picture is drawn (contain) and scaled so it shrinks smoothly from its filling size;
  // --zo marks it for fitZoomOut, which knows the picture's shape. Without script it still shows whole.
  const out = f.fit === 'cover' && f.zoom < 1;
  return `object-fit:${out ? 'contain' : f.fit};object-position:${f.x}% ${f.y}%;transform:scale(${f.zoom});transform-origin:${f.x}% ${f.y}%${out ? `;--zo:${f.zoom}` : ''}${around}`;
}

/** The scale that makes a zoomed-out picture (see imageFrameStyle) exactly `zoom` times the size that fills its frame. */
export function fitZoomOut(img: HTMLImageElement) {
  const z = parseFloat(img.style.getPropertyValue('--zo'));
  const w = img.clientWidth, h = img.clientHeight, nw = img.naturalWidth, nh = img.naturalHeight;
  if (!z || !w || !h || !nw || !nh) return;
  img.style.transform = `scale(${z * Math.max(w / nw, h / nh) / Math.min(w / nw, h / nh)})`;
}
/** The same, on the published page. */
export const ZOOM_OUT_SCRIPT = `<script>
window.yourlinkiFrames = () => document.querySelectorAll('img[style*="--zo"]').forEach(${fitZoomOut.toString().replace(/\s+/g, ' ')});
window.yourlinkiFrames();
document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') window.yourlinkiFrames(); }, true);
addEventListener('load', window.yourlinkiFrames); addEventListener('resize', window.yourlinkiFrames);
</script>`;

/** Convert a drag in screen pixels to a position in the fitted image. */
export function panImageFrame(frame: ImageFrame, dx: number, dy: number, width: number, height: number, naturalWidth: number, naturalHeight: number): ImageFrame {
  if (!width || !height || !naturalWidth || !naturalHeight) return normalizeImageFrame(frame);
  const scale = frame.fit === 'cover' ? Math.max(width / naturalWidth, height / naturalHeight) : Math.min(width / naturalWidth, height / naturalHeight);
  const spaceX = width - naturalWidth * scale * frame.zoom;
  const spaceY = height - naturalHeight * scale * frame.zoom;
  return normalizeImageFrame({ ...frame,
    x: frame.x + (Math.abs(spaceX) < 1 ? 0 : dx / spaceX * 100),
    y: frame.y + (Math.abs(spaceY) < 1 ? 0 : dy / spaceY * 100) });
}

/** The average color along a picture's edges, to fill around it when it is zoomed out. Undefined when the browser won't
 * let the page read the picture (an image from another site). */
export function edgeColor(img: HTMLImageElement): string | undefined {
  if (!img.naturalWidth || !img.naturalHeight) return undefined;
  try {
    const size = 24, canvas = img.ownerDocument.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true }); if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    // The most common color along the edges (a plain background wins over a few colored bits touching the edge).
    const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (x > 1 && x < size - 2 && y > 1 && y < size - 2) continue;
      const i = (y * size + x) * 4;
      if (data[i + 3] < 26) continue;
      const key = (data[i] >> 4) << 8 | (data[i + 1] >> 4) << 4 | data[i + 2] >> 4;
      const c = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      c.n++; c.r += data[i]; c.g += data[i + 1]; c.b += data[i + 2]; counts.set(key, c);
    }
    let best: { n: number; r: number; g: number; b: number } | undefined;
    for (const c of counts.values()) if (!best || c.n > best.n) best = c;
    if (!best) return undefined;
    return '#' + [best.r, best.g, best.b].map((v) => Math.round(v / best!.n).toString(16).padStart(2, '0')).join('');
  } catch { return undefined; }
}
