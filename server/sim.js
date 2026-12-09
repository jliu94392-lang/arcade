'use strict';
/* ============================================================
 * TANK 1V1 —— 服务器权威模拟 (纯逻辑, 无 DOM)
 * 30Hz tick, 客户端只渲染快照
 * ============================================================ */

const COLS = 13, ROWS = 13, CELL = 32;
const W = COLS * CELL, H = ROWS * CELL;

const E = 0, BRICK = 1, STEEL = 2, WATER = 3, BASE = 4, GRASS = 6;
const DIRV = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // 上 右 下 左

const TANK = 30;
const SPEED = 62;
const BOOST = 1.55;
const BSPEED = 250;
const FIRE_CD = 0.40;
const LIVES = 3;
const RESPAWN = 1.6;
const SHIELD = 3.0;
const FREEZE = 1.5;
const BOOST_T = 8.0;
const ITEM_EVERY = 13.0;
const MAX_BULLET = 2;

/* 13x13, 严格 180° 旋转对称 (grid[r][c] === grid[12-r][12-c]) */
const MAP = [
  '..BBBBXBBBB..',
  '.............',
  '.BB..S.S..BB.',
  '.BB...S...BB.',
  '.....W.W.....',
  '..S.......S..',
  '.............',
  '..S.......S..',
  '.....W.W.....',
  '.BB...S...BB.',
  '.BB..S.S..BB.',
  '.............',
  '..BBBBXBBBB..',
];

const SPAWN = { 1: { r: 11, c: 6 }, 2: { r: 1, c: 6 } };
const BASEC = { 1: { r: 12, c: 6 }, 2: { r: 0, c: 6 } };

const CH = ['.', 'B', 'S', 'W', 'X', 'R', 'G'];

function parseGrid() {
  const g = new Uint8Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const ch = MAP[r][c];
      let v = E;
      if (ch === 'B') v = BRICK;
      else if (ch === 'S') v = STEEL;
      else if (ch === 'W') v = WATER;
      else if (ch === 'G') v = GRASS;
      else if (ch === 'X') v = BASE;
      g[r * COLS + c] = v;
    }
  }
  return g;
}

function solidForTank(v) {
  return v === BRICK || v === STEEL || v === WATER || v === BASE;
}

function mkTank(id) {
  const s = SPAWN[id];
  return {
    id,
    x: s.c * CELL + 1,
    y: s.r * CELL + 1,
    dir: id === 1 ? 0 : 2, // 1 朝上, 2 朝下
    lives: LIVES,
    alive: true,
    respawnT: 0,
    shieldT: SHIELD,
    boostT: 0,
    freezeT: 0,
    fireT: 0,
    bullets: 0,
  };
}

function createState() {
  return {
    t: 0,
    tick: 0,
    over: false,
    winner: 0,
    grid: parseGrid(),
    tanks: { 1: mkTank(1), 2: mkTank(2) },
    bullets: [],
    items: [],
    itemT: 8,
    nextBid: 1,
    events: [],
  };
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

function rectBlocked(st, x, y, self) {
  const c0 = Math.floor(x / CELL), c1 = Math.floor((x + TANK - 1) / CELL);
  const r0 = Math.floor(y / CELL), r1 = Math.floor((y + TANK - 1) / CELL);
  if (x < 0 || y < 0 || x + TANK > W || y + TANK > H) return true;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (solidForTank(st.grid[r * COLS + c])) return true;
    }
  }
  // 另一台坦克
  const o = st.tanks[self === 1 ? 2 : 1];
  if (o && o.alive) {
    if (x < o.x + TANK && x + TANK > o.x && y < o.y + TANK && y + TANK > o.y) return true;
  }
  return false;
}

/* 转向时把垂直轴吸附到网格, 保证 30px 能过 32px 通道 */
function alignOnTurn(st, t, dir) {
  if (dir === 0 || dir === 2) {
    const nx = Math.round((t.x - 1) / CELL) * CELL + 1;
    if (!rectBlocked(st, nx, t.y, t.id)) t.x = nx;
  } else {
    const ny = Math.round((t.y - 1) / CELL) * CELL + 1;
    if (!rectBlocked(st, t.x, ny, t.id)) t.y = ny;
  }
}

function snapAgainst(st, t, dir) {
  if (dir === 1) {
    const c = Math.floor((t.x + TANK) / CELL);
    t.x = clamp(c * CELL - TANK, 0, W - TANK);
  } else if (dir === 3) {
    // 向左: 左边缘贴住本格左边界(不能推到下一格, 否则整格回弹)
    const c = Math.floor(t.x / CELL);
    t.x = clamp(c * CELL, 0, W - TANK);
  } else if (dir === 2) {
    const r = Math.floor((t.y + TANK) / CELL);
    t.y = clamp(r * CELL - TANK, 0, H - TANK);
  } else {
    // 向上: 上边缘贴住本格上边界
    const r = Math.floor(t.y / CELL);
    t.y = clamp(r * CELL, 0, H - TANK);
  }
}

