/**
 * The Houses of the realm. Sigils are drawn in a 100 x 100 box as layers of SVG paths,
 * so the same shapes paint the 3D banners (Canvas Path2D) and the HTML labels (inline SVG).
 * Colours live in look.css as --house-<id>-field and --house-<id>-charge.
 */
export type Kind = 'stronghold' | 'records' | 'watchtower' | 'riverkeep' | 'fortress' | 'tourney' | 'forgetown';
export type Layer = { d: string; paint: 'field' | 'charge'; stroke?: number };
export type House = { id: string; name: string; words: string; kind: Kind; sigil: Layer[] };

const circle = (cx: number, cy: number, r: number) => `M${cx + r} ${cy} A${r} ${r} 0 1 1 ${cx - r} ${cy} A${r} ${r} 0 1 1 ${cx + r} ${cy} Z`;

/** a wavy disc, like the edge of a pressed wax seal */
function waxSeal(cx: number, cy: number, r: number, lobes: number, depth: number) {
  let d = '';
  for (let k = 0; k <= lobes * 8; k++) {
    const a = (k / (lobes * 8)) * Math.PI * 2;
    const rr = r + Math.sin(a * lobes) * depth;
    d += `${k ? 'L' : 'M'}${(cx + Math.cos(a) * rr).toFixed(2)} ${(cy + Math.sin(a) * rr).toFixed(2)} `;
  }
  return d + 'Z';
}

/** a cog: teeth on a ring */
function gear(cx: number, cy: number, r: number, teeth: number, tooth: number) {
  let d = '';
  const steps = teeth * 4;
  for (let k = 0; k < steps; k++) {
    const a0 = (k / steps) * Math.PI * 2, a1 = ((k + 1) / steps) * Math.PI * 2;
    const rr = k % 4 < 2 ? r + tooth : r;
    d += `${k ? 'L' : 'M'}${(cx + Math.cos(a0) * rr).toFixed(2)} ${(cy + Math.sin(a0) * rr).toFixed(2)} L${(cx + Math.cos(a1) * rr).toFixed(2)} ${(cy + Math.sin(a1) * rr).toFixed(2)} `;
  }
  return d + 'Z';
}

