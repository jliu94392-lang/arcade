'use strict';
/* ============================================================
 * TANK 1V1 —— 静态页 + WebSocket 实时服务 (单进程)
 * 端口: PORT 或 8732
 * ============================================================ */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const sim = require('./sim');
const pk = require('./pk');

process.on('uncaughtException', (e) => { console.error('[uncaught]', e && e.stack || e); });
process.on('unhandledRejection', (e) => { console.error('[reject]', e); });

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8732);

/* --- 诊断采样日志: 超过 4MB 自动滚存为 _dbg.old.log, 防止无限增长 --- */
const DBG_PATH = path.join(__dirname, '_dbg.log');
const DBG_OLD = path.join(__dirname, '_dbg.old.log');
const DBG_MAX = 4 * 1024 * 1024;
let dbgSize = -1;
function dbgWrite(obj) {
  try {
    if (dbgSize < 0) { try { dbgSize = fs.statSync(DBG_PATH).size; } catch (e) { dbgSize = 0; } }
    const line = JSON.stringify(obj) + '\n';
    fs.appendFileSync(DBG_PATH, line);
    dbgSize += Buffer.byteLength(line);
    if (dbgSize > DBG_MAX) {
      try { fs.renameSync(DBG_PATH, DBG_OLD); } catch (e) {}
      dbgSize = 0;
    }
  } catch (e) {}
}
const TICK_MS = 1000 / 60;
const RECONNECT_MS = 10000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/* ---------------- 静态 ---------------- */
/* --- 把 html 里 "xx.js?v=xx" 的版本号替换成该文件真实修改时间(36进制) --- */
function stampHtml(text) {
  return text.replace(/(\b(?:src|href))="([^"?:]+)\?v=[^"]*"/g, (m, attr, rel) => {
    try {
      const st = fs.statSync(path.join(ROOT, rel.replace(/^\.\//, '')));
      return attr + '="' + rel + '?v=' + Math.floor(st.mtimeMs).toString(36) + '"';
    } catch (e) { return m; }
  });
}

const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/_rooms') {
    const list = [];
    for (const [code, room] of rooms) list.push({
      code,
      slots: room.slots.map(s => (s && s.ws ? 'on' : s && s.token ? 'off' : '-')),
      started: room.started,
      // 排障用: 有没有在推进 / 是否已结束 / 两车的权威坐标 / 当前收到的输入
      tk: room.state ? room.state.tick : null,
      over: room.state ? !!room.state.over : null,
      p1: room.state ? [room.state.tanks[1].x, room.state.tanks[1].y, room.state.tanks[1].alive ? 1 : 0] : null,
      p2: room.state ? [room.state.tanks[2].x, room.state.tanks[2].y, room.state.tanks[2].alive ? 1 : 0] : null,
      inp1: room.inputs ? room.inputs[1] : null,
      inp2: room.inputs ? room.inputs[2] : null,
    });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ pid: process.pid, uptime: Math.round(process.uptime()), rooms: list }));
    return;
  }
  if (p === '/_pk') {
    const code = new URL(req.url, 'http://x').searchParams.get('code') || '';
    const room = prooms.get(code);
    const H = room && room.hand;
    const dump = H ? {
      street: H.street, toAct: H.toAct, pending: H.pending, toMatch: H.toMatch,
      minRaise: H.minRaise, pot: H.pot, over: !!H.over, n: H.n,
      players: H.players.map((P, i) => ({ i, chips: P.chips, bet: P.bet, commit: P.commit, folded: !!P.folded, allin: !!P.allin })),
    } : null;
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ has: !!room, inHand: room && room.inHand, hand: dump }, null, 1));
    return;
  }
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, path.normalize(p).replace(/^(\.\.[\/\\])+/, ''));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    const ext = path.extname(file).toLowerCase();
    /* ★ 版本号自动生成: 把 index.html 里 js/css 的 ?v=xx 换成该文件真实的修改时间(36 进制)。
       以后改完代码不用手动升版本号, 也不会因为浏览器缓存看到旧代码。 */
    if (ext === '.html' || ext === '.htm') {
      buf = Buffer.from(stampHtml(buf.toString('utf8')), 'utf8');
    }
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(buf);
  });
});

