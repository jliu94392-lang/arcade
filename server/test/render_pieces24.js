/* 24x24 原始剪影(用圆/矩形/梯形拼) + 5 阶明暗, 离线预览 */
const fs = require('fs');
const path = require('path');

const G = 24;
function blank(){ const m = []; for (let y = 0; y < G; y++) m.push(new Array(G).fill(false)); return m; }
function disc(m, cx, cy, r){
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++){
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
    if (dx * dx + dy * dy <= r * r) m[y][x] = true;
  }
}
function box(m, x0, y0, x1, y1){
  for (let y = Math.round(y0); y < Math.round(y1); y++)
    for (let x = Math.round(x0); x < Math.round(x1); x++)
      if (y >= 0 && y < G && x >= 0 && x < G) m[y][x] = true;
}
function trap(m, y0, y1, w0, w1){
  for (let y = Math.round(y0); y < Math.round(y1); y++){
    const t = (y - y0) / Math.max(1, (y1 - y0 - 1));
    const w = w0 + (w1 - w0) * t;
    const x0 = 12 - w / 2, x1 = 12 + w / 2;
    for (let x = Math.round(x0); x < Math.round(x1); x++) if (x >= 0 && x < G) m[y][x] = true;
  }
}
function rect(m, y, x0, x1){ if (y >= 0 && y < G) for (let x = x0; x <= x1; x++) if (x >= 0 && x < G) m[y][x] = true; }

function shape(type){
  const m = blank();
  if (type === 'P'){
    disc(m, 12, 8, 4.2);
    trap(m, 12, 19, 5, 11);
    box(m, 4, 19, 20, 23);
  } else if (type === 'R'){
    // 4 个城齿, 之间留 2px 缺口
    for (const cx of [5, 9.5, 14, 18.5]) box(m, cx - 1.5, 1, cx + 1.5, 8);
    box(m, 3, 7, 21, 17);
    box(m, 6, 17, 18, 20);
    box(m, 3, 20, 21, 23);
  } else if (type === 'N'){
    const rows = [
      [10,12],[9,13],[8,14],[7,15],[6,16],[5,17],[4,18],[3,18],[2,19],[2,19],
      [2,4],[2,4],[2,5],[3,6],[4,20],[5,20],[5,20],[6,19],[4,20],[3,21],
      [2,22],[2,22],[2,22],[2,22]
    ];
    // 前 10 行是头, 后面补胸
    const spans = [
      [[10,12]], [[9,13]], [[8,14]], [[7,15]], [[6,16]], [[5,17]], [[4,18]], [[3,18]],
      [[2,19]], [[2,19]], [[2,4],[6,19]], [[2,4],[7,20]], [[2,5],[7,20]], [[3,6],[7,20]],
      [[4,20]], [[5,20]], [[5,20]], [[6,19]], [[4,20]], [[3,21]],
      [[2,22]], [[2,22]], [[2,22]], [[2,22]],
    ];
    for (let y = 0; y < G; y++) for (const s of (spans[y] || [])) for (let x = s[0]; x <= s[1]; x++) m[y][x] = true;
  } else if (type === 'B'){
    disc(m, 12, 3.6, 2.1);
    trap(m, 5, 13, 4, 9);
    disc(m, 12, 13, 4.5);
    box(m, 8, 15, 16, 18);
    box(m, 3, 20, 21, 23);
    box(m, 7, 18, 17, 20);
    // 主教帽上的竖缝
    for (let y = 6; y <= 8; y++) { m[y][11] = false; }
  } else if (type === 'Q'){
    for (const cx of [4.5, 8.5, 12, 15.5, 19.5]) box(m, cx - 1, 1, cx + 1, 6);
    box(m, 4, 5, 20, 9);
    trap(m, 8, 17, 11, 6);
    box(m, 7, 17, 17, 20);
    box(m, 3, 20, 21, 23);
  } else if (type === 'K'){
    box(m, 10.6, 0, 13.4, 7);
    box(m, 8, 2, 16, 4.6);
    trap(m, 7, 15, 12, 7);
    box(m, 7, 15, 17, 19);
    box(m, 3, 19, 21, 23);
  }
  return m;
}