export const HOUSES: House[] = [
  {
    id: 'arrival', name: 'The stronghold', words: '', kind: 'stronghold',
    sigil: [
      { d: 'M8 84 L36 40 L48 56 L62 32 L92 84 Z', paint: 'charge' },
      { d: 'M62 32 L70 45 L65 43 L62 48 L58 43 L54 45 Z M36 40 L42 50 L38 48 L34 52 L31 48 Z', paint: 'field' },
      { d: 'M50 4 L53.5 14.5 L64 18 L53.5 21.5 L50 32 L46.5 21.5 L36 18 L46.5 14.5 Z', paint: 'charge' },
    ],
  },
  {
    id: 'govresolve', name: 'House GovResolve', words: 'Word for word', kind: 'records',
    sigil: [
      { d: 'M28 28 H72 V66 H28 Z', paint: 'charge' },
      { d: 'M14 26 Q14 20 20 20 H26 Q32 20 32 26 V70 Q32 76 26 76 H20 Q14 76 14 70 Z', paint: 'charge' },
      { d: 'M68 26 Q68 20 74 20 H80 Q86 20 86 26 V70 Q86 76 80 76 H74 Q68 76 68 70 Z', paint: 'charge' },
      { d: 'M38 36 H62 V39.5 H38 Z M38 44 H62 V47.5 H38 Z M38 52 H54 V55.5 H38 Z', paint: 'field' },
      { d: circle(58, 72, 13), paint: 'field' },
      { d: 'M52 80 L47 95 L53 91 L56 96 L58 82 Z M62 80 L67 95 L61 91 L58 96 L57 82 Z', paint: 'charge' },
      { d: circle(58, 72, 10), paint: 'charge' },
    ],
  },
  {
    id: 'provenance', name: 'House Provenance', words: 'What is ours stays ours', kind: 'watchtower',
    sigil: [
      { d: waxSeal(50, 50, 38, 14, 2.6), paint: 'charge' },
      { d: 'M20 50 Q50 22 80 50 Q50 78 20 50 Z', paint: 'field' },
      { d: circle(50, 50, 12), paint: 'charge' },
      { d: circle(50, 50, 5), paint: 'field' },
    ],
  },
  {
    id: 'pharmsignals', name: 'House PharmSignals', words: 'We see the harm first', kind: 'riverkeep',
    sigil: [
      { d: 'M28 16 H72 Q72 50 50 56 Q28 50 28 16 Z', paint: 'charge' },
      { d: 'M46.5 54 H53.5 V76 H46.5 Z', paint: 'charge' },
      { d: 'M30 90 Q34 76 50 75 Q66 76 70 90 Z', paint: 'charge' },
      { d: 'M24 70 C34 60 62 74 70 62 C78 50 70 38 80 30', paint: 'field', stroke: 10 },
      { d: 'M24 70 C34 60 62 74 70 62 C78 50 70 38 80 30', paint: 'charge', stroke: 4.5 },
      { d: circle(81, 28, 5.5), paint: 'charge' },
    ],
  },
  {
    id: 'sovereign', name: 'House Sovereign', words: 'Nothing leaves the walls', kind: 'fortress',
    sigil: [
      { d: 'M32 30 H68 V90 H32 Z', paint: 'charge' },
      { d: 'M26 24 H74 V36 H26 Z M26 12 H36 V24 H26 Z M45 12 H55 V24 H45 Z M64 12 H74 V24 H64 Z', paint: 'charge' },
      { d: 'M39 90 V68 A11 11 0 0 1 61 68 V90 Z', paint: 'field' },
      { d: 'M43 62 H46 V90 H43 Z M48.5 57.5 H51.5 V90 H48.5 Z M54 62 H57 V90 H54 Z M39 73 H61 V76 H39 Z M39 82 H61 V85 H39 Z', paint: 'charge' },
      { d: 'M47.5 42 H52.5 V54 H47.5 Z', paint: 'field' },
    ],
  },
  {
    id: 'intervue', name: 'House Intervue', words: 'Every answer is weighed', kind: 'tourney',
    sigil: [
      { d: 'M10 76 Q30 67 50 76 Q70 67 90 76 V90 Q70 81 50 90 Q30 81 10 90 Z', paint: 'charge' },
      { d: 'M67 46 A17 22 0 1 1 33 46 A17 22 0 1 1 67 46 Z', paint: 'charge' },
      { d: 'M33 32 L34 14 L45 26 Z M67 32 L66 14 L55 26 Z', paint: 'charge' },
      { d: circle(42.5, 40, 6.5), paint: 'field' },
      { d: circle(57.5, 40, 6.5), paint: 'field' },
      { d: circle(42.5, 40, 2.8), paint: 'charge' },
      { d: circle(57.5, 40, 2.8), paint: 'charge' },
      { d: 'M46.5 49 H53.5 L50 56 Z', paint: 'field' },
    ],
  },
  {
    id: 'erp', name: 'House Hari Krupa', words: 'The ledger never lies', kind: 'forgetown',
    sigil: [
      { d: gear(50, 36, 24, 10, 6), paint: 'charge' },
      { d: circle(50, 36, 9), paint: 'field' },
      { d: 'M14 56 H70 Q82 56 88 48 Q88 64 76 66 H64 Q58 68 58 74 V78 H68 V90 H32 V78 H42 V74 Q42 68 36 66 H24 Q14 64 14 56 Z', paint: 'field', stroke: 7 },
      { d: 'M14 56 H70 Q82 56 88 48 Q88 64 76 66 H64 Q58 68 58 74 V78 H68 V90 H32 V78 H42 V74 Q42 68 36 66 H24 Q14 64 14 56 Z', paint: 'charge' },
    ],
  },
];

export const houseById = (id: string) => HOUSES.find((h) => h.id === id)!;

/** reads a House colour from the CSS tokens */
export function houseColor(id: string, paint: 'field' | 'charge') {
  return getComputedStyle(document.documentElement).getPropertyValue(`--house-${id}-${paint}`).trim() || '#888';
}

/** turns any CSS colour (oklch included) into 0 to 1 sRGB, by painting one pixel */
const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
export function cssToRGB(css: string): [number, number, number] {
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  return [d[0] / 255, d[1] / 255, d[2] / 255];
}

/** paints a sigil into a canvas box */
export function paintSigil(ctx: CanvasRenderingContext2D, house: House, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  for (const l of house.sigil) {
    const col = houseColor(house.id, l.paint);
    const p = new Path2D(l.d);
    if (l.stroke) { ctx.strokeStyle = col; ctx.lineWidth = l.stroke; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(p); }
    else { ctx.fillStyle = col; ctx.fill(p); }
  }
  ctx.restore();
}

/** the sigil as inline SVG markup, for HTML labels and panels */
export function sigilSVG(house: House, cls = 'sigil') {
  const v = (p: string) => `var(--house-${house.id}-${p})`;
  const body = house.sigil
    .map((l) => (l.stroke
      ? `<path d="${l.d}" fill="none" stroke="${v(l.paint)}" stroke-width="${l.stroke}" stroke-linecap="round" stroke-linejoin="round"/>`
      : `<path d="${l.d}" fill="${v(l.paint)}"/>`))
    .join('');
  return `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><rect width="100" height="100" rx="8" fill="${v('field')}"/>${body}</svg>`;
}