/* ---------------- 房间 ---------------- */
const rooms = new Map();
const now = () => Date.now();

function newCode() {
  let c;
  do { c = String(1000 + Math.floor(Math.random() * 9000)); } while (rooms.has(c));
  return c;
}

function newToken() {
  return Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 8);
}

function send(ws, obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function roomState(room) {
  return {
    k: 'room',
    code: room.code,
    players: room.slots.map(s => (s && s.ws ? 1 : s && s.token ? 2 : 0)),
  };
}

/* 把服务器登记的"待复核命中"发给被击中一方(双端确认) */
function drainHchecks(room) {
  const q = room.state && room.state.hchecks;
  if (!q || !q.length) return;
  for (const h of q) {
    const vs = room.slots[h.foe - 1];
    if (vs && vs.ws && vs.ws.readyState === 1) {
      send(vs.ws, { k: 'hcheck', hid: h.hid, x: h.x, y: h.y, age: h.age });
    }
  }
  q.length = 0;
}

function broadcast(room, obj) {
  const s = JSON.stringify(obj);
  for (const slot of room.slots) {
    if (slot && slot.ws && slot.ws.readyState === 1) slot.ws.send(s);
  }
}

function startMatch(room) {
  room.state = sim.createState();
  room.inputs = { 1: {}, 2: {} };
  room.rematch = [false, false];
  room.started = true;
  room.finishAt = 0;
  broadcast(room, { k: 'start', sides: [1, 2] });
}

function endMatch(room, winner) {
  if (room.state && !room.state.over) {
    room.state.over = true;
    room.state.winner = winner;
  }
  room.finishAt = now();
  room.rematch = [false, false];
}

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.meta = { room: null, side: 0, token: null, alive: true, pk: null };

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw.toString()); } catch (e) { return; }
    if (!m || !m.k) return;
    if (pkHandle(ws, m)) return;

    /* --- 创建房间 --- */
    if (m.k === 'create') {
      const code = newCode();
      const room = { code, slots: [null, null], state: null, inputs: { 1: {}, 2: {} }, started: false, rematch: [false, false], finishAt: 0 };
      const token = newToken();
      room.slots[0] = { ws, token, off: false, offT: 0 };
      rooms.set(code, room);
      ws.meta = { room, side: 1, token, alive: true };
      send(ws, { k: 'created', code, side: 1, token });
      broadcast(room, roomState(room));
      return;
    }

    /* --- 加入 / 重连 --- */
    if (m.k === 'join') {
      const room = rooms.get(String(m.code || ''));
      if (!room) { send(ws, { k: 'err', msg: 'NO SUCH ROOM' }); return; }

      // 重连
      if (m.token) {
        const i = room.slots.findIndex(s => s && s.token === m.token);
        if (i >= 0) {
          const slot = room.slots[i];
          if (slot.ws && slot.ws.readyState === 1) { try { slot.ws.close(); } catch (e) {} }
          slot.ws = ws; slot.off = false; slot.offT = 0;
          ws.meta = { room, side: i + 1, token: slot.token, alive: true };
          send(ws, { k: 'rejoined', code: room.code, side: i + 1, token: slot.token });
          broadcast(room, roomState(room));
          room.forceG = 8;
          if (room.started && room.state) broadcast(room, sim.snapshot(room.state));
          return;
        }
      }

      // 新玩家
      // 房主(side1/绿车)已经不在的房间直接作废, 免得加入者被塞进 1 号位变成绿车
      if (room.started && !room.slots[0]) { send(ws, { k: 'err', msg: 'ROOM CLOSED' }); return; }
      const i = room.slots.findIndex(s => !s || (!s.ws && !s.token));
      const i2 = i >= 0 ? i : room.slots.findIndex(s => !s.ws);
      if (i2 < 0) { send(ws, { k: 'err', msg: 'ROOM FULL' }); return; }
      if (i2 === 1 && room.started) { send(ws, { k: 'err', msg: 'IN PROGRESS' }); return; }
      const token = newToken();
      room.slots[i2] = { ws, token, off: false, offT: 0 };
      ws.meta = { room, side: i2 + 1, token, alive: true };
      send(ws, { k: 'joined', code: room.code, side: i2 + 1, token });
      broadcast(room, roomState(room));
      room.forceG = 8;
      if (room.slots[0] && room.slots[1]) startMatch(room);
      return;
    }

    const meta = ws.meta;
    const room = meta.room;
    if (!room) return;

    /* --- 客户端诊断采样: 追加到 _dbg.log --- */
    if (m.k === 'ping') { send(ws, { k: 'pong', t: m.t }); return; }

    if (m.k === 'dbg') {
      dbgWrite({ t: Date.now(), side: m.side, d: m.d });
      return;
    }

    /* --- 输入 --- */
    if (m.k === 'i') {
      if (!room.started || !room.state) return;
      room.inputs[meta.side] = { d: m.d, f: !!m.f };
      if (room.state.tanks[meta.side]) room.state.tanks[meta.side].ackN = m.n || 0;
      return;
    }

    /* --- 位置同步: 客户端报它本地算出来的位置, 校验通过就采信 --- */
    if (m.k === 'sync') {
      if (!room.started || !room.state) return;
      sim.claimPosition(room.state, meta.side, m.x, m.y, m.d);
      return;
    }

    /* --- 命中上报: 客户端看见打中了, 服务器按其历史位置核对 --- */
    if (m.k === 'hit') {
      if (!room.started || !room.state) return;
      // 只登记, 询问由 tick 循环统一发出(服务器自己判到的命中走同一条队列)
      sim.claimHit(room.state, meta.side, m.x, m.y, m.lag);
      return;
    }

    /* --- 被击中一方的复核结果(双端确认) --- */
    if (m.k === 'hres') {
      if (!room.started || !room.state) return;
      sim.hitResult(room.state, m.hid, m.ok);
      return;
    }

    /* --- 再来一局 --- */
    if (m.k === 'rematch') {
      if (!room.started || !room.state || !room.state.over) return;
      room.rematch[meta.side - 1] = true;
      broadcast(room, { k: 'rematch', who: meta.side, ready: room.rematch });
      if (room.rematch[0] && room.rematch[1]) startMatch(room);
      return;
    }

    /* --- 回主菜单 --- */
    if (m.k === 'leave') {
      room.rematch = [false, false];
      broadcast(room, { k: 'left', who: meta.side });
      return;
    }
  });

  ws.on('close', () => {
    const pkm = ws.meta && ws.meta.pk;
    if (pkm && pkm.room){
      const room = pkm.room;
      const i = pkSeatOf(room, ws);
      if (i >= 0){
        room.seats[i].ws = null; room.seats[i].off = true; room.seats[i].offT = now();
        pkCast(room, { k: 'poff', i, off: room.seats.map(s => !!(s && s.off)) });
        if (room.hand && room.inHand && room.hand.players[i] && !room.hand.over){
          pkForceFold(room, i);
        }
        /* 掉线即视为弃牌, 把新状态同步出去, 否则客户端只看到"掉线"标签而弃牌标记没跟上 */
        pkCast(room, { k: 'pstate', folded: (room.hand && room.inHand) ? room.hand.players.map(P => !!P.folded) : [false, false, false, false], off: room.seats.map(s => !!(s && s.off)) });
        pkSyncHost(room);
      }
    }
    const meta = ws.meta;
    if (!meta || !meta.room) return;
    const room = meta.room;
    const slot = room.slots[meta.side - 1];
    if (!slot || slot.ws !== ws) return;
    slot.ws = null;
    slot.off = true;
    slot.offT = now();
    broadcast(room, { k: 'peer', side: meta.side, state: 'offline' });
  });

  ws.on('error', () => {});
});

