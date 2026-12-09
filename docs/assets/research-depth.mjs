// Reversed Cividis samples at equally spaced forward distances.
const stops = ['#fee838', '#e5cf52', '#c8b866', '#aea371', '#948e77', '#7c7b78',
  '#666970', '#4f576c', '#35456c', '#083370', '#00224e'];
export const maxDepth = 100;
const channels = stops.map(hex => hex.slice(1).match(/.{2}/g).map(channel => Number.parseInt(channel, 16)));
const palette = Array.from({ length: 501 }, (_, index) => {
  const at = index / 50;
  const lower = Math.floor(at);
  const weight = at - lower;
  return channels[lower].map((channel, i) => Math.round(channel * (1 - weight) +
    (channels[lower + 1]?.[i] ?? channel) * weight));
});
const paletteIndex = distance => Math.min(500, Math.max(0, Math.round(distance * 5)));
const cssColors = palette.map(rgb => '#' + rgb.map(c => c.toString(16).padStart(2, '0')).join(''));

export const depthColor = distance => cssColors[paletteIndex(distance)];

const linearize = value => {
  const channel = value / 255;
  return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
};
export function depthTextColor(distance) {
  const [red, green, blue] = palette[paletteIndex(distance)];
  const luminance = .2126 * linearize(red) + .7152 * linearize(green) + .0722 * linearize(blue);
  return luminance >= .179 ? '#000000' : '#ffffff';
}

export function fillDepthScale(node, labelText, withChange = false) {
  const label = document.createElement('strong');
  label.textContent = labelText + ' · model-m';
  const bar = document.createElement('span');
  bar.className = 'research-depth-bar';
  bar.style.background = 'linear-gradient(90deg, ' + stops.join(', ') + ')';
  const ticks = document.createElement('div');
  ticks.className = 'research-depth-ticks';
  for (const distance of ['0', '25', '50', '75', '100+']) {
    const tick = document.createElement('span');
    tick.textContent = distance;
    ticks.append(tick);
  }
  node.append(label, bar, ticks);
  if (withChange) {
    const hint = document.createElement('span');
    hint.className = 'research-depth-hint';
    hint.textContent = '작은 색칸은 같은 차량의 약 0.5초 전 · ↓ 가까워짐 · ↑ 멀어짐';
    node.append(hint);
  }
}

function colorizeMask(mask, distanceAt, strength) {
  const surface = document.createElement('canvas');
  surface.width = mask.naturalWidth;
  surface.height = mask.naturalHeight;
  const { width, height } = surface;
  const ctx = surface.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(mask, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height);
  for (let y = 0; y < height; y++) {
    const v = (y + .5) / height;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (!pixels.data[i + 3]) continue;
      const distance = distanceAt((x + .5) / width, v);
      if (!Number.isFinite(distance) || distance <= 0 || distance > maxDepth) {
        pixels.data[i + 3] = 0;
        continue;
      }
      const [r, g, b] = palette[paletteIndex(distance)];
      pixels.data[i] = r;
      pixels.data[i + 1] = g;
      pixels.data[i + 2] = b;
      pixels.data[i + 3] = Math.min(208, strength + pixels.data[i + 3] * .5);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return surface;
}

const paintedRoad = new WeakMap();
const paintedTop = new WeakMap();

export function roadDepthMask(record, mask) {
  if (!record.depthPlane || !mask?.complete || !mask.naturalWidth) return null;
  if (paintedRoad.has(record)) return paintedRoad.get(record);
  const [forward, denominator] = record.depthPlane;
  const image = colorizeMask(mask, (x, y) =>
    (forward[0] * x + forward[1] * y + forward[2]) /
    (denominator[0] * x + denominator[1] * y + denominator[2]), 112);
  const ctx = image.getContext('2d');
  for (const actor of record.actors) {
    if (!actor.box) continue;
    const [left, top, right, bottom] = actor.box;
    ctx.clearRect(left * image.width, top * image.height,
      (right - left) * image.width, (bottom - top) * image.height);
  }
  paintedRoad.set(record, image);
  return image;
}

export function topDepthMask(record, mask) {
  if (paintedTop.has(record)) return paintedTop.get(record);
  const image = colorizeMask(mask, (_x, y) => record.topview.ground.forward * (1 - y), 126);
  paintedTop.set(record, image);
  return image;
}
