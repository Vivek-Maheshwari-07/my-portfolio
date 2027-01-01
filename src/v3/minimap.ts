/**
 * The field map: a small parchment map in the corner while you ride. The island in ink, the route in red,
 * every stop numbered, and a wax marker with an arrow for where the camera is and which way it faces.
 * Colours come from the page's own tokens, so it is the same ink and paper as the folios.
 */
type Land = { heightAt(x: number, z: number): number };

export function makeMinimap(canvas: HTMLCanvasElement, land: Land, path: [number, number][], stops: { x: number; z: number; label: string }[]) {
  const S = canvas.width;
  const ctx = canvas.getContext('2d')!;
  const css = getComputedStyle(document.documentElement);
  const tok = (n: string, fb: string) => css.getPropertyValue(n).trim() || fb;
  const paper = tok('--paper', '#f5efe3'), paper2 = tok('--paper-deep', '#e4d9c3'), ink = tok('--ink', '#241a12'), red = tok('--red', '#c0261c');
  // fit the map to the land: find where the ground is above the sea, then square it with a margin
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let z = -260; z <= 260; z += 4) for (let x = -260; x <= 260; x += 4) if (land.heightAt(x, z) > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, span = Math.max(x1 - x0, z1 - z0) / 2 + 10;
  const toPx = (x: number, z: number) => [((x - cx + span) / (2 * span)) * S, ((z - cz + span) / (2 * span)) * S] as const;

  // the still layer: paper, the land, its coast, the route and the stops, drawn once
  const still = document.createElement('canvas');
  still.width = still.height = S;
  const g = still.getContext('2d')!;
  g.fillStyle = paper; g.fillRect(0, 0, S, S);
  const R = 110, cell = S / R;
  const h: number[] = [];
  for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
    const x = cx - span + ((i + 0.5) / R) * 2 * span, z = cz - span + ((j + 0.5) / R) * 2 * span;
    h.push(land.heightAt(x, z));
  }
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= R || j >= R ? -1 : h[j * R + i]);
  for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
    const v = at(i, j);
    if (v <= 0) continue;
    g.globalAlpha = 0.35 + Math.min(0.5, v / 14);
    g.fillStyle = paper2; g.fillRect(i * cell, j * cell, cell + 0.6, cell + 0.6);
    const coast = at(i + 1, j) <= 0 || at(i - 1, j) <= 0 || at(i, j + 1) <= 0 || at(i, j - 1) <= 0;
    g.globalAlpha = coast ? 0.9 : v > 9 ? 0.28 : 0;
    if (g.globalAlpha) { g.fillStyle = ink; g.fillRect(i * cell, j * cell, cell + 0.4, cell + 0.4); }
  }
  g.globalAlpha = 1;
  g.strokeStyle = red; g.lineWidth = S / 130; g.setLineDash([S / 60, S / 90]); g.lineCap = 'round';
  g.beginPath();
  path.forEach(([x, z], k) => { const [px, py] = toPx(x, z); if (k) g.lineTo(px, py); else g.moveTo(px, py); });
  g.stroke();
  g.setLineDash([]);
  g.strokeStyle = ink; g.lineWidth = S / 90; g.strokeRect(S * 0.02, S * 0.02, S * 0.96, S * 0.96);

  const stopPx = stops.map((s) => toPx(s.x, s.z));
  function drawStops(here: number) {
    stops.forEach((s, k) => {
      const [px, py] = stopPx[k];
      const on = k + 1 === here, past = k + 1 < here;
      ctx.beginPath(); ctx.arc(px, py, S / (on ? 24 : 32), 0, Math.PI * 2);
      ctx.fillStyle = on || past ? red : paper; ctx.fill();
      ctx.lineWidth = S / 160; ctx.strokeStyle = ink; ctx.stroke();
      ctx.fillStyle = on || past ? paper : ink;
      ctx.font = `700 ${Math.round(S / (s.label.length > 2 ? 30 : 24))}px "Source Serif 4 Variable", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(s.label, px, py + 0.5);
    });
  }

  let last = '';
  function update(camX: number, camZ: number, dirX: number, dirZ: number, here: number) {
    const key = `${camX.toFixed(1)}|${camZ.toFixed(1)}|${dirX.toFixed(2)}|${dirZ.toFixed(2)}|${here}`;
    if (key === last) return;
    last = key;
    ctx.drawImage(still, 0, 0);
    drawStops(here);
    const [px, py] = toPx(MathClamp(camX, cx - span, cx + span), MathClamp(camZ, cz - span, cz + span));
    const a = Math.atan2(dirZ, dirX);
    ctx.save(); ctx.translate(px, py); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(S / 11, 0); ctx.lineTo(-S / 40, -S / 26); ctx.lineTo(-S / 40, S / 26); ctx.closePath();
    ctx.fillStyle = ink; ctx.globalAlpha = 0.85; ctx.fill(); ctx.globalAlpha = 1;
    ctx.restore();
    ctx.beginPath(); ctx.arc(px, py, S / 34, 0, Math.PI * 2); ctx.fillStyle = red; ctx.fill();
    ctx.lineWidth = S / 120; ctx.strokeStyle = paper; ctx.stroke();
  }

  // a click on a stop rides there
  function pick(clientX: number, clientY: number) {
    const r = canvas.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * S, y = ((clientY - r.top) / r.height) * S;
    let best = -1, bd = (S / 12) ** 2;
    stopPx.forEach(([px, py], k) => { const d = (px - x) ** 2 + (py - y) ** 2; if (d < bd) { bd = d; best = k; } });
    return best;
  }
  return { update, pick };
}

const MathClamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
