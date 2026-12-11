// 把矢量花色采样成像素点阵 (N x N), 输出横向游程, 供 poker.js 直接绘制
// 用法: node raster_suits.js [N]

const N = parseInt(process.argv[2] || '21', 10);

const B = (p0, c1, c2, p1, t) => {
  const u = 1 - t;
  return u*u*u*p0 + 3*u*u*t*c1 + 3*u*t*t*c2 + t*t*t*p1;
};
function circleAt(cx, cy, rad){
  const a = [];
  for (let i = 0; i < 120; i++){
    const t = i / 120 * Math.PI * 2;
    a.push([cx + Math.cos(t) * rad, cy + Math.sin(t) * rad]);
  }
  return a;
}

// 返回图形列表 (每个是闭合多边形点集), 坐标范围 -1..1
function shape(s){
  const STEPS = 140;
  if (s === 'D') return [[[0,-1],[0.78,0],[0,1],[-0.78,0]]];
  if (s === 'H'){
    // 从底部尖点出发, 先走左半边到心顶凹陷, 再走右半边回来
    const left = [], right = [];
    for (let i = 0; i <= STEPS; i++){
      const t = i / STEPS;
      left.push([B(0, -1.20, -0.66, 0, t), B(0.92, 0.10, -1.00, -0.30, t)]);
      right.push([B(0, 1.20, 0.66, 0, t), B(0.92, 0.10, -1.00, -0.30, t)]);
    }
    return [left.concat(right)];
  }
  if (s === 'S'){
    // 尖顶 -> 两侧宽肩 -> 底部中央浅凹 -> 尖柄
    const P = [[0, -1]];
    const add = (x0,y0,c1x,c1y,c2x,c2y,x1,y1) => {
      for (let i = 1; i <= STEPS; i++){
        const t = i / STEPS;
        P.push([B(x0,c1x,c2x,x1,t), B(y0,c1y,c2y,y1,t)]);
      }
    };
    add(0,-1, 0.62,-0.92, 0.96,-0.36, 0.92, 0.10);
    add(0.92,0.10, 0.90,0.58, 0.42,0.62, 0.16, 0.42);
    add(0.16,0.42, 0.08,0.34, -0.08,0.34, -0.16, 0.42);
    add(-0.16,0.42, -0.42,0.62, -0.90,0.58, -0.92, 0.10);
    add(-0.92,0.10, -0.96,-0.36, -0.62,-0.92, 0,-1);
    return [P, [[-0.11,0.34],[0.11,0.34],[0.26,1.0],[-0.26,1.0]]];
  }
  const rr = 0.37;
  return [
    circleAt(0, -0.52, rr),
    circleAt(-0.46, 0.10, rr),
    circleAt(0.46, 0.10, rr),
    [[-0.13,0.10],[0.13,0.10],[0.27,1.0],[-0.27,1.0]],
  ];
}

function inside(px, py, shapePts){
  let hit = false;
  for (let i = 0, j = shapePts.length - 1; i < shapePts.length; j = i++){
    const xi = shapePts[i][0], yi = shapePts[i][1], xj = shapePts[j][0], yj = shapePts[j][1];
    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) hit = !hit;
  }
  return hit;
}

function mask(s){
  const shps = shape(s);
  const g = [];
  const SS = 4;
  for (let r = 0; r < N; r++){
    const row = [];
    for (let c = 0; c < N; c++){
      let cov = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++){
        const px = ((c + (sx + 0.5) / SS) / N - 0.5) * 2;
        const py = ((r + (sy + 0.5) / SS) / N - 0.5) * 2;
        if (shps.some(p => inside(px, py, p))) cov++;
      }
      row.push(cov >= SS * SS / 2 ? 1 : 0);
    }
    g.push(row);
  }
  return g;
}

function runs(g){
  const out = [];
  for (let r = 0; r < g.length; r++){
    const seg = []; let st = -1;
    for (let c = 0; c <= g[r].length; c++){
      const on = c < g[r].length && g[r][c];
      if (on && st < 0) st = c;
      if (!on && st >= 0){ seg.push([st, c - 1]); st = -1; }
    }
    out.push(seg);
  }
  return out;
}

const res = {};
for (const s of ['S','H','D','C']){
  const g = mask(s);
  console.log('--- ' + s + ' ---');
  g.forEach(r => console.log(r.map(v => v ? '#' : '.').join('')));
  res[s] = runs(g);
}
console.log('\n' + JSON.stringify({ N, runs: res }));