/* ---------------- 主循环 ---------------- */
/* Windows 上 setInterval(33.3) 会被 15.6ms 的定时器粒度拖到 ~47ms(=21Hz)。
   改成 8ms 轮询 + 时间累加器, 保证真实 30 tick/s。 */
function tickRooms() {
  const t = now();
  for (const [code, room] of rooms) {
    // 掉线超时
    for (let i = 0; i < 2; i++) {
      const s = room.slots[i];
      if (s && s.off && t - s.offT > RECONNECT_MS) {
        if (room.started && room.state && !room.state.over) {
          endMatch(room, i === 0 ? 2 : 1);
          broadcast(room, { k: 'timeout', loser: i + 1, winner: i === 0 ? 2 : 1 });
        }
        room.slots[i] = null;
      }
    }
    if (!room.slots[0] && !room.slots[1]) { rooms.delete(code); continue; }
    if (!room.started || !room.state) continue;

    if (!room.state.over) {
      sim.step(room.state, room.inputs, TICK_MS / 1000);
      drainHchecks(room);
      // ★ 地图只在变化时发送(另外每 60 tick 补发一次做保底), 有人刚进/重连时强制带几帧。
      //   以前每帧都带 169 字符的地图, 占整个包的四成, 隧道被撑出 50~100ms 抖动 —— 就是"抽帧"的来源。
      const gNow = sim.gridString(room.state);
      const forceG = room.forceG > 0;
      if (forceG) room.forceG--;
      const needG = forceG || gNow !== room.gSig || room.state.tick % 60 === 0;
      if (needG) room.gSig = gNow;
      const snap = sim.snapshot(room.state, needG ? gNow : null);
      // 地图必须每帧都带: 之前为省带宽"只在变化时发送", 结果重开一局后客户端 grid 为 null,
      // 本地预测把墙当成空地 → 走进砖块/水里 → 再被服务端弹回来, 就是"抽搐 + 卡进水里"。
      // 169 字节 × 60Hz ≈ 10KB/s, 完全不值得为它冒这个风险。
      room.lastG = snap.g;
      room.lastSnap = snap;
      broadcast(room, snap);
      room.state.events = [];
    } else {
      if (!room.finishAt) room.finishAt = t;
      // 结束后不再推进, 但仍定期补发"已结束"快照。
      // 只发一次太脆: 客户端一旦错过那一条, 就会以为还在打, 继续在本地开一辆已经结束的车,
      // 越走越远最后被拉回(实测能偏 69px, 看起来就是"莫名回退")。
      room.overN = (room.overN || 0) + 1;
      if (room.lastSnap && room.overN % 10 === 0) broadcast(room, room.lastSnap);
    }
  }
}