function moveTank(st, t, dir, dt) {
  let rem = SPEED * (t.boostT > 0 ? BOOST : 1) * dt;
  const [dx, dy] = DIRV[dir];
  while (rem > 0.0001) {
    const s = Math.min(1, rem);
    rem -= s;
    const nx = t.x + dx * s, ny = t.y + dy * s;
    if (!rectBlocked(st, nx, ny, t.id)) { t.x = nx; t.y = ny; }
    else { snapAgainst(st, t, dir); break; }
  }
}

function fire(st, t) {
  if (t.bullets >= MAX_BULLET) return;
  const cx = t.x + TANK / 2, cy = t.y + TANK / 2;
  const [dx, dy] = DIRV[t.dir];
  // 枪口外推: 若前方 4~16px 内已经被墙/基地占住, 就地不发射(避免子弹一出生就爆掉贴脸的砖/自家基地)
  let mx = cx, my = cy;
  for (let d = 4; d <= 16; d += 2) {
    const nx = cx + dx * d, ny = cy + dy * d;
    const c = cellAt(nx, ny);
    if (!c) break;
    if (solidForTank(st.grid[c.r * COLS + c.c])) break;
    mx = nx; my = ny;
  }
  if (mx === cx && my === cy) return;
  t.bullets++;
  t.fireT = FIRE_CD;
  st.bullets.push({
    id: st.nextBid++,
    x: mx,
    y: my,
    dir: t.dir,
    owner: t.id,
    alive: true,
  });
  st.events.push({ k: 'fire', x: Math.round(t.x + TANK / 2), y: Math.round(t.y + TANK / 2), o: t.id });
}

function cellAt(x, y) {
  const c = Math.floor(x / CELL), r = Math.floor(y / CELL);
  if (r < 0 || c < 0 || r >= ROWS || c >= COLS) return null;
  return { r, c };
}

function bulletHit(st, b) {
  // 出界
  if (b.x < 0 || b.y < 0 || b.x > W || b.y > H) { b.alive = false; return; }

  const hit = cellAt(b.x, b.y);
  if (hit) {
    const i = hit.r * COLS + hit.c;
    const v = st.grid[i];
    if (v === BRICK) {
      st.grid[i] = E;
      b.alive = false;
      st.events.push({ k: 'brick', r: hit.r, c: hit.c });
      return;
    }
    if (v === STEEL) {
      b.alive = false;
      st.events.push({ k: 'spark', x: Math.round(b.x), y: Math.round(b.y) });
      return;
    }
    if (v === BASE) {
      b.alive = false;
      const baseOwner = (hit.r === BASEC[1].r && hit.c === BASEC[1].c) ? 1 : 2;
      // 自家子弹打自家基地: 只冒火星, 不炸(出生点紧贴基地, 一炮自杀会变成"莫名结束")
      if (b.owner === baseOwner) {
        st.events.push({ k: 'spark', x: Math.round(b.x), y: Math.round(b.y) });
        return;
      }
      if (!st.over) {
        st.over = true;
        st.winner = baseOwner === 1 ? 2 : 1;
        st.events.push({ k: 'base', r: hit.r, c: hit.c, w: st.winner });
        console.log('[sim] BASE hit by', b.owner, 'at', hit.r, hit.c, 'winner', st.winner);
      }
      return;
    }
  }

  // 打坦克
  const foe = st.tanks[b.owner === 1 ? 2 : 1];
  if (foe && foe.alive) {
    if (b.x > foe.x && b.x < foe.x + TANK && b.y > foe.y && b.y < foe.y + TANK) {
      b.alive = false;
      if (foe.shieldT > 0) {
        st.events.push({ k: 'spark', x: Math.round(b.x), y: Math.round(b.y) });
        return;
      }
      killTank(st, foe, b.owner);
    }
  }
}

function killTank(st, t, byWhom) {
  t.alive = false;
  t.lives--;
  t.bullets = 0;
  st.events.push({ k: 'boom', x: Math.round(t.x + TANK / 2), y: Math.round(t.y + TANK / 2), o: t.id });
  if (t.lives <= 0) {
    if (!st.over) { st.over = true; st.winner = byWhom; console.log('[sim] tank', t.id, 'lives 0, winner', byWhom); }
  } else {
    t.respawnT = RESPAWN;
  }
}

function respawn(st, t) {
  const s = SPAWN[t.id];
  t.x = s.c * CELL + 1;
  t.y = s.r * CELL + 1;
  t.dir = t.id === 1 ? 0 : 2;
  t.alive = true;
  t.shieldT = SHIELD;
  t.freezeT = 0;
  t.boostT = 0;
  t.bullets = 0;
}

