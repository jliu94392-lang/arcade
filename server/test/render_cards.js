/* 用与 poker.js 完全相同的采样/镂空逻辑离线渲染牌面 BMP (无浏览器依赖) */
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'arcade.js'), 'utf8');
const s = SRC.indexOf('const FONT5X7');
const e = SRC.indexOf('};', s) + 2;
const objText = SRC.slice(s, e).slice(SRC.slice(s, e).indexOf('=') + 1).trim().replace(/;$/, '');
const FONT5X7 = eval('(' + objText + ')');

const STYLE = {
  S: { ink: '#e6eef8', inner: '#1d1d2e', edge: '#3a3a58' },
  H: { ink: '#ff4d6a', inner: '#8c1030', edge: '#ff2d55' },
  D: { ink: '#ffb03a', inner: '#5e3300', edge: '#ff9f1c' },
  C: { ink: '#45d6a8', inner: '#0c3a30', edge: '#1ea882' },
};
const RANK_DY = { H: 1, S: 1, D: 0, C: 1 };

function triHit(u, v, ax, ay, bx, by, cx, cy){
  const d1 = (u - bx) * (ay - by) - (ax - bx) * (v - by);
  const d2 = (u - cx) * (by - cy) - (bx - cx) * (v - cy);
  const d3 = (u - ax) * (cy - ay) - (cx - ax) * (v - ay);
  const neg = (d1 < 0) || (d2 < 0) || (d3 < 0), pos = (d1 > 0) || (d2 > 0) || (d3 > 0);
  return !(neg && pos);
}
function hitHeart(u, v, w){
  const r = 0.54 * w, dx = 0.42 * w;
  const a = (u + dx) ** 2 + (v + 0.32) ** 2 <= r * r;
  const b = (u - dx) ** 2 + (v + 0.32) ** 2 <= r * r;
  return a || b || triHit(u, v, -0.96 * w, -0.16, 0.96 * w, -0.16, 0, 1.0);
}
function suitHit(su, u, v){
  if (su === 'D') return Math.abs(u) / 0.84 + Math.abs(v) <= 1;
  if (su === 'H') return hitHeart(u, v, 1);
  if (su === 'S'){
    if (triHit(u, v, 0, -1.02, -0.94, 0.18, 0.94, 0.18)) return true;
    if ((u + 0.44) ** 2 + (v - 0.02) ** 2 <= 0.50 * 0.50) return true;
    if ((u - 0.44) ** 2 + (v - 0.02) ** 2 <= 0.50 * 0.50) return true;
    const t = Math.min(1, Math.max(0, (v - 0.12) / 0.88));
    const w = 0.22 - 0.08 * t, f = v > 0.84 ? 0.09 : 0;
    return v > 0.12 && v <= 1.0 && Math.abs(u) <= w + f;
  }
  const r = 0.42;
  if (u * u + (v + 0.50) ** 2 <= r * r) return true;
  if ((u + 0.48) ** 2 + (v - 0.06) ** 2 <= r * r) return true;
  if ((u - 0.48) ** 2 + (v - 0.06) ** 2 <= r * r) return true;
  const w = 0.16 - 0.03 * Math.max(0, v - 0.30), f = v > 0.88 ? 0.10 : 0;
  return v > 0.30 && v <= 1.0 && Math.abs(u) <= w + f;
}
function suitMask(su, N){
  const m = [];
  for (let gy = 0; gy < N; gy++){
    const row = [];
    for (let gx = 0; gx < N; gx++)
      row.push(suitHit(su, (gx + 0.5) / N * 2 - 1, (gy + 0.5) / N * 2 - 1));
    m.push(row);
  }
  return m;
}
function rankBits(rank){
  const parts = []; let total = 0;
  for (const ch of rank){
    const gl = FONT5X7[ch] || [], cols = [];
    for (let c = 0; c < 5; c++){
      let any = false;
      for (let r = 0; r < 7; r++) if (gl[r] & (16 >> c)) any = true;
      if (any) cols.push(c);
    }
    if (!cols.length) cols.push(2);
    parts.push({ gl, cols }); total += cols.length + 2;
  }
  total -= 2;
  const w = Math.max(1, total), bits = [];
  for (let y = 0; y < 7; y++) bits.push(new Array(w).fill(false));
  let ox = 0;
  parts.forEach(p => {
    p.cols.forEach((c, ci) => {
      for (let r = 0; r < 7; r++) if (p.gl[r] & (16 >> c)) bits[r][ox + ci] = true;
    });
    ox += p.cols.length + 2;
  });
  return { bits, w, h: 7 };
}

