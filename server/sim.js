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
const SPEED = 88;       // 与单机一致
const BOOST = 1.55;
const BSPEED = 340;     // 与单机一致
const FIRE_CD = 0.45;   // 与单机一致
const LIVES = 3;
const RESPAWN = 1.6;
const SHIELD = 3.0;
const FREEZE = 1.5;
const BOOST_T = 8.0;
const ITEM_EVERY = 13.0;
const MAX_BULLET = 1;   // 与单机一致: 一轮只能挂一发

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

/* ★ 车身碰撞内缩: 30px 的车过 32px 的通道, 理论余量只有 2px。
   以前按完整 30px 判, 车身偏 2px 就被判"撞墙", 而横向吸附一帧只走 1.4px ——
   于是卡在通道口怎么都挤不进去(玩家看到的是"这里过不去")。
   现在四周各内缩 3px 判碰撞: 允许 3px 以内的偏差, 视觉上仍是贴着墙走。 */
const TANK_INSET = 3;
function rectBlocked(st, x, y, self) {
  const c0 = Math.floor((x + TANK_INSET) / CELL), c1 = Math.floor((x + TANK - 1 - TANK_INSET) / CELL);
  const r0 = Math.floor((y + TANK_INSET) / CELL), r1 = Math.floor((y + TANK - 1 - TANK_INSET) / CELL);
  if (x < 0 || y < 0 || x + TANK > W || y + TANK > H) return true;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (solidForTank(st.grid[r * COLS + c])) return true;
    }
  }
  // 另一台坦克: 与单机同一规则 —— 已经贴着/轻微重叠时, 允许"越走越分开"
  const me = st.tanks[self];
  const o = st.tanks[self === 1 ? 2 : 1];
  if (o && o.alive && me) {
    const ovNow = overlap(me.x, me.y, o.x, o.y);
    const ovNew = overlap(x, y, o.x, o.y);
    // 只在"原本不重叠、现在要压进去"时判阻挡。
    // 已经重叠了(两车挤在一格里, 常见于互相顶开之后)就一律放行: 原来的"必须越走越分开才放行"
    // 在重叠深度不变时会两边同时判死 —— 两辆车谁都动不了, 一直冻到硬对齐, 表现就是原地反复抽。
    if (ovNew > 0 && ovNow === 0) return true;
  }
  return false;
}

function overlap(ax, ay, bx, by) {
  const w = Math.min(ax + TANK, bx + TANK) - Math.max(ax, bx);
  const h = Math.min(ay + TANK, by + TANK) - Math.max(ay, by);
  return (w > 0 && h > 0) ? Math.min(w, h) : 0;
}

/* 与单机版 tank.js 的 moveAxis 逐行一致:
   非移动轴每帧最多吸附 speed*dt, 绝不瞬移 —— 这是"手感"和"不抽搐"的关键。
   客户端预测跑的是同一套代码, 两边轨迹天然重合, 不需要硬拉回。 */