function spawnItem(st) {
  const free = [];
  for (let r = 1; r < ROWS - 1; r++) {
    for (let c = 1; c < COLS - 1; c++) {
      if (st.grid[r * COLS + c] !== E) continue;
      if (SPAWN[1].r === r && SPAWN[1].c === c) continue;
      if (SPAWN[2].r === r && SPAWN[2].c === c) continue;
      free.push({ r, c });
    }
  }
  if (!free.length) return;
  const p = free[(Math.random() * free.length) | 0];
  const type = (Math.random() * 3) | 0; // 0 加速 1 护盾 2 冰封
  st.items.push({ x: p.c * CELL + 8, y: p.r * CELL + 8, type });
}

function pickup(st) {
  for (let i = st.items.length - 1; i >= 0; i--) {
    const it = st.items[i];
    for (const id of [1, 2]) {
      const t = st.tanks[id];
      if (!t.alive) continue;
      if (t.x < it.x + 16 && t.x + TANK > it.x && t.y < it.y + 16 && t.y + TANK > it.y) {
        st.items.splice(i, 1);
        st.events.push({ k: 'item', x: Math.round(it.x), y: Math.round(it.y), o: id, ty: it.type });
        if (it.type === 0) t.boostT = BOOST_T;
        else if (it.type === 1) t.shieldT = Math.max(t.shieldT, SHIELD);
        else {
          const foe = st.tanks[id === 1 ? 2 : 1];
          foe.freezeT = FREEZE;
        }
        break;
      }
    }
  }
}

function step(st, inputs, dt) {
  if (st.over) { st.t += dt; st.tick++; return; }
  st.t += dt;
  st.tick++;

  for (const id of [1, 2]) {
    const t = st.tanks[id];
    if (!t.alive) {
      if (t.lives > 0) {
        t.respawnT -= dt;
        if (t.respawnT <= 0) respawn(st, t);
      }
      continue;
    }
    if (t.shieldT > 0) t.shieldT = Math.max(0, t.shieldT - dt);
    if (t.boostT > 0) t.boostT = Math.max(0, t.boostT - dt);
    if (t.freezeT > 0) t.freezeT = Math.max(0, t.freezeT - dt);
    if (t.fireT > 0) t.fireT = Math.max(0, t.fireT - dt);

    const inp = inputs[id] || {};
    const frozen = t.freezeT > 0;
    if (!frozen && inp.d != null && inp.d >= 0 && inp.d <= 3) {
      if (t.dir !== inp.d) { t.dir = inp.d; alignOnTurn(st, t, inp.d); }
      moveTank(st, t, inp.d, dt);
    }
    if (!frozen && inp.f && t.fireT <= 0) {
      fire(st, t);
      t.fireT = FIRE_CD;
    }
  }

  // 子弹
  for (const b of st.bullets) {
    if (!b.alive) continue;
    let rem = BSPEED * dt;
    while (rem > 0 && b.alive) {
      const s = Math.min(4, rem);
      rem -= s;
      const [dx, dy] = DIRV[b.dir];
      b.x += dx * s;
      b.y += dy * s;
      bulletHit(st, b);
    }
  }
  const dead = st.bullets.filter(b => !b.alive);
  if (dead.length) {
    for (const b of dead) {
      const t = st.tanks[b.owner];
      if (t && t.bullets > 0) t.bullets--;
    }
    st.bullets = st.bullets.filter(b => b.alive);
  }

  // 道具
  st.itemT -= dt;
  if (st.itemT <= 0) {
    st.itemT = ITEM_EVERY;
    if (st.items.length < 2) spawnItem(st);
  }
  pickup(st);

  if (st.t > 60 * 10) { // 10 分钟兜底
    st.over = true;
    st.winner = 0;
  }
}

function gridString(st) {
  let s = '';
  for (let i = 0; i < st.grid.length; i++) s += CH[st.grid[i]] || '?';
  return s;
}

function snapshot(st) {
  const p = {};
  for (const id of [1, 2]) {
    const t = st.tanks[id];
    p[id] = [
      Math.round(t.x * 10) / 10,
      Math.round(t.y * 10) / 10,
      t.dir,
      t.lives,
      t.alive ? 1 : 0,
      Math.round(t.shieldT * 100) / 100,
      Math.round(t.boostT * 100) / 100,
      Math.round(t.freezeT * 100) / 100,
    ];
  }
  return {
    k: 's',
    tk: st.tick,
    g: gridString(st),
    p,
    b: st.bullets.map(b => [Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, b.dir, b.owner]),
    i: st.items.map(it => [it.x, it.y, it.type]),
    ev: st.events,
    over: st.over,
    w: st.winner,
  };
}

module.exports = {
  COLS, ROWS, CELL, W, H, TANK, LIVES, MAP, SPAWN,
  createState, step, snapshot, gridString, E, BRICK, STEEL, WATER, BASE, GRASS,
};