const WHITE = ['#fffdf4', '#f8efdc', '#ecdcbd', '#c9ab80', '#9a7a52'];
const BLACK = ['#7d89a8', '#57617e', '#3d465e', '#262d3f', '#131822'];

function render(type, white){
  const TONE = white ? WHITE : BLACK;
  const EDGE = white ? '#3a2a19' : '#05070c';
  const g = shape(type);
  const S = G + 1;
  const fill = [], wall = [];
  for (let y = 0; y < S; y++){ fill.push(new Array(S).fill(false)); wall.push(new Array(S).fill(false)); }
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) if (g[y][x]) fill[y][x] = true;
  const on = (x, y) => x >= 0 && y >= 0 && x < G && y < G && g[y][x];
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++){
    if (!on(x, y)) continue;
    if (!on(x + 1, y)) { fill[y][x + 1] = true; wall[y][x + 1] = true; }
    if (!on(x, y + 1)) { fill[y + 1][x] = true; wall[y + 1][x] = true; }
    if (!on(x + 1, y) && !on(x, y + 1)) { fill[y + 1][x + 1] = true; wall[y + 1][x + 1] = true; }
  }
  const solid = (x, y) => x >= 0 && y >= 0 && x < S && y < S && fill[y][x];
  const bod = (x, y) => solid(x, y) && !wall[y][x];
  const out = [], put = [];
  for (let y = 0; y < S; y++){ out.push(new Array(S).fill(null)); put.push(new Array(S).fill(false)); }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++)
    if (!solid(x, y) && (solid(x-1,y) || solid(x+1,y) || solid(x,y-1) || solid(x,y+1))) { out[y][x] = EDGE; put[y][x] = true; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (wall[y][x]) { out[y][x] = TONE[4]; put[y][x] = true; }
  for (let y = 0; y < S; y++){
    let x = 0;
    while (x < S){
      if (!bod(x, y)){ x++; continue; }
      const x0 = x;
      while (x < S && bod(x, y)) x++;
      const x1 = x - 1, w = x1 - x0 + 1;
      for (let xx = x0; xx <= x1; xx++){
        const t = w === 1 ? 0.3 : (xx - x0) / (w - 1);
        let k = t < 0.16 ? 0 : t < 0.36 ? 1 : t < 0.60 ? 2 : t < 0.84 ? 3 : 4;
        if (y >= G - 3) k = Math.min(4, k + 1);
        if (y <= 1) k = Math.max(0, k - 1);
        out[y][xx] = TONE[k]; put[y][xx] = true;
      }
    }
  }
  return { out, put, S };
}

const Z = 7, GAP = 8, CELL = 25 * Z;
const W = 6 * (CELL + GAP) + GAP, H = 2 * (CELL + GAP + 6) + GAP;
const img = Buffer.alloc(W * H * 3);
function fillRect(x, y, w, h, hex){
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++){
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    const i = ((H - 1 - yy) * W + xx) * 3; img[i] = b; img[i+1] = gg; img[i+2] = r;
  }
}
fillRect(0, 0, W, H, '#e8d3ad');
const keys = ['P','N','B','R','Q','K'];
keys.forEach((k, i) => {
  const ox = GAP + i * (CELL + GAP);
  [[false, GAP], [true, GAP + CELL + GAP + 6]].forEach(([white, oy]) => {
    const { out, put, S } = render(k, white);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++)
      if (put[y][x]) fillRect(ox + x * Z, oy + y * Z, Z, Z, out[y][x]);
  });
});
const rowPad = (4 - (W * 3) % 4) % 4, dataSize = (W * 3 + rowPad) * H;
const head = Buffer.alloc(54);
head.write('BM', 0); head.writeUInt32LE(54 + dataSize, 2); head.writeUInt32LE(54, 10);
head.writeUInt32LE(40, 14); head.writeInt32LE(W, 18); head.writeInt32LE(H, 22);
head.writeUInt16LE(1, 26); head.writeUInt16LE(24, 28); head.writeUInt32LE(dataSize, 34);
const pad = Buffer.alloc(rowPad), parts = [head];
for (let y = 0; y < H; y++){ parts.push(img.subarray(y * W * 3, (y + 1) * W * 3)); if (rowPad) parts.push(pad); }
fs.writeFileSync(path.join(__dirname, '_pieces.bmp'), Buffer.concat(parts));
console.log('ok');