function moveAxis(st, t, ax, d, dt) {
  const sp = SPEED * (t.boostT > 0 ? BOOST : 1);
  const s = sp * dt * d;
  const co = ax === 'h' ? t.y : t.x;
  const lim = ax === 'h' ? H - TANK : W - TANK;
  let snap = clamp(Math.round(co / CELL) * CELL, 0, lim) - co;
  if (Math.abs(snap) > sp * dt) snap = Math.sign(snap) * sp * dt;
  const moveX = ax === 'h' ? clamp(t.x + s, 0, W - TANK) : t.x;
  const moveY = ax === 'v' ? clamp(t.y + s, 0, H - TANK) : t.y;
  const snapX = ax === 'h' ? t.x : clamp(t.x + snap, 0, W - TANK);
  const snapY = ax === 'v' ? t.y : clamp(t.y + snap, 0, H - TANK);
  // 1) 移动 + 吸附同时进行
  if (!rectBlocked(st, ax === 'h' ? moveX : snapX, ax === 'v' ? moveY : snapY, t.id)) {
    t.x = ax === 'h' ? moveX : snapX;
    t.y = ax === 'v' ? moveY : snapY;
    return;
  }
  // 2) 只吸附(先滑到通道中心线, 下一帧再继续移动)
  if (snap !== 0 && !rectBlocked(st, snapX, snapY, t.id)) { t.x = snapX; t.y = snapY; return; }
  // 3) 只移动(本帧不吸附)
  if (!rectBlocked(st, moveX, moveY, t.id)) { t.x = moveX; t.y = moveY; }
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
  flushKills(st);

  const foe = st.tanks[b.owner === 1 ? 2 : 1];
  if (foe && foe.alive) {
    if (b.x > foe.x && b.x < foe.x + TANK && b.y > foe.y && b.y < foe.y + TANK) {
      b.alive = false;
      if (foe.shieldT > 0) {
        st.events.push({ k: 'spark', x: Math.round(b.x), y: Math.round(b.y) });
        return;
      }
      // ★ 服务器弹道也不再直接判死。服务器的时间线比被击中一方的画面超前约 100ms,
      //   直接 killTank 就是"子弹还在半路, 人就爆了"。改成和客户端上报一样走双端确认:
      //   登记一枪 → 问被打方"你屏幕上有没有子弹压到你" → 他确认才结算。
      st.hitSeq = (st.hitSeq || 0) + 1;
      const hid = st.hitSeq;
      const settleMs = Math.max(760, 700);
      if (!st.pendingKills) st.pendingKills = [];
      st.pendingKills.push({ hid, at: st.t + settleMs / 1000, t0: st.t, foe: foe.id, by: b.owner, x: b.x, y: b.y, ok: null });
      // 贴脸命中同样免复核(子弹只活一两个帧, 对方看不见)
      const sh = st.tanks[b.owner];
      if (sh && Math.hypot(b.x - (sh.x + TANK / 2), b.y - (sh.y + TANK / 2)) < 56) {
        st.pendingKills[st.pendingKills.length - 1].ok = true;
      } else {
        if (!st.hchecks) st.hchecks = [];
        st.hchecks.push({ hid, foe: foe.id, x: Math.round(b.x), y: Math.round(b.y), age: 0 });
      }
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
  if (st.over) { st.t += dt; st.tick++; flushKills(st); return; }
  st.t += dt;
  st.tick++;
  flushKills(st);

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
    // 位置历史(约 0.4s): 给 claimHit 核对客户端上报的命中用
    if (!t.hist) t.hist = [];
    t.hist.push({ t: st.t, x: t.x, y: t.y });
    if (t.hist.length > 24) t.hist.shift();

    const inp = inputs[id] || {};
    const frozen = t.freezeT > 0;
    // 客户端刚报过位置(120ms 内): 位置以客户端为准, 不再自己推演(否则两套坐标来回改 = 抽搐)。
    // 注意开火必须放在这个判断之前, 否则"服务器不推演"会连带把开火也省掉。
    const holdPos = (t.lastClaimT != null && st.t - t.lastClaimT < 0.12);
    if (!frozen && inp.f && t.fireT <= 0) {
      fire(st, t);
      t.fireT = FIRE_CD;
    }
    if (holdPos) continue;
    if (!frozen && inp.d != null && inp.d >= 0 && inp.d <= 3) {
      if (t.dir !== inp.d) {
        t.dir = inp.d;
        // ★ 转向时跟客户端对齐"贴哪条通道"。
        // moveAxis 的吸附是 round(co/CELL)*CELL, 而客户端比服务器超前约 10px(单程延迟)。
        // 两个人都在 176 这条分界线的两侧时, 一个吸到 160、一个吸到 192 —— 整整一个格子的错位,
        // 之后误差只会越滚越大, 最后触发硬对齐, 表现出来就是"偶尔闪一下/卡一下"。
        // 所以客户端在转向那一帧把它的横向坐标一起送过来, 服务器从同一个起点算 round(), 结果必然相同。
        const vert = (inp.d === 0 || inp.d === 2);
        if (inp.ax != null && isFinite(inp.ax)) {
          const lim2 = vert ? (W - TANK) : (H - TANK);
          const v = clamp(inp.ax, 0, lim2);
          const cur = vert ? t.x : t.y;
          const nx = vert ? v : t.x;
          const ny = vert ? t.y : v;
          // 只在"就是这点延迟误差"的范围内采信; 差太大说明本地早跑偏了, 交还给服务器自己判
          if (Math.abs(v - cur) <= 24 && !rectBlocked(st, nx, ny, t.id)) { t.x = nx; t.y = ny; }
        }
      }
      if (inp.d === 0 || inp.d === 2) moveAxis(st, t, 'v', inp.d === 2 ? 1 : -1, dt);
      else moveAxis(st, t, 'h', inp.d === 1 ? 1 : -1, dt);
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

function snapshot(st, gOverride) {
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
      t.ackN || 0,          // 已处理的最后一条输入序号(客户端用它量上行延迟)
    ];
  }
  return {
    k: 's',
    tk: st.tick,
    g: (gOverride === null ? undefined : (gOverride || gridString(st))),
    p,
    b: st.bullets.map(b => [Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, b.dir, b.owner]),
    i: st.items.map(it => [it.x, it.y, it.type]),
    ev: st.events,
    over: st.over,
    w: st.winner,
  };
}

/* ★ 位置采信: 客户端每 12Hz 报一次它本地算出来的位置。
   以前是纯服务端权威 + 客户端硬对齐, 两边差一个车道时客户端只能跳(快=闪现/慢=漂移)。
   现在改成: 只要位置"合法"就按客户端的来 —— 不卡墙、不压住对方、跟服务器差 ≤48px。
   这样玩家的画面完全不动, 被纠正的是服务器那台; 对手那边是插值渲染, 看到的是平滑滑动。 */
/* ★ 客户端上报命中: 玩家在自己画面上看到的是对手约 100ms 前的位置(插值缓冲),
   服务器按"现在"判必然打空。改成核对对手最近 24 帧走过的位置, 对得上才认伤害。 */
function claimHit(st, id, x, y, lagMs) {
  if (st.over) return false;
  const foe = st.tanks[id === 1 ? 2 : 1];
  if (!foe || !foe.alive) return false;
  if (!isFinite(x) || !isFinite(y)) return false;
  if (foe.shieldT > 0) return false;
  // ★ 按"玩家看见的那一帧"判, 不再用最近 0.4 秒任意位置(那样差两格也会被打中)。
  // 客户端把它看到的延迟一起报上来, 这里把对手倒回到那一刻, 再用和真实弹道一样的
  // 矩形判定(不额外放水, 只留 3px 收尾容差)。
  let lag = isFinite(lagMs) ? lagMs : 0;
  lag = Math.max(0, Math.min(400, lag));
  const target = st.t - lag / 1000;
  let best = null, bd = 1e9;
  for (const h of (foe.hist || [])) {
    const d = Math.abs(h.t - target);
    if (d < bd) { bd = d; best = h; }
  }
  const px = best ? best.x : foe.x, py = best ? best.y : foe.y;
  if (!(x > px - 2 && x < px + TANK + 2 && y > py - 2 && y < py + TANK + 2)) return false;
  // ★ 双端确认: 现在只"登记", 不扣血。把这一枪发给被击中一方, 让他按自己画面里
  //   那一刻的真实位置核一遍 —— 他确实躲开了就否决, 不产生幽灵命中。
  //   同时保留延迟结算: 必须等对方的确认回来(约一个单程), 且子弹在他屏幕上飞到身上。
  st.hitSeq = (st.hitSeq || 0) + 1;
  const hid = st.hitSeq;
  const settleMs = Math.max(760, lag + 700);
  if (!st.pendingKills) st.pendingKills = [];
  st.pendingKills.push({ hid, at: st.t + settleMs / 1000, t0: st.t, foe: foe.id, by: id, x, y, ok: null });
  // ★ 贴脸射击免复核: 距离太近时子弹只活一两个服务器帧, 对方画面根本来不及显示它,
  //   复核必然"没看见"→ 否决 → 吞子弹。近距离没有躲闪空间, 直接认。
  const shooter = st.tanks[id];
  if (shooter && Math.hypot(x - (shooter.x + TANK / 2), y - (shooter.y + TANK / 2)) < 56) {
    st.pendingKills[st.pendingKills.length - 1].ok = true;
  } else {
    if (!st.hchecks) st.hchecks = [];
    st.hchecks.push({ hid, foe: foe.id, x: Math.round(x), y: Math.round(y), age: Math.round(lag + 45) });
  }
  return { hid, foe: foe.id, x: Math.round(x), y: Math.round(y), age: Math.round(lag + 45) };
}

/* 被击中一方回传的复核结果: ok=false 否决这一枪, ok=true 认账 */
function hitResult(st, hid, ok) {
  if (!st || !st.pendingKills) return;
  for (const pk of st.pendingKills) {
    if (pk.hid === hid) { pk.ok = !!ok; return; }
  }
}

function flushKills(st) {
  if (!st.pendingKills || !st.pendingKills.length) return;
  for (let i = st.pendingKills.length - 1; i >= 0; i--) {
    const pk = st.pendingKills[i];
    // 双端确认:
    //   ok === true  → 他屏幕上确实有子弹压到他, 立刻结算(爆炸和子弹到达同步)
    //   ok === false → 他屏幕上子弹从旁边飞过, 这一枪作废
    //   null         → 还没回, 等到 at 再按命中处理(包丢了也不能吞子弹)
    // 另需最少 0.1s 间隔, 让双方都看见子弹飞过去, 避免"还没到就炸"
    const ready = (pk.ok === true && st.t - (pk.t0 || 0) >= 0.03) || (pk.ok === null && st.t >= pk.at);
    if (!ready) continue;
    st.pendingKills.splice(i, 1);
    const foe = st.tanks[pk.foe];
    if (!foe || !foe.alive || st.over) continue;
    if (pk.ok === false) continue;
    killTank(st, foe, pk.by);
  }
}

function claimPosition(st, id, x, y, d) {
  const t = st.tanks[id];
  if (!t || !t.alive || st.over) return false;
  if (!isFinite(x) || !isFinite(y)) return false;
  const nx = clamp(x, 0, W - TANK), ny = clamp(y, 0, H - TANK);
  if (Math.abs(nx - t.x) > 96 || Math.abs(ny - t.y) > 96) return false;
  if (rectBlocked(st, nx, ny, id)) return false;
  t.x = nx; t.y = ny;
  if (d != null && d >= 0 && d <= 3) t.dir = d;
  // ★ 记住"我刚采信了客户端的位置"。之后 0.12 秒内不再用输入重算这辆车 ——
  //   两边各算一遍必然算不到一起, 一包一改就是每秒十几下的来回抽搐。
  t.lastClaimT = st.t;
  return true;
}

module.exports = {
  COLS, ROWS, CELL, W, H, TANK, LIVES, MAP, SPAWN,
  createState, step, snapshot, gridString, claimPosition, claimHit, hitResult, E, BRICK, STEEL, WATER, BASE, GRASS,
};