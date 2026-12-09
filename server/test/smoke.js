'use strict';
/* ============================================================
 * 冒烟测试 —— 不启服务，直接测 sim.js 的规则
 * 用法: npm test
 * ============================================================ */
const sim = require('../sim');

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name); }
}

/* --- 1. 地图连通性（125 个可走格必须全通） --- */
(function () {
  const { MAP, ROWS, COLS } = sim;
  const walk = (ch) => ch === '.' || ch === 'G' || ch === 'R';
  let total = 0, sr = -1, sc = -1;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (walk(MAP[r][c])) { total++; if (sr < 0) { sr = r; sc = c; } }
  }
  const seen = new Set([sr + ',' + sc]);
  const q = [[sr, sc]];
  while (q.length) {
    const [r, c] = q.pop();
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nc < 0 || nr >= ROWS || nc >= COLS) continue;
      const k = nr + ',' + nc;
      if (seen.has(k) || !walk(MAP[nr][nc])) continue;
      seen.add(k); q.push([nr, nc]);
    }
  }
  ok('地图可走格全连通 (' + seen.size + '/' + total + ')', seen.size === total && total > 0);
})();

/* --- 2. 出生点合法 --- */
(function () {
  const st = sim.createState();
  const a = st.tanks[1], b = st.tanks[2];
  ok('双方出生点存在且存活', !!a && !!b && a.alive && b.alive);
  ok('出生点不重合', Math.abs(a.x - b.x) > 1 || Math.abs(a.y - b.y) > 1);
})();

/* --- 3. 位置采信 --- */
(function () {
  const st = sim.createState();
  const t = st.tanks[1];
  t.shieldT = 0;
  ok('接受小步位移', sim.claimPosition(st, 1, t.x, t.y - 8, t.dir) === true);
  const after = st.tanks[1];
  ok('拒绝瞬移 (>96px)', sim.claimPosition(st, 1, after.x + 200, after.y, after.dir) === false);
  ok('拒绝越界坐标', sim.claimPosition(st, 1, -50, -50, after.dir) === false);
})();

/* --- 4. 命中判定：护盾目标不成立 --- */
(function () {
  const st = sim.createState();
  const foe = st.tanks[2];
  foe.shieldT = 3;
  ok('护盾状态下的命中上报被拒绝', sim.claimHit(st, 1, foe.x, foe.y, 0) === false);
  ok('非法坐标的上报被拒绝', sim.claimHit(st, 1, NaN, foe.y, 0) === false);
})();

/* --- 5. 快照结构 --- */
(function () {
  const st = sim.createState();
  const s = sim.snapshot(st);
  ok('快照含双方位置', !!(s.p && s.p[1] && s.p[2]));
  ok('快照含坐标数组 (x,y)', Array.isArray(s.p[1]) && s.p[1].length >= 2);
  ok('快照含子弹与道具数组', Array.isArray(s.b) && Array.isArray(s.i));
})();

console.log('\n' + (fail ? 'FAILED' : 'ALL PASS') + '  ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);