let tickAcc = 0, lastTickAt = Date.now();
setInterval(() => {
  const tn = Date.now();
  let d = tn - lastTickAt;
  if (d < 0) d = 0;
  if (d > 400) d = 400;
  lastTickAt = tn;
  tickAcc += d;
  let guard = 0;
  while (tickAcc >= TICK_MS && guard < 4) { tickAcc -= TICK_MS; guard++; tickRooms(); }
  if (tickAcc > TICK_MS) tickAcc = 0;
}, 8);

// 保活
setInterval(() => {
  wss.clients.forEach(ws => { try { ws.ping(); } catch (e) {} });
}, 20000);

/* ============================================================
 * 德州扑克 2-4 人联机
 * 客户端 -> 服务端: pc 创建 / pj 加入 / pre 重连 / ps 开下一手 / pa 行动 / pl 离开
 * 服务端 -> 客户端: pcc pjoin preok proom phs pa ps pw poff pon pleft perr pseat
 * ============================================================ */
const prooms = new Map();
const PK_OFF_MS = 30000;
const PK_TURN_MS = 30000;

function pkCode(){
  let c;
  do { c = String(1000 + Math.floor(Math.random() * 9000)); } while (prooms.has(c));
  return c;
}

function pkCast(room, obj){
  const s = JSON.stringify(obj);
  for (const sl of room.seats){
    if (sl && sl.ws && sl.ws.readyState === 1){ try { sl.ws.send(s); } catch (e) {} }
  }
}

function pkSeatOf(room, ws){
  return room ? room.seats.findIndex(s => s && s.ws === ws) : -1;
}

/* 把有人的座位压到 0..n-1，并把新座位号下发 */
function pkCompact(room){
  const map = {}, live = [];
  room.seats.forEach((s, i) => { if (s){ map[i] = live.length; live.push(s); } });
  room.seats = live.concat([null, null, null, null]).slice(0, 4);
  live.forEach((s, i) => {
    if (s && s.ws) send(s.ws, { k: 'pseat', seat: i, n: live.length });
    if (s) s.ws && (s.ws.meta.pk = { room, seat: i });
  });
  /* 庄家按钮跟着人走: 否则座位压缩后 D 标识会落到别人头上 */
  room.btnSeat = (room.btnSeat != null && map[room.btnSeat] !== undefined) ? map[room.btnSeat] : 0;
  pkSyncHost(room);
  return live.length;
}