/* ---- 画布 ---- */
const W = 760, H = 470, Z = 4;
const img = Buffer.alloc(W * H * 3);
function fill(x, y, w, h, hex){
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++){
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    const i = ((H - 1 - yy) * W + xx) * 3;
    img[i] = b; img[i + 1] = g; img[i + 2] = r;
  }
}
function shade(hex, f){
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * f), g = Math.round(((n >> 8) & 255) * f), b = Math.round((n & 255) * f);
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}
fill(0, 0, W, H, '#0a1220');

function drawCard(ox, oy, su, rank, big, z){
  const w = big ? 30 : 24, h = big ? 42 : 34, N = big ? 23 : 19, sty = STYLE[su];
  fill(ox, oy, w * z, h * z, '#0f1c2e');
  fill(ox, oy, w * z, z, sty.edge); fill(ox, oy + (h - 1) * z, w * z, z, sty.edge);
  fill(ox, oy, z, h * z, sty.edge); fill(ox + (w - 1) * z, oy, z, h * z, sty.edge);
  fill(ox + 2 * z, oy + 2 * z, (w - 4) * z, (h - 4) * z, sty.inner);
  const m = suitMask(su, N);
  const bx = ox + Math.round(w / 2 - N / 2) * z, by = oy + Math.round(h / 2 - N / 2) * z;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++){
    if (m[y][x]) continue;
    const near = (x > 0 && m[y][x - 1]) || (x < N - 1 && m[y][x + 1]) ||
                 (y > 0 && m[y - 1][x]) || (y < N - 1 && m[y + 1][x]);
    if (near) fill(bx + x * z, by + y * z, z, z, shade(sty.ink, 0.45));
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++)
    if (m[y][x]) fill(bx + x * z, by + y * z, z, z, sty.ink);
  const rb = rankBits(rank);
  const dx = Math.round((N - rb.w) / 2), dy = Math.round((N - rb.h) / 2 + (RANK_DY[su] || 0));
  for (let y = 0; y < rb.h; y++) for (let x = 0; x < rb.w; x++)
    if (rb.bits[y][x]) fill(bx + (dx + x) * z, by + (dy + y) * z, z, z, sty.inner);
}

const SET = [['H', 'A'], ['D', 'K'], ['S', '9'], ['C', '7'], ['S', '10'], ['H', '10']];
SET.forEach((c, i) => drawCard(26 + i * 124, 34, c[0], c[1], true, Z));
SET.forEach((c, i) => drawCard(26 + i * 124, 250, c[0], c[1], false, Z));

/* ---- 24bit BMP ---- */
const rowPad = (4 - (W * 3) % 4) % 4;
const dataSize = (W * 3 + rowPad) * H;
const head = Buffer.alloc(54);
head.write('BM', 0); head.writeUInt32LE(54 + dataSize, 2); head.writeUInt32LE(54, 10);
head.writeUInt32LE(40, 14); head.writeInt32LE(W, 18); head.writeInt32LE(H, 22);
head.writeUInt16LE(1, 26); head.writeUInt16LE(24, 28); head.writeUInt32LE(dataSize, 34);
const pad = Buffer.alloc(rowPad);
const out = [head];
for (let y = 0; y < H; y++){
  out.push(img.subarray(y * W * 3, (y + 1) * W * 3));
  if (rowPad) out.push(pad);
}
fs.writeFileSync(path.join(__dirname, '_final_cards.bmp'), Buffer.concat(out));
console.log('bmp ok');
