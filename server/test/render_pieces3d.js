/* 3D 棋子预览: 与 chess.js 的 SHAPES + pieceCanvas 渲染逻辑一致(离线版) */
const fs = require('fs');
const path = require('path');

const SHAPES = {
  P: [[], [], [],
    [[7,8]], [[6,9]], [[6,9]], [[7,8]], [[6,9]], [[6,9]], [[5,10]],
    [[5,10]], [[4,11]], [[4,11]], [[2,13]], [[2,13]], [[2,13]]],
  R: [[],
    [[2,3],[5,6],[9,10],[12,13]], [[2,3],[5,6],[9,10],[12,13]],
    [[3,12]], [[3,12]], [[4,11]], [[4,11]], [[4,11]], [[4,11]],
    [[3,12]], [[3,12]], [[4,11]], [[2,13]], [[2,13]], [[2,13]]],
  N: [[],
    [[5,7]], [[4,8]], [[3,9]], [[2,10]], [[2,11]],
    [[1,2],[4,11]], [[1,2],[5,12]], [[2,3],[5,12]], [[3,13]],
    [[3,12]], [[3,12]], [[2,13]], [[2,13]], [[2,13]]],
  B: [[],
    [[7,8]], [[6,9]], [[6,9]], [[5,10]], [[5,6],[9,10]], [[4,11]], [[4,11]],
    [[5,10]], [[5,10]], [[4,11]], [[4,11]], [[3,12]], [[2,13]], [[2,13]],
    [[2,13]]],
  Q: [[[3,4],[7,8],[11,12]], [[3,4],[7,8],[11,12]], [[3,12]],
    [[4,11]], [[5,10]], [[5,10]], [[4,11]], [[4,11]], [[5,10]], [[5,10]],
    [[4,11]], [[3,12]], [[2,13]], [[2,13]], [[2,13]]],
  K: [[[7,8]], [[5,10]], [[7,8]], [[7,8]], [[6,9]], [[5,10]], [[4,11]],
    [[4,11]], [[5,10]], [[5,10]], [[4,11]], [[3,12]], [[2,13]], [[2,13]],
    [[2,13]]],
};
const N = 16, S = N + 1;
const WHITE = ['#fffdf4', '#f8efdc', '#ecdcbd', '#c9ab80', '#9a7a52'];
const BLACK = ['#7d89a8', '#57617e', '#3d465e', '#262d3f', '#131822'];

function build(type, white){
  const TONE = white ? WHITE : BLACK;
  const EDGE = white ? '#3a2a19' : '#05070c';
  const spans = SHAPES[type] || SHAPES.P;
  const g = [];
  for (let y = 0; y < N; y++){ const r = new Array(N).fill(false); for (const s of (spans[y] || [])) if (s) for (let x = s[0]; x <= s[1]; x++) r[x] = true; g.push(r); }
  const on = (x, y) => x >= 0 && y >= 0 && x < N && y < N && g[y][x];
  const fill = [], wall = [];
  for (let y = 0; y < S; y++){ fill.push(new Array(S).fill(false)); wall.push(new Array(S).fill(false)); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (on(x, y)) fill[y][x] = true;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++){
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
        let k = t < 0.17 ? 0 : t < 0.40 ? 1 : t < 0.64 ? 2 : t < 0.87 ? 3 : 4;
        if (y >= N - 2) k = Math.min(4, k + 1);
        if (y <= 1) k = Math.max(0, k - 1);
        out[y][xx] = TONE[k]; put[y][xx] = true;
      }
    }
  }
  return { out, put };
}

const Z = 9, GAP = 8, CELL = S * Z;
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
    const { out, put } = build(k, white);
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