/* 房主 = 第一个在线玩家; 房主掉线后自动移交, 不然其他人只能干等 */
function pkHost(room){
  return room.seats.findIndex(s => s && s.ws && s.ws.readyState === 1);
}

/* 弃牌状态统一从牌局引擎取: 座位上没有 folded 字段, 之前拿 off 当 folded 会把人误标成弃牌 */
function pkFoldArr(room){
  if (room.hand && room.inHand) return room.hand.players.map(P => !!P.folded);
  return [false, false, false, false];
}

function pkSyncHost(room){
  const h = pkHost(room);
  if (room.host !== h){ room.host = h; pkCast(room, { k: 'phost', i: h, n: room.seats.filter(Boolean).length }); }
}

function pkStartHand(room){
  /* 破产自动补码，否则 0 筹码玩家永远无法行动会把牌桌卡死 */
  for (const s of room.seats) if (s && s.chips <= 0) s.chips = pk.START_CHIPS;
  const n = pkCompact(room);
  if (n < 2){ pkCast(room, { k: 'perr', msg: 'NEED 2 PLAYERS' }); return; }
  const btnSeat = (room.btnSeat != null && room.btnSeat < n) ? room.btnSeat : 0;
  room.hand = pk.newHand(n, room.seats.slice(0, n).map(s => s.chips), btnSeat);
  room.inHand = true;
  room.turnAt = now();
  for (let i = 0; i < 4; i++) if (room.seats[i]) room.seats[i].auto = false;
  const H = room.hand;
  const chips = H.players.map(P => P.chips);
  const bets = H.players.map(P => P.bet);
  const autoArr = room.seats.map(s => !!(s && s.auto));
  for (let i = 0; i < n; i++){
    const sl = room.seats[i];
    if (!sl || !sl.ws) continue;
    send(sl.ws, {
      k: 'phs', n, button: btnSeat, hole: H.players[i].hole,
      chips, bets, pot: pk.livePot(H), toAct: H.toAct, seat: i,
      street: H.street, auto: autoArr, folded: H.players.map(P => !!P.folded),
    });
  }
  pkCast(room, { k: 'proom', n, inHand: true });
}

function pkEndHand(room){
  const H = room.hand;
  const chips = H.players.map(P => P.chips);
  chips.forEach((c, i) => { if (room.seats[i]) room.seats[i].chips = c; });
  pkCast(room, { k: 'pw', chips, pots: H.result.pots, hands: H.result.hands, pot: pk.livePot(H) });
  room.inHand = false;
  room.btnSeat = ((room.btnSeat || 0) + 1) % 4;
  for (let i = 0; i < 4; i++) if (room.seats[i]) room.seats[i].auto = false;
  pkCast(room, { k: 'proom', n: room.seats.filter(Boolean).length, inHand: false });
  /* 牌局进行中不压缩座位, 否则 hand.players 的索引会和重排后的座位错开;
     一手结束后再压缩, 这里补一次 */
  pkCompact(room);
}

/* 掉线/离房导致的强制弃牌: 必须走完整的推进逻辑,
   否则只剩一个人时牌局不会结算, 行动权还会停在已弃牌的座位上卡 30 秒 */
function pkForceFold(room, seat){
  const H = room.hand;
  if (!H || !room.inHand || H.over) return;
  const P = H.players[seat];
  if (!P || P.folded) return;
  P.folded = true;
  H.pending = Math.max(0, H.pending - 1);
  const r = pk.advance(H);
  room.turnAt = now();
  pkCast(room, {
    k: 'pa', i: seat, amt: P.bet, act: 'f', pot: pk.livePot(H),
    toAct: H.over ? -1 : H.toAct, chips: H.players.map(x => x.chips),
    folded: H.players.map(x => !!x.folded), auto: room.seats.map(s => !!(s && s.auto)),
  });
  if (r === 'street' && !H.over){
    pkCast(room, {
      k: 'ps', board: H.board, pot: pk.livePot(H), toAct: H.toAct,
      chips: H.players.map(x => x.chips), street: H.street,
      folded: H.players.map(x => !!x.folded), auto: room.seats.map(s => !!(s && s.auto)),
    });
  }
  if (H.over) pkEndHand(room);
}

