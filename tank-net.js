/* tank-net.js —— 在线对战模块 (自 tank.js 拆出, 逻辑与原实现完全一致)
 * 依赖 tank.js 里声明的全局: U/G/keys/drawText/drawIce/drawItem3/tankWallBlocked 等
 * 必须在 tank.js 之后加载 */

/* ============================================================
 * TANK 1V1 · ONLINE —— 服务器权威联机对战
 * 房间码 4 位 / 视角随阵营旋转 180° / 30Hz 快照 + 100ms 插值
 * ============================================================ */
const NET = (function () {
  'use strict';

  const TICK_MS_C = 1000 / 60;   // 与服务端 tick 一致 (60Hz)
  const NET_DELAY = 200;        // 插值缓冲基线(ms)

  const U = {
    st: 'menu',        // menu | host | wait | join | play | result
    idx: 0,
    code: '',
    input: '',
    token: '',
    side: 0,
    ws: null,
    err: '',
    t: 0,
    simT: 0,           // 渲染时间轴(ms)，单调推进
    newestT: 0,        // 收到的最新服务器帧时间
    delay: 80,         // 自适应插值缓冲(ms)
    tr: [],            // 诊断采样
    fps: 60,           // 平滑后的实际帧率
    lat: [],           // 到达抖动采样
    gap: [],           // 到达间隔采样
    pred: { on: false, x: 0, y: 0, dir: 0, ex: 0, ey: 0, fx: 0, fy: 0, sx: 0, sy: 0, boost: false, frozen: false },
    lastAt: 0,
    oppOff: false,
    peerRem: false,
    meRem: false,
    over: false,
    winner: 0,
    sig: '',
    buf: [],
    keys: {},
    order: {},          // 方向键按下顺序
    ord: 0,
    sendT: 0,
    lastD: -9,
    lastF: null,
    lag: 0,
    rtt: 0,
    pingAt: 0,
    ltk: 0,            // 已处理的服务器帧号(丢掉乱序旧帧)
  };

  const opt = ['CREATE ROOM', 'JOIN ROOM'];
  const HUD = /(?:^|[?&])hud=1/.test(location.search);
  let _lx = 0, _mj = 0;
  const MENU_Y = 268, MENU_GAP = 34;

  /* 命中回溯系数(0~1)。0 = 完全不回溯(对方躲开一定算躲开, 你觉得"擦边不算");
     1 = 完整回溯(你的画面绝对准, 但对方躲开了也会挨炮)。默认 0.5。
     现场想调: 网址后面加 &lagk=0.35 或 &lagk=0.6, 双方各自生效。 */
  const LAGK = (function () {
    const m = (location.search || '').match(/lagk=([0-9.]+)/);
    const v = m ? parseFloat(m[1]) : 0.5;
    return isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5;
  })();

  function wsURL() {
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/';
  }

  function send(o) {
    if (U.ws && U.ws.readyState === 1) U.ws.send(JSON.stringify(o));
  }

  function closeWs() {
    netMyTank = null;
    if (U.ws) {
      try { U.ws.onclose = null; U.ws.close(); } catch (e) {}
      U.ws = null;
    }
  }

  function connect() {
    closeWs();
    let ws;
    try { ws = new WebSocket(wsURL()); } catch (e) { U.err = 'CANNOT CONNECT'; return null; }
    U.ws = ws;
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      onMsg(m);
    };
    ws.onclose = () => {
      if (U.st === 'play' && !U.over) {
        U.oppOff = true;
      }
    };
    ws.onerror = () => { U.err = 'CONNECTION ERROR'; };
    return ws;
  }

  function resetBuf() {
    U.buf.length = 0;
    U.simT = 0;
    U.newestT = 0;
    U.delay = 70;
    U.lat.length = 0;
    U.gap.length = 0;
    U.lastAt = 0;
    U.lastSnapAt = 0;
    U.stall = false;
    U.keys = {};
    U.order = {};
    U.lastD = -9;
    U.lastF = null;
    U.sig = '';
    U.ltk = 0;
    U.gone = new Map();
    U.mb = [];
    U.mbT = 0;
    U.srvMine = 0;
    U.seq = 0;
    U.up = 0;
    U.txT = new Map();
    U.lastBoom = null;
    U.pred.on = false;
    U.over = false;
    U.winner = 0;
    U.peerRem = false;
    U.meRem = false;
    U.oppOff = false;
  }

  function onMsg(m) {
    switch (m.k) {
      case 'created':
        U.st = 'host'; U.code = m.code; U.side = m.side; U.token = m.token; U.err = '';
        break;
      case 'joined':
        U.st = 'wait'; U.code = m.code; U.side = m.side; U.token = m.token; U.err = '';
        break;
      case 'rejoined':
        U.st = 'play'; U.side = m.side; U.token = m.token; resetBuf();
        break;
      case 'room':
        break;
      case 'start':
        U.st = 'play';
        resetBuf();
        initEntities();
        break;
      case 's': {
        // 收到快照说明对局在跑, 从建房/等待画面切进来。
        // 但结算画面(result)不能切回去: 结束后服务器仍会补发"已结束"快照,
        // 一收到就切回 play、下一帧又被 U.over 切回 result —— 就是结算动画之后的频闪。
        if (U.st !== 'play' && U.st !== 'result') { U.st = 'play'; U.keys = {}; }
        applyEvents(m.ev);
        // 服务器 tick 作时间轴；渲染时间只单调前进，靠调速追帧，绝不倒退
        const st = (m.tk || 0) * TICK_MS_C;
        if (st > U.newestT) U.newestT = st;
        // 抖动用"到达间隔"衡量：服务端 tick 偶有漂移，用 (到达-发送) 的极差会被漂移撑爆
        const at = performance.now();
        if (U.lastAt) {
          U.gap.push(at - U.lastAt);
          if (U.gap.length > 45) U.gap.shift();
          if (U.gap.length >= 10) {
            const g = U.gap.slice().sort((x, y) => x - y);
            const dev = Math.max(Math.abs(g[0] - TICK_MS_C), Math.abs(g[g.length - 1] - TICK_MS_C));
            const want = Math.max(48, Math.min(200, 42 + dev * 1.2));
            // 缓冲涨得快、落得慢: 一旦链路抖起来先把余量加上, 稳定了再慢慢收回来
            U.delay += (want - U.delay) * (want > U.delay ? 0.35 : 0.012);
          }
        }
        U.lastAt = at;
        U.lastSnapAt = at;
        U.stall = false;
        if (!U.simT) U.simT = st - U.delay;
        U.buf.push({ t: st, s: m });
        if (U.buf.length > 90) U.buf.shift();
        predSync(m);
        if (m.over) { U.over = true; U.winner = m.w; }
        break;
      }
      case 'hcheck': {
        // ★ 双端确认: 对方那边说"这一枪打中你了"。
        //   我核的不是"那一刻我在哪"(那个坐标本来就是对方看到的位置, 必然通过),
        //   而是"我自己的屏幕上, 有没有子弹真的压到我的车上"。
        //   我的画面上看见子弹从旁边飞过去 → 否决, 不产生幽灵命中。
        const hid = m.hid;
        const seen = () => (U.hurtT && performance.now() - U.hurtT < 900) ? 1 : 0;
        // ★ 远距离的子弹要飞好几百毫秒, 我的画面又比服务器落后一截。
        //   只看一眼就否决 = 吞子弹。改成每 100ms 复查一次, 最多等 600ms:
        //   中间任何一刻看到子弹压到我 → 立刻认; 整整 600ms 都没看见 → 才否决。
        let tries = 0;
        const poll = () => {
          if (seen()) { send({ k: 'hres', hid, ok: 1 }); return; }
          tries++;
          if (tries >= 30) { send({ k: 'hres', hid, ok: 0 }); return; }
          setTimeout(poll, 20);
        };
        if (seen()) send({ k: 'hres', hid, ok: 1 });
        else setTimeout(poll, 20);
        break;
      }
      case 'pong': {
        const rtt = performance.now() - m.t;
        if (rtt > 0 && rtt < 3000) U.rtt = U.rtt ? U.rtt * 0.75 + rtt * 0.25 : rtt;
        break;
      }
      case 'rematch':
        U.peerRem = !!(m.ready && (m.who !== U.side ? m.ready[U.side - 1] : false));
        if (m.who !== U.side) U.peerRem = true;
        break;
      case 'peer':
        U.oppOff = (m.state === 'offline');
        break;
      case 'timeout':
        U.over = true;
        U.winner = m.winner;
        break;
      case 'left':
        U.peerRem = false;
        break;
      case 'err':
        U.err = m.msg || 'ERROR';
        U.st = 'menu';
        break;
    }
  }

  function applyEvents(evs) {
    if (!evs || !evs.length) return;
    for (const e of evs) {
      if (e.k === 'boom') {
        // 本地预测的那颗子弹已经在这一下炸过了(服务器这次 boom 是同一件事的回声), 吃掉它,
        // 否则一次击杀会看到两团爆炸 —— RTT 一秒多的时候两团间隔还特别明显
        const lb = U.lastBoom;
        if (lb && e.x !== undefined && performance.now() - lb[0] < 1500 &&
            Math.abs(e.x - lb[1]) < 56 && Math.abs(e.y - lb[2]) < 56) {
          U.lastBoom = null;
          continue;
        }
        addExplosion(e.x, e.y, 34, 0.36);
      }
      else if (e.k === 'spark') smallSparks(e.x, e.y);
      else if (e.k === 'brick') {
        // 砖被打掉: 清格 + 撒碎屑。以前这里什么都不做, 所以看不到对手打爆墙的特效,
        // 砖只是"某帧忽然没了"。自己的那颗砖本地已经炸过了(U.pb 里还留着), 不再重复撒。
        const key = e.r + ',' + e.c;
        const mineAte = !!(U.pb && U.pb.has(key));
        if (U.pb) U.pb.delete(key);
        if (grid && grid[e.r] && grid[e.r][e.c]) grid[e.r][e.c].t = T_EMPTY;
        if (!mineAte) {
          for (let q = 0; q < 4; q++) {
            FX.push({ x: e.c * P_CELL + 6 + q * 6, y: e.r * P_CELL + 8 + (q % 2) * 10, age: 0, dur: 0.22 });
          }
        }
      }
      else if (e.k === 'base') addExplosion(e.x, e.y, 64, 0.6);
    }
  }

  function initEntities() {
    G.mode = 'net';
    E.length = 0;
    PO.length = 0;
    FX.length = 0;
    B.length = 0;
    P = { x: 193, y: 353, dir: 0, alive: true, spawnT: 0, power: false, shield: 0, invuln: 0, playerIndex: 1, color: '#57c020', isPlayer: true, speed: 88 };
    P2 = { x: 193, y: 33, dir: 2, alive: true, spawnT: 0, power: false, shield: 0, invuln: 0, playerIndex: 2, color: '#c03828', isPlayer: true, speed: 88 };
    G.lives = 3;
    G.lives2 = 3;
    grid = null;
  }

  const CH2T = { '.': 0, 'B': T_BRICK, 'S': T_STEEL, 'W': T_WATER, 'X': T_BASE, 'G': T_GRASS, 'R': T_RUBBLE };

  function setGridStr(s) {
    const g = [];
    for (let r = 0; r < ROWS; r++) {
      const row = [];
      for (let c = 0; c < COLS; c++) {
        const t = CH2T[s[r * COLS + c]];
        row.push({ t: t === undefined ? 0 : t });
      }
      g.push(row);
    }
    grid = g;
    // ★ 本地已经打掉的砖, 在服务器那份"还没更新到"的网格里先遮掉。
    // 以前子弹打中砖块, 本地要等一个往返(服务器把新网格发回来)砖才消失 —— 那是 100ms 的迟钝感。
    // 现在打中的瞬间本地就把它当空地, 之后的网格里如果还是砖就继续遮, 直到服务器确认(或 1 秒兜底)。
    if (U.pb && U.pb.size) {
      const nowT = performance.now();
      for (const [k, ts] of Array.from(U.pb)) {
        const [rr, cc] = k.split(',').map(Number);
        if (nowT - ts > 260) { U.pb.delete(k); continue; }
        const cell = g[rr] && g[rr][cc];
        if (!cell) continue;
        if (cell.t === T_BRICK) cell.t = T_EMPTY;
        else U.pb.delete(k);           // 服务器已经确认没砖了
      }
    }
  }

  function lerpSnap(a, b, k) {
    const out = { g: b.g || a.g, p: {}, b: [], i: b.i, over: b.over, w: b.w };
    for (const id of [1, 2]) {
      const A = a.p[id], Bb = b.p[id];
      out.p[id] = [
        A[0] + (Bb[0] - A[0]) * k,
        A[1] + (Bb[1] - A[1]) * k,
        Bb[2], Bb[3], Bb[4], Bb[5], Bb[6], Bb[7],
      ];
    }
    for (let i = 0; i < b.b.length; i++) {
      const Bb = b.b[i];
      // 子弹配对: 按 阵营+方向+最近距离 找上一帧的同一颗, 否则数量变化时会"借尸还魂"跳到别处
      let bi = -1, bd = 1e9;
      for (let j = 0; j < a.b.length; j++) {
        const A2 = a.b[j];
        if (A2[3] !== Bb[3] || A2[2] !== Bb[2]) continue;
        const d = Math.abs(A2[0] - Bb[0]) + Math.abs(A2[1] - Bb[1]);
        if (d < bd) { bd = d; bi = j; }
      }
      if (bi >= 0 && bd < 64) {
        const A = a.b[bi];
        out.b.push([A[0] + (Bb[0] - A[0]) * k, A[1] + (Bb[1] - A[1]) * k, Bb[2], Bb[3]]);
      } else {
        out.b.push([Bb[0], Bb[1], Bb[2], Bb[3]]);
      }
    }
    return out;
  }

  /* ---- 本地预测: 自己的坦克立刻响应, 服务器快照只用来校正误差 ---- */
  const P_SPEED = 88, P_TANK = 30, P_CELL = 32, P_W = 416, P_H = 416;
  const PDIRX = [0, 1, 0, -1], PDIRY = [-1, 0, 1, 0];

  // 子弹能不能飞过这一格: 水、草不挡子弹(和单机一致), 只有砖/钢/基地挡
  function pBulletSolid(r, c) {
    if (r < 0 || c < 0 || r >= ROWS || c >= COLS) return true;
    if (!grid || !grid[r] || !grid[r][c]) return true;
    const t = grid[r][c].t;
    return t === T_BRICK || t === T_STEEL || t === T_BASE;
  }

  function pSolid(r, c) {
    if (r < 0 || c < 0 || r >= ROWS || c >= COLS) return true;
    // grid 还没到时"未知一律当成墙": 宁可晚 50ms 能动, 也不能把墙当空地走进去
    if (!grid) return true;
    const g = grid[r][c];
    if (!g) return true;
    const t = g.t;
    // ★ 本地刚打掉、服务器还没确认的那几格: 显示上是空的(砖已经碎了), 但车还不能开进去。
    // 否则本地开进去、服务器还是砖、拒绝采信, 差值越积越大 —— 表现就是"猛卡一下然后不停抽搐"。
    // 等服务器网格确认了(U.pb 里撤掉)才真正可通行; 子弹不受影响, 已经穿得过去。
    if (U.pb && U.pb.size) { const _ts = U.pb.get(r + ',' + c); if (_ts && performance.now() - _ts < 260) return true; }
    return t === T_BRICK || t === T_STEEL || t === T_WATER || t === T_BASE;
  }

  function pBlocked(x, y) {
    if (x < 0 || y < 0 || x + P_TANK > P_W || y + P_TANK > P_H) return true;
    // 四周内缩 3px: 30px 车过 32px 通道时容许 3px 偏差(与服务端同一规则)
    const c0 = Math.floor((x + 3) / P_CELL), c1 = Math.floor((x + P_TANK - 1 - 3) / P_CELL);
    const r0 = Math.floor((y + 3) / P_CELL), r1 = Math.floor((y + P_TANK - 1 - 3) / P_CELL);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (pSolid(r, c)) return true;
    return false;
  }

  function pAlign(o, dir) {
    if (dir === 0 || dir === 2) {
      const nx = Math.round((o.x - 1) / P_CELL) * P_CELL + 1;
      if (!pBlocked(nx, o.y)) o.x = nx;
    } else {
      const ny = Math.round((o.y - 1) / P_CELL) * P_CELL + 1;
      if (!pBlocked(o.x, ny)) o.y = ny;
    }
  }

  function pSnap(o, dir) {
    const cl = (v, a, b) => (v < a ? a : v > b ? b : v);
    const px = o.x, py = o.y;
    if (dir === 1) o.x = cl(Math.floor((o.x + P_TANK) / P_CELL) * P_CELL - P_TANK, 0, P_W - P_TANK);
    else if (dir === 3) o.x = cl(Math.floor(o.x / P_CELL) * P_CELL, 0, P_W - P_TANK);
    else if (dir === 2) o.y = cl(Math.floor((o.y + P_TANK) / P_CELL) * P_CELL - P_TANK, 0, P_H - P_TANK);
    else o.y = cl(Math.floor(o.y / P_CELL) * P_CELL, 0, P_H - P_TANK);
    // 吸附目标本身就压在墙/水里 → 宁可不动, 也不能把车塞进去
    if (pBlocked(o.x, o.y)) { o.x = px; o.y = py; }
  }

  /* ---- 自己子弹的本地预测: 客户端按下开火立刻出膛, 不等服务器快照 ---- */
  /* 敌方子弹的提前量: 服务器时间比我的画面超前约 delay 毫秒, 子弹按 340px/s 再飞这么久,
     就是它此刻真实的位置。只用于渲染和"我有没有被压到"的复核, 不参与任何伤害判定。 */
  function leadXY(b, ms) {
    const ticks = Math.max(0, Math.min(12, ms / 16.7));
    const per = 340 / 60;
    return {
      x: b.x + Math.sign(b.vx) * per * ticks,
      y: b.y + Math.sign(b.vy) * per * ticks,
    };
  }

  /* 线段 (x0,y0)->(x1,y1) 是否与以 (bx,by) 为左上角、边长 sz 的方块相交(含边界) */
  function segHitsBox(x0, y0, x1, y1, bx, by, sz) {
    const dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1;
    const p = [-dx, dx, -dy, dy];
    const q = [x0 - bx, bx + sz - x0, y0 - by, by + sz - y0];
    for (let i = 0; i < 4; i++) {
      if (Math.abs(p[i]) < 1e-9) { if (q[i] < 0) return false; continue; }
      const r = q[i] / p[i];
      if (p[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
    return true;
  }

  function myBulletStep(dt) {
    const o = U.pred;
    const me = (U.side === 2) ? P2 : P;
    if (!U.mb) U.mb = [];
    if (!U.mbT) U.mbT = 0;
    U.mbT -= dt;
    // 开火输入: 与服务器同样的限制(0.45s 冷却, 同时 1 发)
    const want = readFire() && U.st === 'play' && o.on && me && me.alive && !o.frozen;
    if (want && U.mbT <= 0 && U.mb.length === 0) {
      const [mx, my] = muzzle({ x: o.x, y: o.y, dir: o.dir });
      U.mb.push({ x: mx, y: my, dx: PDIRX[o.dir], dy: PDIRY[o.dir], age: 0, seq: (U.seq || 0) + 1 });
      U.mbT = 0.45;
      FX.push({ x: mx, y: my, age: 0, dur: 0.06, mz: true });
      try { SFX.shoot(); } catch (e) {}
    }
    for (let i = U.mb.length - 1; i >= 0; i--) {
      const b = U.mb[i];
      b.age += dt;
      let rem = 340 * dt, dead = b.age > 1.4;
      const opp = (U.side === 2) ? P : P2;
      while (rem > 0 && !dead) {
        const s = Math.min(6, rem); rem -= s;
        b.x += b.dx * s; b.y += b.dy * s;
        if (b.x < -8 || b.x > P_W + 8 || b.y < -8 || b.y > P_H + 8) { dead = true; break; }
        if (pBulletSolid(Math.floor((b.y + b.dy * 4) / P_CELL), Math.floor((b.x + b.dx * 4) / P_CELL))) {
          // 打中砖块: 本地立刻把它清掉(不等服务器回包), 记进 U.pb 由 setGridStr 继续遮
          const br = Math.floor((b.y + b.dy * 4) / P_CELL);
          const bc = Math.floor((b.x + b.dx * 4) / P_CELL);
          if (grid && grid[br] && grid[br][bc] && grid[br][bc].t === T_BRICK) {
            grid[br][bc].t = T_EMPTY;
            if (!U.pb) U.pb = new Map();
            U.pb.set(br + ',' + bc, performance.now());
            for (let q = 0; q < 4; q++) {
              FX.push({ x: bc * P_CELL + 6 + q * 6, y: br * P_CELL + 8 + (q % 2) * 10, age: 0, dur: 0.22 });
            }
          }
          dead = true; break;
        }
        // 打中对方: 本地只把子弹收掉, 不在这里放爆炸。
        // 本地用来判定的是"按朝向外推的对手位置", 它可能不在那; 一旦这里先炸一团,
        // 就会出现"看着炸了、人没死", 紧接着真实判定(可能是你被打死)到达 —— 观感全乱。
        // 真正的爆炸等服务器的 boom 事件来放, 位置和时机都是权威的。
        // ★ 判定收紧: 以前给车身外扩 4px(等于 38x38), 边缘擦到就算命中, 偏松。
        // 现在按真实 30x30 车身判, 并用"上一步到这一步"的线段做扫掠, 高速子弹不会穿过去。
        if (opp && opp.alive && segHitsBox(b.x - b.dx * s, b.y - b.dy * s, b.x, b.y, opp.x, opp.y, PX)) {
          dead = true;
          // ★ 报给服务器: "这一枪我这边打中了"。
          // 你在自己的画面上看到的是对手约 100ms 前的位置(插值缓冲), 服务器按"现在"算必然打空,
          // 所以以前经常"明明打中了却不掉血"。服务器会拿对手最近 0.4 秒走过的位置核对这一枪,
          // 对得上才算伤害 —— 既不冤枉也不放水。
          // ★ 折中: 命中瞬间先给一个"打到了"的小火花(100ms, 不是爆炸), 手感立刻有反馈;
          //   完整的爆炸仍然等服务器确认后才播 —— 这样既不会误以为炸了, 也不用干等那 150ms。
          smallSparks(b.x, b.y);
          send({ k: 'hit', x: Math.round(b.x), y: Math.round(b.y), lag: Math.round(((U.delay || 100) + (U.rtt || 80) / 2) * LAGK) });
          break;
        }
      }
      if (dead) U.mb.splice(i, 1);
    }
  }

  function drawMyBullets() {
    if (!U.mb) return;
    for (const b of U.mb) {
      const x = Math.round(b.x), y = Math.round(b.y);
      const tx = Math.round(x - b.dx * 8), ty = Math.round(y - b.dy * 8);
      oc.globalAlpha = 0.35;
      oc.fillStyle = PAL[10];
      oc.fillRect(tx, ty, 2, 2);
      oc.fillRect(((tx + x) >> 1) - 1, ((ty + y) >> 1) - 1, 2, 2);
      oc.globalAlpha = 1;
      oc.fillStyle = PAL[4];
      oc.fillRect(x - 4, y - 4, 8, 8);
    }
  }

  function predSync(m) {
    const o = U.pred;
    const me = m.p && m.p[U.side];
    if (!me) return;
    // 只认新帧: 乱序/重复的旧帧会把预测往后拽, 一帧就是一次"闪现"
    const tk = m.tk || 0;
    if (tk <= U.ltk) return;
    U.ltk = tk;
    if (!me[4]) { o.on = false; return; }
    o.frozen = me[7] > 0;
    o.boost = me[6] > 0;
    o.sx = me[0]; o.sy = me[1]; o.sdir = me[2];   // 服务器权威坐标/朝向, 脱困用
    // 上行延迟: 服务器刚处理完第 me[8] 号输入, 那是我什么时候发的
    if (me[8] && U.txT && U.txT.has(me[8])) {
      const up = performance.now() - U.txT.get(me[8]);
      if (up >= 0 && up < 8000) U.up = U.up ? U.up * 0.8 + up * 0.2 : up;
      for (const k of U.txT.keys()) if (k <= me[8]) U.txT.delete(k);
    }
    if (!o.on) { o.on = true; o.x = me[0]; o.y = me[1]; o.dir = me[2]; o.fx = 0; o.fy = 0; return; }
    const ex = me[0] - o.x, ey = me[1] - o.y;
    const ad = Math.abs(ex) + Math.abs(ey);
    // 被冻住: 谁都不许动, 直接认服务器的坐标(差值仍交给画面补偿, 不闪现)
    if (o.frozen) {
      if (ad > 1) { o.fx = 0; o.fy = 0; o.x = me[0]; o.y = me[1]; o.dir = me[2]; }
      return;
    }
    if (ad > 140) {
      // 真跑偏了(重生 / 被顶开): 直接对齐, 不留补偿。
      // 以前留着 150ms 滑过去, 位移 100px 时等于以 600px/s 往回冲, 看起来就是"被拉回"。
      // 重生本来就是瞬移, 秒到位反而最不碍眼。
      o.fx = 0; o.fy = 0; o.stuckT = 0;
      o.x = me[0]; o.y = me[1]; o.dir = me[2];
      return;
    }
    // ★ 移动中一律不碰位置。
    // 输入是按 TCP 顺序到达的, 服务器最终会沿着同一条路径走过来 —— 差的那几十像素只是"时间差",
    // 不是"走错了"。以前超过 80px 就硬对齐, 隧道上行卡 1~2 秒时差值轻松破百, 于是人被拽回原地。
    // 现在只在松手之后才慢慢往服务器对齐: 每帧最多 1.2px, 且始终朝"更近"的方向, 不会来回。
    if (readDir() >= 0) return;
    if (ad <= 6) return;
    const lim = Math.min(ad - 6, 1.2);
    const k = lim / ad;
    o.x += ex * k; o.y += ey * k;
  }

  function predStep(dt) {
    const o = U.pred;
    if (!o.on || U.st !== 'play') return;
    // ★ 断流看门狗: 1.2 秒没收到任何快照, 就不要再自己往前推了。
    // 以前服务器停了(对局结束 / 链路卡住)客户端还在照常预测, 人能开着车在冻结的世界里跑出几十像素,
    // 等一停手又按"停手后对齐"的规则滑回去 —— 这就是"莫名回退"。现在直接原地冻住, 并提示等待。
    if (U.lastSnapAt && performance.now() - U.lastSnapAt > 2000) {
      // 阈值从 1.2s 提到 2s: 1 秒多的抖动很常见(隧道重连/GC), 以前一到 1.2s 就整车冻住,
      // 看起来就是"车突然卡在原地"。现在这段时间继续本地预测, 数据一回来服务器会采信我的位置,
      // 不会再出现"走了一段又被拉回去"。只有真断线(2s)才停手并提示。
      U.stall = true;
      // 只冻住, 不切到服务器坐标: 一帧从预测位置跳到服务器位置会是一下几十像素的闪现。
      // 等数据回来, 由正常的对齐逻辑(差值过大时一次性对齐)接上。
      return;
    }
    // 误差补偿量: 一次只消化一个轴, 且限速不高于车速。
    // 以前两轴同时指数衰减, 采样里就是 dx=1.5/dy=1.5 连续七八帧 —— 观感是"突然往斜前方滑一段"。
    // 这游戏里车只能走直角, 所以先横向对齐车道, 再顺行进方向补齐; 速度按车速上限线性走, 像车自己开回来。
    // 误差补偿量(只在硬对齐/脱困后用): 两轴同时、匀速、非常短。
    // 经验: 37px 这种一次性归位, 分段慢慢走(先横后竖)反而两次都看得见, 拖长了还像漂移。
    // 620px/s 走完 37px 只要 60ms, 观感是轻微一下, 看不出方向; 也不会两轴长时间同动成斜线。
    const corrStep = 620 * dt;
    if (Math.abs(o.fx) > 0.05) o.fx -= Math.sign(o.fx) * Math.min(Math.abs(o.fx), corrStep);
    else o.fx = 0;
    if (Math.abs(o.fy) > 0.05) o.fy -= Math.sign(o.fy) * Math.min(Math.abs(o.fy), corrStep);
    else o.fy = 0;
    if (o.frozen) return;
    const me = (U.side === 2) ? P2 : P;
    if (!me || !me.alive) return;
    const d = readDir();
    if (d < 0) return;
    // 直接把车的坐标放到预测状态上, 调单机同一套 moveAxis 推演 —— 手感、转角吸附、撞墙全部一致
    const bx = me.x, by = me.y, bdir = me.dir;
    me.x = o.x; me.y = o.y; me.dir = o.dir;
    me.speed = P_SPEED * (o.boost ? 1.55 : 1);
    me.dir = d;
    // 关键: 本地看到的对手是"半个往返之前"的位置(隧道下能差 40~50px)。
    // 拿它做碰撞判定, 就会出现"服务器那边正被你挡着、本地却一路穿过去", 之后被强制拉回 = 回溯。
    // 所以本地碰撞用"按对手朝向推算到现在"的位置。
    const opp = (U.side === 2) ? P : P2;
    const ox0 = opp.x, oy0 = opp.y, od0 = opp.dir;
    if (opp && opp.alive && U.rtt > 40) {
      const lead = Math.min(0.4, U.rtt / 2000);      // 单程延迟(秒)
      let nx = opp.x, ny = opp.y;
      let left = P_SPEED * lead;
      const dx = PDIRX[od0] * 4, dy = PDIRY[od0] * 4;
      while (left > 0) {
        const tx = nx + dx, ty = ny + dy;
        if (pBlocked(tx, ty)) break;
        nx = tx; ny = ty; left -= 4;
      }
      opp.x = nx; opp.y = ny;
    }
    if (d === 0 || d === 2) moveAxis(me, 'v', d === 2 ? 1 : -1, dt);
    else moveAxis(me, 'h', d === 1 ? 1 : -1, dt);
    // 本地做碰撞用的对手是"按它朝向外推到现在"算出来的, 它一旦贴着墙/停住, 外推就不准,
    // 本地坦克会被一辆实际上不在那儿的车顶住 —— 采样里就这样原地冻了 1.6 秒, 服务器那边我一直在走,
    // 最后差值破 140 被硬拽上去, 这就是"卡一下然后闪一下"。连续卡住 80ms 就放过这一帧:
    // 允许从它身上穿过, 宁可短暂重叠, 也不能让人凭空停住。
    const movedNow = Math.abs(me.x - o.x) + Math.abs(me.y - o.y) > 0.05;
    if (movedNow) o.stuckT = 0;
    else {
      o.stuckT = (o.stuckT || 0) + dt;
      // ★ 这里以前有个"卡住 80ms 就从对手身上穿过去"的补丁, 已经删掉。
      // 它让本地穿过对手, 服务器(有真实碰撞)却过不去 —— 采样里就是这样: 服务器停在 (224,160),
      // 本地一路走到 (288,83), 差 140px 再硬拍回来, 表现就是闪电现 + 子弹从不存在的位置打出去(吞子弹)。
      // 现在位置以本地为准、由服务器采信, 本地就该老老实实被对手挡住。
      // ★ 通用脱困: 预测被任何东西卡住 250ms(砖/钢/水/把自己挤进格子边缘), 就以服务器坐标为准,
      // 差值交给画面补偿在约 125ms 内滑过去。以前不脱困的话会一直冻着, 误差爬到 140px 再一次性
      // 瞬移过去 —— 那就是"打了一炮然后被瞬移到另一处"。滑过去是这里能做到的最好结果。
      if (o.stuckT > 0.25) {
        const gap = o.sx == null ? 0 : Math.abs(o.x - o.sx) + Math.abs(o.y - o.sy);
        // ★ 阈值从 40 提到 120。现在服务器会采信本地位置(最远 96px), 40~96 这一段
        // 服务器自己会跟过来, 本地根本不该动 —— 一动就是"打掉砖块往下走, 车斜着挪一段"。
        // 只有 120px 以上这种真跑飞了的情况才处理, 且一帧到位(不再滑), 免得又变成漂移。
        if (gap > 120) {
          o.fx = 0; o.fy = 0;
          o.x = o.sx; o.y = o.sy;
          me.x = o.sx; me.y = o.sy;
          if (o.sdir != null) { o.dir = o.sdir; me.dir = o.sdir; }
        }
        o.stuckT = 0;
      }
    }
    o.x = me.x; o.y = me.y; o.dir = me.dir;
    me.x = bx; me.y = by; me.dir = bdir;
    if (opp) { opp.x = ox0; opp.y = oy0; opp.dir = od0; }
  }

  function pickSnap() {
    const buf = U.buf;
    if (!buf.length) return null;
    if (buf.length === 1) return buf[0].s;
    const target = U.simT;
    const li = buf.length - 1;
    if (target >= buf[li].t && buf.length >= 2) {
      // 数据断流(隧道抖动): 停在最后一帧, 不要外推 —— 外推过头再被真值拉回来就是来回闪
      return buf[li].s;
    }
    let i = 0;
    while (i < buf.length - 2 && buf[i + 1].t <= target) i++;
    const a = buf[i], b = buf[i + 1];
    if (!b) return a.s;
    const span = Math.max(1, b.t - a.t);
    let k = (target - a.t) / span;
    if (k < 0) k = 0; else if (k > 1) k = 1;
    return lerpSnap(a.s, b.s, k);
  }

  function applySnap(s) {
    if (!s) return;
    if (s.g && U.sig !== s.g) { U.sig = s.g; setGridStr(s.g); }
    const a = s.p[1], b = s.p[2];
    P.x = a[0]; P.y = a[1]; P.dir = a[2];
    G.lives = a[3]; P.alive = !!a[4]; P.shield = a[5]; P.invuln = a[5];
    P2.x = b[0]; P2.y = b[1]; P2.dir = b[2];
    G.lives2 = b[3]; P2.alive = !!b[4]; P2.shield = b[5]; P2.invuln = b[5];
    P.fr = a[7] > 0; P2.fr = b[7] > 0;   // 冰冻状态(画冰壳用)
    B.length = 0;
    let mineN = 0;
    for (const bl of s.b) {
      const who = bl[3] === 1 ? P : P2;
      const dv = [[0, -1], [1, 0], [0, 1], [-1, 0]][bl[2]] || [0, 0];
      B.push({ x: bl[0], y: bl[1], vx: dv[0] * 8, vy: dv[1] * 8, who, dir: bl[2] });
      if (bl[3] === U.side) mineN++;
    }
    // 道具
    PO.length = 0;
    if (s.i) for (const it of s.i) {
      // 本地已经吃到的道具先藏起来, 不等服务器那 500ms(1.5s 后自动失效, 不会永久消失)
      const key = it[0] + ',' + it[1];
      if (U.gone && U.gone.has(key) && performance.now() - U.gone.get(key) < 1500) continue;
      PO.push({ x: it[0], y: it[1], kind: ['speed', 'shield', 'freeze'][it[2]] || 'speed', age: 0 });
    }
    // 服务器确认"我这颗子弹已经没了" → 本地这颗也收掉, 免得穿墙飞。
    // ★ 但要带上 ack 判定: 服务器读到的这颗"没了", 可能发生在我的开火输入到达之前 ——
    // 那时 mineN=0 会把刚打出去、还在路上的那颗本地子弹一起清掉, 表现就是"吞子弹"。
    // 只收掉"服务器已经处理过我那次开火"的子弹(seq <= ackN), 更新的那颗继续本地飞。
    const ackN = (a[8] != null ? a[8] : 0);
    if (U.mb) {
      if (U.srvMine && mineN === 0) U.mb = U.mb.filter(bb => (bb.seq || 0) > ackN);
      U.srvMine = mineN;
    }
  }

  function readDir() {
    // 与单机 updatePlayer 完全同样的优先级(左 > 右 > 上 > 下), 手感才对得上
    const k = U.keys;
    if (k['ArrowLeft'] || k['a'] || k['A']) return 3;
    if (k['ArrowRight'] || k['d'] || k['D']) return 1;
    if (k['ArrowUp'] || k['w'] || k['W']) return 0;
    if (k['ArrowDown'] || k['s'] || k['S']) return 2;
    return -1;
  }

  function readFire() {
    const k = U.keys;
    return !!(k[' '] || k['j'] || k['J']);
  }

  /* ---- 位置同步: 让服务器认我本地算出来的位置 ----
     以前是"服务器权威 + 客户端硬对齐", 两边一旦差一个车道(32px), 客户端就得跳一下 ——
     调快是闪现, 调慢是漂移, 没有第三个选项。现在反过来: 我每 5 帧(约 12Hz)把本地位置报上去,
     服务器校验(不卡墙、不压住对方、偏差 ≤48px)通过就直接采信。
     这样我的画面完全不动, 被纠正的是服务器那台; 对手看到的是插值后的平滑滑动。 */
  function sendSync() {
    if (U.st !== 'play' || !U.ws || U.ws.readyState !== 1) return;
    const o = U.pred;
    if (!o || !o.on) return;
    U.syncN = (U.syncN || 0) + 1;
    // ★ 12Hz → 30Hz: 服务器几乎每帧都拿到我的真实位置, 不再自己用输入重算一遍。
    //   以前 12Hz, 服务器在两包之间自己算, 算出来的位置和我对不上(横向差 5~14px),
    //   下一个包又被改回来 —— 对面看到的我就是每秒来回抖十几下的抽搐。
    if (U.syncN % 2) return;
    send({
      k: 'sync',
      x: Math.round(o.x * 10) / 10,
      y: Math.round(o.y * 10) / 10,
      d: o.dir,
    });
  }

  function sendInput() {
    if (U.st !== 'play' || !U.ws || U.ws.readyState !== 1) return;
    const ds = readDir();
    const d = ds < 0 ? -1 : ds;
    const f = readFire();
    const at = performance.now();
    // 状态没变也每 400ms 重发一次: 万一某条输入丢了, 坦克会一直朝一个方向漂
    const beat = at - (U.beatAt || 0) > 400;
    if (d === U.lastD && f === U.lastF && !beat) return;
    U.lastD = d; U.lastF = f; U.beatAt = at;
    U.seq = (U.seq || 0) + 1;
    // 转向那一帧把"我的横向坐标"一起送过去, 服务器从同一个数算 round(co/CELL),
    // 两边就不会一条吸到 160、一条吸到 192(差一格, 之后一路滚成回溯)
    let ax = null;
    if (U.pred && U.pred.on) {
      if (d === 0 || d === 2) ax = Math.round(U.pred.x * 10) / 10;
      else if (d === 1 || d === 3) ax = Math.round(U.pred.y * 10) / 10;
    }
    if (!U.txT) U.txT = new Map();
    U.txT.set(U.seq, at);
    if (U.txT.size > 40) { const k0 = U.txT.keys().next().value; U.txT.delete(k0); }
    send({ k: 'i', d, f, n: U.seq, ax });
  }

  /* ---------------- 绘制 ---------------- */
  function bg() {
    oc.fillStyle = PAL[0];
    oc.fillRect(0, 0, OX, OY);
  }

  function drawMenu() {
    bg();
    drawText(oc, 'TANK', 0, 62, 5, 10, 'center');
    drawText(oc, '1 V 1', 0, 108, 4, 4, 'center');
    drawText(oc, 'ONLINE BATTLE', 0, 166, 2, 11, 'center');
    for (let i = 0; i < opt.length; i++) {
      const on = U.idx === i;
      const y = MENU_Y + i * MENU_GAP;
      if (on && Math.floor(U.t * 3) % 2 === 0) drawText(oc, '>', 150, y, 3, 10, 'left');
      drawText(oc, opt[i], 0, y, 3, on ? 10 : 2, 'center');
    }
    if (U.err) drawText(oc, U.err, 0, 356, 2, 8, 'center');
    drawText(oc, 'UP/DOWN + ENTER', 0, 392, 2, 2, 'center');
    drawText(oc, 'ESC = BACK', 0, 414, 2, 1, 'center');
  }

  function drawHost() {
    bg();
    drawText(oc, 'ROOM CODE', 0, 96, 2, 4, 'center');
    const sp = U.code.split('').join(' ');
    drawText(oc, sp, 0, 150, 9, 10, 'center');
    drawText(oc, 'TELL THIS CODE TO YOUR RIVAL', 0, 244, 2, 2, 'center');
    const dots = '.'.repeat(1 + Math.floor(U.t * 2) % 3);
    drawText(oc, 'WAITING FOR PLAYER 2' + dots, 0, 300, 2, 11, 'center');
    drawText(oc, 'ESC = CANCEL', 0, 392, 2, 1, 'center');
  }

  function drawJoin() {
    bg();
    drawText(oc, 'ENTER ROOM CODE', 0, 110, 3, 4, 'center');
    for (let i = 0; i < 4; i++) {
      const x = 175 + i * 46;
      const ch = U.input[i];
      oc.fillStyle = PAL[1];
      oc.fillRect(x, 190, 38, 56);
      oc.fillStyle = '#12181f';
      oc.fillRect(x + 2, 192, 34, 52);
      if (ch) drawText(oc, ch, x + 7, 202, 5, 10, 'left');
    }
    if (Math.floor(U.t * 4) % 2 === 0 && U.input.length < 4) {
      const cx = 175 + U.input.length * 46;
      oc.fillStyle = PAL[10];
      oc.fillRect(cx + 4, 240, 30, 2);
    }
    if (U.err) drawText(oc, U.err, 0, 286, 2, 8, 'center');
    drawText(oc, 'TYPE 4 DIGITS + ENTER', 0, 340, 2, 2, 'center');
    drawText(oc, 'ESC = BACK', 0, 366, 2, 1, 'center');
  }

  function drawWait() {
    bg();
    drawText(oc, 'ROOM ' + U.code, 0, 130, 3, 4, 'center');
    const dots = '.'.repeat(1 + Math.floor(U.t * 2) % 3);
    drawText(oc, 'CONNECTING' + dots, 0, 210, 2, 11, 'center');
    drawText(oc, 'ESC = CANCEL', 0, 392, 2, 1, 'center');
  }

  /* ★ 双端确认: 我在自己画面上"看见敌方子弹压到我"的时刻, 只做记录不参与任何本地判定 */
  function trackHurt() {
    if (U.st !== 'play') return;
    const me = (U.side === 2) ? P2 : P;
    if (!me || !me.alive) return;
    const TOL = 8;
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      if (!b.who || b.who === me) continue;      // 只看敌人的子弹
      const lp = leadXY(b, Math.min(90, (U.delay || 60) * 0.8));
      if (lp.x > me.x - TOL && lp.x < me.x + PX + TOL &&
          lp.y > me.y - TOL && lp.y < me.y + PX + TOL) {
        U.hurtT = performance.now();
        return;
      }
    }
  }

  function drawPlay(now) {
    const s = pickSnap();
    if (s) applySnap(s);
    if (U.stall) drawText(oc, 'WAIT SERVER', 0, P_H / 2 - 4, 2, 13, 'center');
    // 只有"我这台坦克"才吃本地预测：房主是 P(绿), 加入者是 P2(红)
    if (s && U.pred.on) {
      const me = (U.side === 2) ? P2 : P;
      netMyTank = me;
      if (me && me.alive) {
        me.x = U.pred.x + U.pred.fx;
        me.y = U.pred.y + U.pred.fy;
        me.dir = U.pred.dir;
      }
    }
    // ★ 每帧记录"我屏幕上有没有子弹压到我" —— 双端确认的复核依据。
    trackHurt();
    if (s) {
      const dxk = Math.abs(P.x - _lx);
      if (_lx && dxk < 80) _mj = Math.max(_mj, dxk);
      _lx = P.x; _mj *= 0.997;
    }
    // 对手位置轻缓动(只影响绘制, 不参与任何判定): 对手没有本地预测, 完全靠插值,
    // 快照间隔一抖就显得"卡"; 这里补一层短缓动, 顺带把 ±1px 的取样噪声吃掉。
    if (s && U.pred.on) {
      if (!U.pv) U.pv = {};
      const foe = (U.side === 2) ? P : P2;
      const key = (U.side === 2) ? 1 : 2;
      const pv = U.pv[key];
      if (!pv || Math.abs(pv.x - foe.x) + Math.abs(pv.y - foe.y) > 40) {
        U.pv[key] = { x: foe.x, y: foe.y };     // 重生/大跳: 直接跟上, 不许滑
      } else {
        pv.x += (foe.x - pv.x) * 0.38;
        pv.y += (foe.y - pv.y) * 0.38;
        foe.x = pv.x; foe.y = pv.y;
      }
    }

    bg();
    oc.fillStyle = PAL[0]; oc.fillRect(0, 0, 432, 432);
    oc.fillStyle = PAL[1]; oc.fillRect(4, 4, 424, 424);

    if (grid) {
      tctx.globalCompositeOperation = 'destination-out';
      tctx.fillStyle = 'rgba(0,0,0,0.05)';
      tctx.fillRect(0, 0, trackCv.width, trackCv.height);
      tctx.globalCompositeOperation = 'source-over';

      let sx = 0, sy = 0;
      if (shakeT > 0) {
        const m = Math.ceil(4 * shakeT / 0.08);
        sx = Math.round((Math.random() * 2 - 1) * m);
        sy = Math.round((Math.random() * 2 - 1) * m);
      }
      oc.save();
      oc.translate(BX + sx, BY + sy);
      oc.drawImage(SPR.ground, 0, 0);
      oc.drawImage(trackCv, 0, 0);
      drawGrid(now);
      for (const p of PO) drawItem3(p);
      drawEntities(now);
      drawIce(P); drawIce(P2);
      drawMyBullets();
      oc.restore();
    }

    drawPanel();

    // 我方标识
    drawText610(oc, U.side === 1 ? 'P1' : 'P2', 448, 400, 2, U.side === 1 ? 2 : 8);
    if (HUD) {
      const myT = (U.side === 2 && P2) ? P2 : P;
      drawText(oc, 'X' + Math.round(myT.x) + ' Y' + Math.round(myT.y) + ' S' + U.side, 8, 394, 1, 10, 'left');
      drawText(oc, 'D' + Math.round(U.delay) + ' E' + Math.round((U.newestT - U.delay) - U.simT) + ' N' + U.buf.length, 8, 404, 1, 11, 'left');
      drawText(oc, 'R' + Math.round(U.rtt) + ' U' + Math.round(U.up) + ' F' + Math.round(U.fps) + ' B' + (U.mb ? U.mb.length : 0), 8, 414, 1, 8, 'left');
      const lt = U.buf.length ? U.buf[U.buf.length - 1].s : null;
      if (lt && lt.p) drawText(oc, 'dG' + Math.round(P.x) + ',' + Math.round(P.y) + ' dR' + Math.round(P2 ? P2.x : 0) + ',' + Math.round(P2 ? P2.y : 0), 8, 424, 1, 10, 'left');
    }
    // 我方标注
    if (U.oppOff) {
      drawText610(oc, 'RIVAL', 448, 424, 1, 8);
    }
  }

  function drawResult(now) {
    const s = U.buf.length ? U.buf[U.buf.length - 1].s : null;
    if (s) { if (U.sig !== s.g) { U.sig = s.g; setGridStr(s.g); } applySnap(s); }
    bg();
    const win = U.winner === U.side;
    const draw0 = U.winner === 0;
    if (win) {
      oc.globalAlpha = Math.floor(U.t * 6) % 2 === 0 ? 0.85 : 0.3;
      oc.fillStyle = PAL[4]; oc.fillRect(0, 0, OX, OY);
      oc.globalAlpha = 1;
      drawText(oc, 'YOU WIN', 0, 140, 5, 10, 'center');
    } else if (draw0) {
      drawText(oc, 'DRAW', 0, 140, 5, 4, 'center');
    } else {
      drawText(oc, 'YOU LOSE', 0, 140, 5, 8, 'center');
    }

    const items = ['REMATCH', 'MAIN MENU'];
    for (let i = 0; i < items.length; i++) {
      const on = U.idx === i;
      const y = 236 + i * 38;
      if (on && Math.floor(U.t * 3) % 2 === 0) drawText(oc, '>', 172, y, 3, 10, 'left');
      let label = items[i];
      if (i === 0 && U.meRem) label = 'WAITING RIVAL';
      drawText(oc, label, 0, y, 3, on ? 10 : 2, 'center');
    }
    if (U.peerRem && !U.meRem) drawText(oc, 'RIVAL WANTS A REMATCH', 0, 342, 2, 11, 'center');
    if (U.oppOff) drawText(oc, 'RIVAL DISCONNECTED', 0, 366, 2, 8, 'center');
    drawText(oc, 'ENTER TO SELECT', 0, 404, 2, 2, 'center');
  }

  /* ---------------- 生命周期 ---------------- */
  function open() {
    U.st = 'menu';
    U.idx = 0;
    U.err = '';
    U.code = '';
    U.input = '';
    U.keys = {};
    U.t = 0;
    G.mode = 'net';
  }

  function close() {
    closeWs();
    U.st = 'menu';
    U.buf.length = 0;
    U.keys = {};
    if (G.mode === 'net') G.mode = 'pve';
  }

  function exitToTitle() {
    closeWs();
    U.st = 'menu';
    U.buf.length = 0;
    U.over = false;
    U.idx = 0;
    U.err = '';
    U.oppOff = false;
    U.peerRem = false;
    U.meRem = false;
    if (G.mode === 'net') G.mode = 'pve';
    G.state = 'title';
    G.stateT = 0;
  }

  function update(dt) {
    U.t += dt;
    U.fps += ((1 / Math.max(dt, 0.0001)) - U.fps) * 0.05;   // 平滑后的实际帧率
    // 渲染时钟只前进：落后加速追、超前减速等帧，永不回退（最多短暂停顿）
    if (U.simT && U.newestT) {
      const target = U.newestT - U.delay;
      const err = target - U.simT;
      if (err > 1200) {
        U.simT = target;
      } else {
        // 带死区: |误差| < 40ms 时严格 1.0 倍速播放, 不做任何调速 —— 以前一直在 ±18% 里微调,
        // 移动速度就会忽快忽慢, 看起来像抽搐; 只有真的跑偏了才加减速追回来
        const corr = Math.abs(err) < 40 ? 0 : Math.max(-0.18, Math.min(0.18, err / 300));
        U.simT += dt * 1000 * (1 + corr);
      }
    } else if (U.simT) {
      U.simT += dt * 1000;
    }
    // 播放头已经贴到最新帧 = 缓冲不够, 立刻加余量(链路抖动时最有效)
    if (U.newestT && U.simT > U.newestT - TICK_MS_C * 1.5) {
      U.delay = Math.min(220, U.delay + 500 * dt);
    }
    predStep(dt);
    myBulletStep(dt);
    // 本地吃掉道具: 撞上就先藏起来(服务器 500ms 后才确认)
    if (U.st === 'play' && U.pred.on) {
      const me = (U.side === 2) ? P2 : P;
      if (me && me.alive) {
        if (!U.gone) U.gone = new Map();
        for (const p of PO) {
          if (me.x < p.x + 16 && me.x + 30 > p.x && me.y < p.y + 16 && me.y + 30 > p.y) {
            U.gone.set(Math.round(p.x) + ',' + Math.round(p.y), performance.now());
          }
        }
        if (U.gone.size > 12) U.gone.clear();
      }
    }
    // 联机模式下特效没人推进, 必须在这里老化, 否则爆炸/火花会永远留在原地
    for (let i = FX.length - 1; i >= 0; i--) {
      FX[i].age += dt;
      if (FX[i].age >= FX[i].dur) FX.splice(i, 1);
    }
    // 键盘持续状态 -> 输入发送
    sendInput();
    sendSync();
    // 每 1.5s 测一次往返延迟(自己的时钟, 不依赖对表)
    if (U.st === 'play' && performance.now() - (U.pingAt || 0) > 1500) {
      U.pingAt = performance.now();
      send({ k: 'ping', t: U.pingAt });
    }
    if (U.st === 'play') { traceSample(); updateParts(dt); }
  }

  // ---- 诊断: 记录每帧"实际画出来的坐标", 按 P 上传给服务器落盘 ----
  function traceSample() {
    if (!U.tr) return;
    if (!U.tr0) U.tr0 = performance.now();
    const o = U.pred;
    U.tr.push([
      Math.round(performance.now() - U.tr0),      // 0 相对时间
      Math.round(P.x * 10) / 10, Math.round(P.y * 10) / 10,      // 1,2 绿车画在哪
      Math.round((P2 ? P2.x : 0) * 10) / 10, Math.round((P2 ? P2.y : 0) * 10) / 10, // 3,4 红车画在哪
      Math.round(U.simT),                           // 5 渲染时间轴
      Math.round(U.delay),                          // 6 缓冲
      Math.round(o.sx * 10) / 10, Math.round(o.sy * 10) / 10,     // 7,8 我方服务器坐标
      Math.round(o.x * 10) / 10, Math.round(o.y * 10) / 10,       // 9,10 预测坐标
      Math.round(U.up || 0),                         // 11 上行延迟
      Math.round(U.rtt || 0), U.seq || 0,            // 12,13 RTT / 已发输入号
    ]);
    if (U.tr.length > 420) U.tr.shift();
  }

  function dumpTrace() {
    if (!U.tr || !U.tr.length) return;
    send({ k: 'dbg', side: U.side, d: U.tr.slice(-420) });
    U.tr = [];
    U.tr0 = 0;
  }

  function draw() {
    try { drawInner(); } catch (e) {
      oc.fillStyle = '#000'; oc.fillRect(0, 0, OX, OY);
      drawText(oc, 'ERR ' + String(e && e.message).slice(0, 32), 0, 110, 2, 8, 'center');
      drawText(oc, String(e && e.stack).slice(0, 34), 0, 140, 2, 4, 'center');
      drawText(oc, String(e && e.stack).slice(34, 68), 0, 164, 2, 4, 'center');
      blit();
    }
  }

  function drawInner() {
    const now = performance.now();
    lastDtR = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0;
    lastNow = now;
    if (shakeT > 0) shakeT -= lastDtR;
    detectNewFX();

    switch (U.st) {
      case 'menu': drawMenu(); break;
      case 'host': drawHost(); break;
      case 'join': drawJoin(); break;
      case 'wait': drawWait(); break;
      case 'play': drawPlay(now); break;
      case 'result': drawResult(now); break;
      default: drawMenu();
    }
    blit();

    if (U.over && U.st === 'play') {
      U.st = 'result';
      U.idx = 0;
    }
  }

  function key(e) {
    const k = e.key;
    U.keys[k] = true;
    U.order[k] = ++U.ord;
    sendInput();

    if (U.st === 'menu') {
      if (k === 'ArrowUp' || k === 'w' || k === 'W') { U.idx = (U.idx + opt.length - 1) % opt.length; U.err = ''; }
      else if (k === 'ArrowDown' || k === 's' || k === 'S') { U.idx = (U.idx + 1) % opt.length; U.err = ''; }
      else if (k === 'Enter') {
        U.err = '';
        if (U.idx === 0) {
          const ws = connect();
          if (ws) ws.onopen = () => send({ k: 'create' });
        } else {
          U.st = 'join';
          U.input = '';
        }
      } else if (k === 'Escape') {
        exitToTitle();
      }
      return;
    }

    if (U.st === 'join') {
      if (k === 'Escape') { U.input = ''; exitToTitle(); return; }
      if (k === 'Backspace') { U.input = U.input.slice(0, -1); return; }
      if (k === 'Enter') {
        if (U.input.length === 4) {
          U.st = 'wait';
          const ws = connect();
          if (ws) ws.onopen = () => send({ k: 'join', code: U.input });
        }
        return;
      }
      if (k.length === 1 && k >= '0' && k <= '9' && U.input.length < 4) U.input += k;
      return;
    }

    if (U.st === 'host' || U.st === 'wait') {
      if (k === 'Escape') { exitToTitle(); }
      return;
    }

    if (U.st === 'play') {
      if (k === 'p' || k === 'P') { dumpTrace(); return; }
      if (k === 'Escape') { send({ k: 'leave' }); exitToTitle(); }
      return;
    }

    if (U.st === 'result') {
      if (k === 'ArrowUp' || k === 'w' || k === 'W') U.idx = 0;
      else if (k === 'ArrowDown' || k === 's' || k === 'S') U.idx = 1;
      else if (k === 'Enter') {
        if (U.idx === 0) {
          send({ k: 'rematch' });
          U.meRem = true;
        } else {
          send({ k: 'leave' });
          exitToTitle();
        }
      }
      return;
    }
  }

  function keyup(e) {
    U.keys[e.key] = false;
    sendInput();
  }

  return { open, close, update, draw, key, keyup, lead: leadXY, delayMs: () => (U.delay || 60) };
})();