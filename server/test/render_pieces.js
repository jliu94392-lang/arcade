/* 棋子点阵预览: 用「每行若干横向区间」描述剪影, 16x16 */
const fs = require('fs');
const path = require('path');

const SHAPES = {
  P: [[null], [null], [null],
    [[7,8]], [[6,9]], [[6,9]], [[7,8]], [[6,9]], [[5,10]], [[5,10]],
    [[4,11]], [[3,12]], [[2,13]], [[1,14]]],
  R: [[null],
    [[2,3],[5,6],[8,9],[11,12]], [[2,3],[5,6],[8,9],[11,12]],
    [[2,13]], [[2,13]], [[3,12]], [[3,12]], [[3,12]], [[3,12]], [[3,12]],
    [[2,13]], [[2,13]], [[1,14]], [[1,14]]],
  N: [[null],
    [[4,5]], [[3,7]], [[2,8]], [[1,9]], [[0,10]], [[0,11]],
    [[0,2],[4,12]], [[0,2],[5,12]], [[3,13]], [[4,13]], [[3,13]],
    [[1,14]], [[1,14]], [[1,14]],
  ],
  B: [[null],
    [[7,8]], [[6,9]], [[6,9]], [[5,10]], [[5,6],[9,10]], [[4,11]], [[4,11]],
    [[5,10]], [[4,11]], [[3,12]], [[3,12]], [[2,13]], [[1,14]],
    [[1,14]],
  ],
  Q: [[[2,3],[5,6],[9,10],[12,13]], [[2,3],[5,6],[9,10],[12,13]], [[2,13]],
    [[3,12]], [[4,11]], [[5,10]], [[5,10]], [[4,11]], [[4,11]], [[3,12]],
    [[2,13]], [[2,13]], [[1,14]], [[1,14]],
  ],
  K: [[[7,8]], [[5,10]], [[7,8]], [[6,9]], [[5,10]], [[4,11]], [[4,11]],
    [[4,11]], [[5,10]], [[4,11]], [[3,12]], [[3,12]], [[1,14]], [[1,14]],
  ],
};

const N = 16, Z = 8, GAP = 10;
const W = 6 * (N * Z + GAP) + GAP, H = 2 * (N * Z + GAP + 8) + GAP;
const img = Buffer.alloc(W * H * 3);
function fill(x, y, w, h, hex){
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++){
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    const i = ((H - 1 - yy) * W + xx) * 3; img[i] = b; img[i + 1] = g; img[i + 2] = r;
  }
}
fill(0, 0, W, H, '#e8d3ad');

function maskOf(spans){
  const m = [];
  for (let y = 0; y < N; y++){
    const row = new Array(N).fill(false);
    const sp = spans[y] || [];
    for (const s of sp) if (s) for (let x = s[0]; x <= s[1]; x++) row[x] = true;
    m.push(row);
  }
  return m;
}
function draw(spans, ox, oy, dark){
  const m = maskOf(spans);
  const body = dark ? '#39415a' : '#f6eed8';
  const shade = dark ? '#161a26' : '#b9a382';
  const edge = dark ? '#05070c' : '#2a1d10';
  const on = (x, y) => x >= 0 && y >= 0 && x < N && y < N && m[y][x];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++){
    if (on(x, y)) continue;
    if (on(x-1,y) || on(x+1,y) || on(x,y-1) || on(x,y+1)) fill(ox + x*Z, oy + y*Z, Z, Z, edge);
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++)
    if (on(x, y)) fill(ox + x*Z, oy + y*Z, Z, Z, body);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++){
    if (!on(x, y)) continue;
    if (!on(x, y+1) || !on(x+1, y)) fill(ox + x*Z, oy + y*Z, Z, Z, shade);
  }
}
const keys = ['P', 'N', 'B', 'R', 'Q', 'K'];
keys.forEach((k, i) => {
  draw(SHAPES[k], GAP + i * (N * Z + GAP), GAP, false);
  draw(SHAPES[k], GAP + i * (N * Z + GAP), GAP + N * Z + GAP + 6, true);
});
const rowPad = (4 - (W * 3) % 4) % 4, dataSize = (W * 3 + rowPad) * H;
const head = Buffer.alloc(54);
head.write('BM', 0); head.writeUInt32LE(54 + dataSize, 2); head.writeUInt32LE(54, 10);
head.writeUInt32LE(40, 14); head.writeInt32LE(W, 18); head.writeInt32LE(H, 22);
head.writeUInt16LE(1, 26); head.writeUInt16LE(24, 28); head.writeUInt32LE(dataSize, 34);
const pad = Buffer.alloc(rowPad), out = [head];
for (let y = 0; y < H; y++){ out.push(img.subarray(y * W * 3, (y + 1) * W * 3)); if (rowPad) out.push(pad); }
fs.writeFileSync(path.join(__dirname, '_pieces.bmp'), Buffer.concat(out));
console.log('ok');