function pkDoAct(room, seat, a, n, isAuto){
  const H = room.hand;
  if (!H || H.over) return;
  /* 保险：若行动权落在已 all-in / 已弃牌的座位上，顺延到下一个可行动者，避免死锁 */
  const cur = H.players[H.toAct];
  if (cur && (cur.folded || cur.allin)){
    let nx = -1;
    for (let k = 1; k <= H.n; k++){
      const c = (H.toAct + k) % H.n, P = H.players[c];
      if (!P.folded && !P.allin){ nx = c; break; }
    }
    if (nx < 0){ pk.runOut(H); pkEndHand(room); return; }
    H.toAct = nx;
    pkCast(room, { k: 'pa', i: -1, amt: 0, act: '-', pot: pk.livePot(H), toAct: H.toAct, chips: H.players.map(P => P.chips), folded: H.players.map(P => !!P.folded), auto: room.seats.map(s => !!(s && s.auto)) });
  }
  if (H.toAct !== seat) return;
  if (H.players[seat].folded || H.players[seat].allin) return;
  if (room.seats[seat]) room.seats[seat].auto = !!isAuto;
  const r = pk.applyAction(H, seat, a, n);
  room.turnAt = now();
  pkCast(room, {
    k: 'pa', i: seat, amt: H.players[seat].bet, act: a,
    pot: pk.livePot(H), toAct: H.over ? -1 : H.toAct,
    chips: H.players.map(P => P.chips),
    folded: H.players.map(P => !!P.folded),
    auto: room.seats.map(s => !!(s && s.auto)),
  });
  if (r === 'street' && !H.over){
    pkCast(room, {
      k: 'ps', board: H.board, pot: pk.livePot(H), toAct: H.toAct,
      chips: H.players.map(P => P.chips), street: H.street,
      folded: H.players.map(P => !!P.folded),
      auto: room.seats.map(s => !!(s && s.auto)),
    });
  }
  if (H.over) pkEndHand(room);
}

function pkHandle(ws, m){
  const k = m.k;

  /* 创建 / 加入 / 重连 */
  if (k === 'pc' || k === 'pj' || k === 'pre'){
    let room = null;
    if (k === 'pre'){
      room = prooms.get(String(m.code || ''));
      if (!room){ send(ws, { k: 'perr', msg: 'ROOM GONE' }); return true; }
      const i = room.seats.findIndex(s => s && s.token === m.token);
      if (i < 0){ send(ws, { k: 'perr', msg: 'SEAT GONE' }); return true; }
      const sl = room.seats[i];
      if (sl.ws && sl.ws.readyState === 1){ try { sl.ws.close(); } catch (e) {} }
      sl.ws = ws; sl.off = false; sl.offT = 0;
      ws.meta.pk = { room, seat: i };
      const H = room.hand;
      const hand = (H && room.inHand) ? {
        n: H.n, button: (room.btnSeat != null ? room.btnSeat : H.button),
        board: H.board.slice(), bet: H.players.map(P => P.bet),
        chips: H.players.map(P => P.chips), toAct: H.over ? -1 : H.toAct, hole: H.players[i].hole.slice(),
        /* 重连要把整桌状态一起恢复, 只给底牌会让街道/底池/弃牌/托管显示错乱 */
        street: H.street, potNow: pk.livePot(H), over: !!H.over,
        folded: H.players.map(P => !!P.folded),
        auto: room.seats.map(s => !!(s && s.auto)),
        off: room.seats.map(s => !!(s && s.off)),
      } : null;
      send(ws, { k: 'preok', seat: i, token: sl.token, code: room.code, snap: { hand, chips: room.seats.map(s => s ? s.chips : 0) } });
      pkCast(room, { k: 'pon', i, off: room.seats.map(s => !!(s && s.off)), folded: pkFoldArr(room), auto: room.seats.map(s => !!(s && s.auto)) });
      pkCast(room, { k: 'proom', n: room.seats.filter(Boolean).length, inHand: room.inHand });
      pkSyncHost(room);
      return true;
    }

    if (k === 'pj'){
      room = prooms.get(String(m.code || ''));
      if (!room){ send(ws, { k: 'perr', msg: 'NO SUCH ROOM' }); return true; }
    } else {
      const code = pkCode();
      room = { code, seats: [null, null, null, null], hand: null, inHand: false, btnSeat: 0, host: -1, turnAt: 0 };
      prooms.set(code, room);
    }

    const slot = room.seats.findIndex(s => !s);
    if (slot < 0){ send(ws, { k: 'perr', msg: 'ROOM FULL' }); return true; }
    if (room.inHand && k === 'pj'){ send(ws, { k: 'perr', msg: 'IN PROGRESS' }); return true; }

    const token = newToken();
    room.seats[slot] = { ws, token, off: false, offT: 0, chips: pk.START_CHIPS };
    ws.meta.pk = { room, seat: slot };
    if (k === 'pc') send(ws, { k: 'pcc', code: room.code, seat: slot, token });
    else send(ws, { k: 'pjoin', code: room.code, seat: slot, token, n: room.seats.filter(Boolean).length });
    pkCast(room, { k: 'proom', n: room.seats.filter(Boolean).length, inHand: room.inHand });
    pkSyncHost(room);
    return true;
  }

  /* 以下需要已在房间里 */
  const meta = ws.meta.pk;
  if (!meta || !meta.room) return false;
  const room = meta.room;
  const seat = pkSeatOf(room, ws);
  if (seat < 0) return false;

  if (k === 'ps'){
    /* 房主可能已掉线/离房, 认"当前第一个在线玩家", 不再死认座位 0 */
    if (seat !== pkHost(room) || room.inHand) return true;
    pkStartHand(room);
    return true;
  }

  if (k === 'pa'){
    pkDoAct(room, seat, m.a === 'f' ? 'f' : m.a === 'c' ? 'c' : 'r', m.n);
    return true;
  }

  if (k === 'pl'){
    room.seats[seat] = null;
    ws.meta.pk = null;
    if (room.hand && room.inHand && room.hand.players[seat]){
      pkForceFold(room, seat);
    }
    pkCast(room, { k: 'pleft', n: room.seats.filter(Boolean).length, inHand: room.inHand, folded: pkFoldArr(room), off: room.seats.map(s => !!(s && s.off)) });
    if (!room.inHand) pkCompact(room);   // 局中保留空位, 保证 hand.players 索引与座位一致
    else pkSyncHost(room);
    pkCast(room, { k: 'proom', n: room.seats.filter(Boolean).length, inHand: room.inHand });
    if (!room.seats[0] && !room.seats[1] && !room.seats[2] && !room.seats[3]) prooms.delete(room.code);
    return true;
  }

  return false;
}

/* 扑克：掉线超时移除 + 行动超时托管 + 空房回收 */
setInterval(() => {
  const t = now();
  for (const [code, room] of prooms){
    for (let i = 0; i < 4; i++){
      const s = room.seats[i];
      if (s && s.off && t - s.offT > PK_OFF_MS){
        room.seats[i] = null;
        pkForceFold(room, i);
        pkCast(room, { k: 'pleft', n: room.seats.filter(Boolean).length, inHand: room.inHand, off: room.seats.map(x => !!(x && x.off)), folded: pkFoldArr(room) });
        if (!room.inHand) pkCompact(room);
      }
    }
    if (!room.seats.some(Boolean)){ prooms.delete(code); continue; }
    if (room.inHand && room.hand && !room.hand.over && t - room.turnAt > PK_TURN_MS){
      const H = room.hand;
      const me = H.toAct;
      const need = H.toMatch - H.players[me].bet;
      pkDoAct(room, me, need > 0 ? 'f' : 'c', 0, true);
    }
    pkSyncHost(room);
  }
}, 1000);

server.listen(PORT, () => {
  console.log('[tank1v1] http://127.0.0.1:' + PORT + '/');
});