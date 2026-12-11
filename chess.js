/* CHESS —— 国际象棋 · 像素风
   规则: 自研走法生成(易位/吃过路兵/升变/将军/将死/逼和)
   AI : 三档(随机捕获优先 / 一步贪心 / alpha-beta 三层)
   画风: 暖木棋盘 + 双色像素棋子(12x12 点阵 ×3) */
(function(){
  'use strict';
  const win = typeof window !== 'undefined' ? window : global;
  const doc = typeof document !== 'undefined' ? document : { getElementById(){ return null; }, createElement(){ return { getContext(){ return { fillRect(){} }; }, style:{} }; } };

  const OX_ = 530, OY_ = 440;

  // 版面: 棋盘 8x52 靠左, 右侧竖栏
  const BX = 16, BY = 10, CL = 52, SX = 440;
  // 暖木配色
  const WOOD_L = '#e8d3ad', WOOD_D = '#a06a3c', WOOD_EDGE = '#4a2f1a', WOOD_HI = '#f7e7c8';
  const C_SEL = '#3ce0ff';
  const C_LAST = 'rgba(255,220,120,.20)';
  const C_LEGAL = 'rgba(20,60,40,.45)';
  // 调色板下标(arcade.js 的 16 色)
  const T_DIM = 3, T_WHITE = 4, T_BROWN = 6, T_RED = 8, T_ORANGE = 9, T_YELLOW = 10, T_BLUE = 15;

  // ==================== 规则引擎 ====================
  function startBoard(){
    const b = new Array(64).fill('');
    const back = ['r','n','b','q','k','b','n','r'];
    for (let c = 0; c < 8; c++){
      b[c] = back[c];
      b[8 + c] = 'p';
      b[48 + c] = 'P';
      b[56 + c] = back[c].toUpperCase();
    }
    return b;
  }
  function newGame(){
    return { b: startBoard(), turn: 'w', cast: { K: true, Q: true, k: true, q: true }, ep: -1, half: 0, full: 1 };
  }
  const isW = p => p >= 'A' && p <= 'Z';
  const own = (p, side) => !!p && (side === 'w' ? isW(p) : !isW(p));
  const foe = (p, side) => !!p && (side === 'w' ? !isW(p) : isW(p));
  const rc = i => [i >> 3, i & 7];
  const idx = (r, c) => r * 8 + c;
  const onB = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;

  const N_DIR = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
  const B_DIR = [[-1,-1],[-1,1],[1,-1],[1,1]];
  const R_DIR = [[-1,0],[1,0],[0,-1],[0,1]];

  function attacked(st, sq, side){
    const b = st.b, r = sq >> 3, c = sq & 7;
    const pr = side === 'w' ? r + 1 : r - 1;
    for (const dc of [-1, 1]){
      if (onB(pr, c + dc)){
        const p = b[idx(pr, c + dc)];
        if (p && p.toLowerCase() === 'p' && own(p, side)) return true;
      }
    }
    for (const d of N_DIR){
      const rr = r + d[0], cc = c + d[1];
      if (onB(rr, cc)){
        const p = b[idx(rr, cc)];
        if (p && p.toLowerCase() === 'n' && own(p, side)) return true;
      }
    }
    for (const d of B_DIR.concat(R_DIR)){
      const diag = Math.abs(d[0]) === Math.abs(d[1]);
      for (let k = 1; k < 8; k++){
        const rr = r + d[0] * k, cc = c + d[1] * k;
        if (!onB(rr, cc)) break;
        const p = b[idx(rr, cc)];
        if (!p) continue;
        if (own(p, side)){
          const t = p.toLowerCase();
          if (t === 'q' || (diag && t === 'b') || (!diag && t === 'r')) return true;
          if (k === 1 && t === 'k') return true;
        }
        break;
      }
    }
    return false;
  }
  function kingSq(st, side){
    const k = side === 'w' ? 'K' : 'k';
    for (let i = 0; i < 64; i++) if (st.b[i] === k) return i;
    return -1;
  }
  function inCheck(st, side){
    const ks = kingSq(st, side);
    return ks >= 0 && attacked(st, ks, side === 'w' ? 'b' : 'w');
  }

  function pushPawn(st, from, r, c, side, out){
    const nr = side === 'w' ? r - 1 : r + 1;
    if (!onB(nr, c)) return;
    const to = idx(nr, c);
    const last = side === 'w' ? 0 : 7;
    if (!st.b[to]){
      if (nr === last){ for (const p of ['q','r','b','n']) out.push({ from, to, promo: p }); }
      else out.push({ from, to });
    }
    for (const dc of [-1, 1]){
      if (!onB(nr, c + dc)) continue;
      const t = idx(nr, c + dc);
      if (foe(st.b[t], side) || t === st.ep){
        const isEp = (t === st.ep) && !st.b[t];
        if (nr === last){
          for (const p of ['q','r','b','n']) out.push({ from, to: t, promo: p, ep: isEp });
        } else out.push({ from, to: t, ep: isEp });
      }
    }
  }

  function genPseudo(st, side){
    const out = [], b = st.b;
    for (let i = 0; i < 64; i++){
      const p = b[i];
      if (!own(p, side)) continue;
      const t = p.toLowerCase(), r = i >> 3, c = i & 7;
      if (t === 'p'){
        pushPawn(st, i, r, c, side, out);
        const startRank = side === 'w' ? 6 : 1;
        const nr = side === 'w' ? r - 1 : r + 1, nr2 = side === 'w' ? r - 2 : r + 2;
        if (r === startRank && !b[idx(nr, c)] && !b[idx(nr2, c)]) out.push({ from: i, to: idx(nr2, c) });
        continue;
      }
      if (t === 'n'){
        for (const d of N_DIR){
          const rr = r + d[0], cc = c + d[1];
          if (!onB(rr, cc)) continue;
          if (!own(b[idx(rr, cc)], side)) out.push({ from: i, to: idx(rr, cc) });
        }
        continue;
      }
      if (t === 'k'){
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++){
          if (!dr && !dc) continue;
          const rr = r + dr, cc = c + dc;
          if (!onB(rr, cc)) continue;
          if (!own(b[idx(rr, cc)], side)) out.push({ from: i, to: idx(rr, cc) });
        }
        const home = side === 'w' ? 56 : 0;
        if (i === home + 4 && !inCheck(st, side)){
          const other = side === 'w' ? 'b' : 'w';
          const rook = side === 'w' ? 'R' : 'r';
          const kSide = side === 'w' ? st.cast.K : st.cast.k;
          const qSide = side === 'w' ? st.cast.Q : st.cast.q;
          if (kSide && b[home + 7] === rook && !b[home + 5] && !b[home + 6] &&
              !attacked(st, home + 5, other) && !attacked(st, home + 6, other))
            out.push({ from: i, to: home + 6, castle: 'K' });
          if (qSide && b[home] === rook && !b[home + 1] && !b[home + 2] && !b[home + 3] &&
              !attacked(st, home + 3, other) && !attacked(st, home + 2, other))
            out.push({ from: i, to: home + 2, castle: 'Q' });
        }
        continue;
      }
      const dirs = t === 'b' ? B_DIR : t === 'r' ? R_DIR : B_DIR.concat(R_DIR);
      for (const d of dirs){
        for (let k = 1; k < 8; k++){
          const rr = r + d[0] * k, cc = c + d[1] * k;
          if (!onB(rr, cc)) break;
          const q = b[idx(rr, cc)];
          if (own(q, side)) break;
          out.push({ from: i, to: idx(rr, cc) });
          if (q) break;
        }
      }
    }
    return out;
  }

  function apply(st, m){
    const b = st.b.slice();
    const side = st.turn;
    const p = b[m.from];
    const t = p.toLowerCase();
    b[m.to] = m.promo ? (side === 'w' ? m.promo.toUpperCase() : m.promo) : p;
    b[m.from] = '';
    if (m.ep) b[side === 'w' ? m.to + 8 : m.to - 8] = '';
    if (m.castle){
      if (m.castle === 'K'){ b[m.to + 1] = b[m.to - 1]; b[m.to - 1] = ''; }
      else { b[m.to - 2] = b[m.to + 1]; b[m.to + 1] = ''; }
    }
    const cast = { K: st.cast.K, Q: st.cast.Q, k: st.cast.k, q: st.cast.q };
    if (t === 'k'){ if (side === 'w'){ cast.K = cast.Q = false; } else { cast.k = cast.q = false; } }
    if (t === 'r'){
      if (m.from === 63) cast.K = false;
      if (m.from === 56) cast.Q = false;
      if (m.from === 7) cast.k = false;
      if (m.from === 0) cast.q = false;
    }
    if (m.to === 63) cast.K = false;
    if (m.to === 56) cast.Q = false;
    if (m.to === 7) cast.k = false;
    if (m.to === 0) cast.q = false;
    let ep = -1;
    if (t === 'p' && Math.abs(m.to - m.from) === 16) ep = (m.from + m.to) >> 1;
    return { b, turn: side === 'w' ? 'b' : 'w', cast, ep,
      half: (t === 'p' || st.b[m.to]) ? 0 : st.half + 1,
      full: side === 'b' ? st.full + 1 : st.full };
  }

  function legalMoves(st){
    const side = st.turn, out = [];
    for (const m of genPseudo(st, side)){
      const nx = apply(st, m);
      nx.turn = side;
      if (!inCheck(nx, side)) out.push(m);
    }
    return out;
  }

  // ==================== AI ====================
  const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  const CENTER = [
    0,1,2,3,3,2,1,0,
    1,2,3,4,4,3,2,1,
    2,3,4,5,5,4,3,2,
    3,4,5,6,6,5,4,3,
    3,4,5,6,6,5,4,3,
    2,3,4,5,5,4,3,2,
    1,2,3,4,4,3,2,1,
    0,1,2,3,3,2,1,0];

  function evaluate(st){
    let s = 0;
    for (let i = 0; i < 64; i++){
      const p = st.b[i];
      if (!p) continue;
      const t = p.toLowerCase(), r = i >> 3, c = i & 7;
      let v = VAL[t];
      const rel = isW(p) ? i : (7 - r) * 8 + c;
      if (t === 'p'){
        v += (isW(p) ? (6 - r) : (r - 1)) * 7;
        v += CENTER[rel] * 2;
      } else if (t === 'n' || t === 'b') v += CENTER[rel] * 3;
      s += isW(p) ? v : -v;
    }
    return s;
  }

  function orderMoves(st, moves){
    return moves.slice().sort((a, b) => {
      const va = st.b[a.to] ? VAL[st.b[a.to].toLowerCase()] : 0;
      const vb = st.b[b.to] ? VAL[st.b[b.to].toLowerCase()] : 0;
      return vb - va;
    });
  }

  function negamax(st, depth, alpha, beta){
    if (depth <= 0) return evaluate(st) * (st.turn === 'w' ? 1 : -1);
    const moves = legalMoves(st);
    if (!moves.length) return inCheck(st, st.turn) ? -90000 - depth * 100 : 0;
    let best = -Infinity;
    for (const m of orderMoves(st, moves)){
      const v = -negamax(apply(st, m), depth - 1, -beta, -alpha);
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  function pickMove(st, level){
    const moves = legalMoves(st);
    if (!moves.length) return null;
    if (level === 0){
      const caps = moves.filter(m => st.b[m.to] || m.ep);
      const pool = (caps.length && Math.random() < 0.6) ? caps : moves;
      return pool[(Math.random() * pool.length) | 0];
    }
    if (level === 1){
      let best = -Infinity, pick = null;
      for (const m of moves){
        const nx = apply(st, m);
        let v = evaluate(nx) * (st.turn === 'w' ? 1 : -1);
        if (inCheck(nx, nx.turn)) v += 40;
        if (v > best){ best = v; pick = m; }
      }
      return pick;
    }
    let best = -Infinity, pick = null;
    for (const m of orderMoves(st, moves)){
      const v = -negamax(apply(st, m), 2, -Infinity, Infinity);
      if (v > best || (v === best && Math.random() < 0.3)){ best = v; pick = m; }
    }
    return pick || moves[0];
  }

  // ==================== 记谱 ====================
  const FILES = 'abcdefgh';
  const sqName = i => FILES[i & 7] + (8 - (i >> 3));

  function san(st, m){
    const p = st.b[m.from], t = p.toLowerCase();
    if (m.castle) return m.castle === 'K' ? 'O-O' : 'O-O-O';
    const cap = !!st.b[m.to] || m.ep;
    let s = '';
    if (t !== 'p'){
      s += t.toUpperCase();
      const same = genPseudo(st, st.turn).filter(x => x.to === m.to && x.from !== m.from && st.b[x.from] === p);
      if (same.length) s += sqName(m.from)[0];
    } else if (cap) s += sqName(m.from)[0];
    if (cap) s += 'x';
    s += sqName(m.to);
    if (m.promo) s += '=' + m.promo.toUpperCase();
    const nx = apply(st, m);
    if (inCheck(nx, nx.turn)) s += legalMoves(nx).length ? '+' : '#';
    return s;
  }

  function captured(st){
    const full = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    const now = { w: { p:0,n:0,b:0,r:0,q:0 }, b: { p:0,n:0,b:0,r:0,q:0 } };
    for (const p of st.b){
      if (!p) continue;
      const s = isW(p) ? 'w' : 'b';
      const t = p.toLowerCase();
      if (now[s][t] != null) now[s][t]++;
    }
    const res = { w: [], b: [] };
    for (const s of ['w','b']) for (const k of ['q','r','b','n','p']){
      const miss = full[k] - now[s][k];
      for (let i = 0; i < miss; i++) res[s].push(k);
    }
    return res;
  }

  // ==================== 像素棋子(24x24 剪影 + 5 阶明暗) ====================
  const PG = 24;                       // 剪影网格
  const KN_ROWS = [
    [[10,12]], [[9,13]], [[8,14]], [[7,15]], [[6,16]], [[5,17]], [[4,18]], [[3,18]],
    [[2,19]], [[2,19]], [[2,4],[6,19]], [[2,4],[7,20]], [[2,5],[7,20]], [[3,6],[7,20]],
    [[4,20]], [[5,20]], [[5,20]], [[6,19]], [[4,20]], [[3,21]],
    [[2,22]], [[2,22]], [[2,22]], [[2,22]],
  ];

  function shapeMask(type){
    const m = [];
    for (let y = 0; y < PG; y++) m.push(new Array(PG).fill(false));
    const set = (x, y) => { if (x >= 0 && y >= 0 && x < PG && y < PG) m[y][x] = true; };
    const box = (x0, y0, x1, y1) => {
      for (let y = Math.round(y0); y < Math.round(y1); y++)
        for (let x = Math.round(x0); x < Math.round(x1); x++) set(x, y);
    };
    const disc = (cx, cy, r) => {
      for (let y = 0; y < PG; y++) for (let x = 0; x < PG; x++){
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r * r) m[y][x] = true;
      }
    };
    const trap = (y0, y1, w0, w1) => {
      for (let y = Math.round(y0); y < Math.round(y1); y++){
        const tt = (y - y0) / Math.max(1, (y1 - y0 - 1));
        const w = w0 + (w1 - w0) * tt, x0 = 12 - w / 2, x1 = 12 + w / 2;
        for (let x = Math.round(x0); x < Math.round(x1); x++) set(x, y);
      }
    };
    if (type === 'P'){
      disc(12, 8, 4.2);
      trap(12, 19, 5, 11);
      box(4, 19, 20, 23);
    } else if (type === 'R'){
      for (const cx of [5, 9.5, 14, 18.5]) box(cx - 1.5, 1, cx + 1.5, 8);
      box(3, 7, 21, 17);
      box(6, 17, 18, 20);
      box(3, 20, 21, 23);
    } else if (type === 'N'){
      for (let y = 0; y < PG; y++) for (const s of (KN_ROWS[y] || [])) for (let x = s[0]; x <= s[1]; x++) set(x, y);
    } else if (type === 'B'){
      disc(12, 3.6, 2.1);
      trap(5, 13, 4, 9);
      disc(12, 13, 4.5);
      box(8, 15, 16, 18);
      box(7, 18, 17, 20);
      box(3, 20, 21, 23);
    } else if (type === 'Q'){
      for (const cx of [4.5, 8.5, 12, 15.5, 19.5]) box(cx - 1, 1, cx + 1, 6);
      box(4, 5, 20, 9);
      trap(8, 17, 11, 6);
      box(7, 17, 17, 20);
      box(3, 20, 21, 23);
    } else {
      box(10.6, 0, 13.4, 7);
      box(8, 2, 16, 4.6);
      trap(7, 15, 12, 7);
      box(7, 15, 17, 19);
      box(3, 19, 21, 23);
    }
    return m;
  }
  let oc = null, AC = null;
  const spriteCache = {};

  const U = {
    screen: 'menu',
    level: 1,
    menuIdx: 1,
    hasSave: false,
    st: null,
    cur: 52,
    sel: -1,
    moves: [],
    log: [],
    lastMove: null,
    hist: [],
    result: '',
    promote: null,
    promoteIdx: 0,
    thinking: 0,
    flash: 0,
    notice: '',
  };

  function pieceCanvas(p, sc){
    const key = p + '|' + sc;
    if (spriteCache[key]) return spriteCache[key];
    const grid = shapeMask(p.toUpperCase());
    const N = PG, S = N + 1;
    const cv = doc.createElement('canvas');
    cv.width = S * sc; cv.height = S * sc;
    const g = cv.getContext('2d');
    const white = isW(p);
    // 5 阶明暗: 高光 / 亮 / 主 / 暗 / 最暗(转面)
    const TONE = white
      ? ['#fffdf4', '#f8efdc', '#ecdcbd', '#c9ab80', '#9a7a52']
      : ['#7d89a8', '#57617e', '#3d465e', '#262d3f', '#131822'];
    const EDGE = white ? '#3a2a19' : '#05070c';
    const on = (x, y) => x >= 0 && y >= 0 && x < N && y < N && grid[y][x];
    const fill = [], wall = [];
    for (let y = 0; y < S; y++){ fill.push(new Array(S).fill(false)); wall.push(new Array(S).fill(false)); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (on(x, y)) fill[y][x] = true;
    // 向右下挤出 1px 侧壁 -> 棋子有厚度
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++){
      if (!on(x, y)) continue;
      if (!on(x + 1, y)) { fill[y][x + 1] = true; wall[y][x + 1] = true; }
      if (!on(x, y + 1)) { fill[y + 1][x] = true; wall[y + 1][x] = true; }
      if (!on(x + 1, y) && !on(x, y + 1)) { fill[y + 1][x + 1] = true; wall[y + 1][x + 1] = true; }
    }
    const solid = (x, y) => x >= 0 && y >= 0 && x < S && y < S && fill[y][x];
    const bod = (x, y) => solid(x, y) && !(x >= 0 && y >= 0 && x < S && y < S && wall[y][x]);
    const px = (x, y, col) => { g.fillStyle = col; g.fillRect(x * sc, y * sc, sc, sc); };
    // 外轮廓
    g.fillStyle = EDGE;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++){
      if (solid(x, y)) continue;
      if (solid(x-1,y) || solid(x+1,y) || solid(x,y-1) || solid(x,y+1)) g.fillRect(x*sc, y*sc, sc, sc);
    }
    // 侧壁(背光面)
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (wall[y][x]) px(x, y, TONE[4]);
    // 顶面按列分带, 做出圆柱式明暗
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
          if (y >= N - 2) k = Math.min(4, k + 1);   // 底座压暗
          if (y <= 1) k = Math.max(0, k - 1);       // 顶部提亮
          px(xx, y, TONE[k]);
        }
      }
    }
    spriteCache[key] = cv;
    return cv;
  }
  function beep(freq, dur, type, vol, slideTo){
    try {
      const A = win.AudioContext || win.webkitAudioContext;
      if (!A) return;
      if (!AC) AC = new A();
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(freq, AC.currentTime);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, AC.currentTime + dur);
      g.gain.setValueAtTime(vol == null ? 0.09 : vol, AC.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + dur);
      o.connect(g); g.connect(AC.destination);
      o.start(); o.stop(AC.currentTime + dur + 0.02);
    } catch (e) {}
  }

  // ==================== 存档 ====================
  function saveGame(){
    try {
      win.localStorage.setItem('arcade.chess.save', JSON.stringify({
        st: U.st, level: U.level, log: U.log, lastMove: U.lastMove,
      }));
    } catch (e) {}
  }
  function loadSaved(){
    try {
      const raw = win.localStorage.getItem('arcade.chess.save');
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (!o || !o.st || !Array.isArray(o.st.b) || o.st.b.length !== 64) return null;
      return o;
    } catch (e) { return null; }
  }

  // ==================== 对局流程 ====================
  function checkEnd(){
    const moves = legalMoves(U.st);
    const chk = inCheck(U.st, U.st.turn);
    if (!moves.length){
      U.screen = 'over';
      U.result = chk ? (U.st.turn === 'w' ? 'b' : 'w') : 'draw';
      if (chk) beep(180, 0.5, 'triangle', 0.11, 90); else beep(240, 0.35, 'triangle', 0.09);
      return true;
    }
    if (U.st.half >= 100){ U.screen = 'over'; U.result = 'draw'; return true; }
    return false;
  }

  function doMove(m){
    const st = U.st;
    const txt = san(st, m);
    U.hist.push({ st, log: U.log.slice(), lastMove: U.lastMove });
    if (U.hist.length > 80) U.hist.shift();
    const wasCap = !!st.b[m.to] || m.ep;
    U.st = apply(st, m);
    U.log.push(txt);
    if (U.log.length > 40) U.log.shift();
    U.lastMove = m;
    U.sel = -1; U.moves = [];
    if (wasCap) beep(520, 0.10, 'square', 0.10, 260);
    else beep(660, 0.05, 'square', 0.06, 780);
    if (inCheck(U.st, U.st.turn)) beep(880, 0.09, 'square', 0.07, 1180);
    saveGame();
    checkEnd();
  }

  const playerSide = 'w', aiSide = 'b';

  function aiTurnPending(){ return U.screen === 'play' && U.st.turn === aiSide && U.thinking <= 0; }
  function scheduleAI(){
    if (U.screen !== 'play' || U.st.turn !== aiSide) return;
    U.thinking = U.level === 2 ? 0.30 : 0.10;
  }
  function runAI(){
    U.thinking = 0;
    const m = pickMove(U.st, U.level);
    if (!m) { checkEnd(); return; }
    if (m.promo) m.promo = 'q';
    doMove(m);
  }

  function selectSq(i){
    if (U.sel === i){ U.sel = -1; U.moves = []; return; }
    const p = U.st.b[i];
    if (own(p, playerSide) && U.st.turn === playerSide){
      U.sel = i;
      U.moves = legalMoves(U.st).filter(m => m.from === i);
      beep(520, 0.03, 'square', 0.05);
    } else { U.sel = -1; U.moves = []; }
  }
  function tryCommit(to){
    const cands = U.moves.filter(m => m.to === to);
    if (!cands.length) return false;
    if (cands.length > 1 && cands[0].promo){
      U.promote = { moves: cands };
      U.promoteIdx = 0;
      U.screen = 'promote';
      return true;
    }
    doMove(cands[0]);
    scheduleAI();
    return true;
  }

  function startNew(){
    U.st = newGame();
    U.hist = []; U.log = []; U.lastMove = null;
    U.sel = -1; U.moves = []; U.cur = 52; U.thinking = 0;
    U.result = ''; U.promote = null; U.screen = 'play';
    try { win.localStorage.removeItem('arcade.chess.save'); } catch (e) {}
    beep(440, 0.06, 'square', 0.07, 660);
  }
  function resumeSaved(){
    const o = loadSaved();
    if (!o) { startNew(); return; }
    U.st = o.st;
    U.level = (typeof o.level === 'number') ? o.level : U.level;
    U.log = Array.isArray(o.log) ? o.log.slice(-40) : [];
    U.lastMove = o.lastMove || null;
    U.hist = []; U.sel = -1; U.moves = []; U.cur = 52; U.thinking = 0;
    U.result = ''; U.promote = null; U.screen = 'play';
  }

  // ==================== 绘制 ====================
  function drawFrame(){
    oc.fillStyle = '#0f0a06'; oc.fillRect(0, 0, OX_, OY_);
    oc.fillStyle = WOOD_EDGE; oc.fillRect(BX - 4, BY - 4, CL * 8 + 8, CL * 8 + 8);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++){
      oc.fillStyle = ((r + c) & 1) ? WOOD_D : WOOD_L;
      oc.fillRect(BX + c * CL, BY + r * CL, CL, CL);
    }
    oc.fillStyle = WOOD_HI; oc.fillRect(BX - 4, BY - 4, CL * 8 + 8, 1);

    if (U.lastMove){
      for (const s of [U.lastMove.from, U.lastMove.to]){
        oc.fillStyle = C_LAST;
        oc.fillRect(BX + (s & 7) * CL, BY + (s >> 3) * CL, CL, CL);
      }
    }
    const sc = 2;
    for (let i = 0; i < 64; i++){
      const p = U.st.b[i];
      if (!p) continue;
      const sp = pieceCanvas(p, sc);
      const px0 = BX + (i & 7) * CL, py0 = BY + (i >> 3) * CL;
      // 接地投影: 让棋子"坐"在格子上
      oc.fillStyle = 'rgba(60,38,18,.22)';
      oc.fillRect(px0 + 6, py0 + CL - 4, CL - 12, 2);
      oc.drawImage(sp, px0 + ((CL - sp.width) >> 1), py0 + ((CL - sp.height) >> 1) + 1);
    }
    for (const m of U.moves){
      const x = BX + (m.to & 7) * CL, y = BY + (m.to >> 3) * CL;
      if (U.st.b[m.to] || m.ep){
        oc.fillStyle = 'rgba(60,224,255,.28)';
        oc.fillRect(x, y, CL, CL);
        oc.fillStyle = C_SEL;
        oc.fillRect(x, y, CL, 1); oc.fillRect(x, y + CL - 1, CL, 1);
        oc.fillRect(x, y, 1, CL); oc.fillRect(x + CL - 1, y, 1, CL);
      } else {
        oc.fillStyle = C_LEGAL;
        oc.fillRect(x + (CL >> 1) - 5, y + (CL >> 1) - 5, 10, 10);
      }
    }
    if (U.sel >= 0){
      const x = BX + (U.sel & 7) * CL, y = BY + (U.sel >> 3) * CL;
      oc.fillStyle = C_SEL;
      oc.fillRect(x, y, CL, 2); oc.fillRect(x, y + CL - 2, CL, 2);
      oc.fillRect(x, y, 2, CL); oc.fillRect(x + CL - 2, y, 2, CL);
    }
    if (U.screen === 'play' || U.screen === 'promote'){
      const x = BX + (U.cur & 7) * CL, y = BY + (U.cur >> 3) * CL;
      if ((Math.sin(U.flash * 6) * 0.5 + 0.5) > 0.4){
        oc.fillStyle = '#ffe680';
        oc.fillRect(x, y, CL, 2); oc.fillRect(x, y + CL - 2, CL, 2);
        oc.fillRect(x, y, 2, CL); oc.fillRect(x + CL - 2, y, 2, CL);
      }
    }
    if (U.screen !== 'over' && inCheck(U.st, U.st.turn)){
      const ks = kingSq(U.st, U.st.turn);
      if (ks >= 0){
        const x = BX + (ks & 7) * CL, y = BY + (ks >> 3) * CL;
        oc.fillStyle = (Math.sin(U.flash * 9) > 0) ? '#ff5252' : '#9a1414';
        oc.fillRect(x, y, CL, 3); oc.fillRect(x, y + CL - 3, CL, 3);
        oc.fillRect(x, y, 3, CL); oc.fillRect(x + CL - 3, y, 3, CL);
      }
    }
    for (let c = 0; c < 8; c++)
      drawText(oc, String.fromCharCode(65 + c), BX + c * CL + 4, BY + CL * 8 + 3, 1, T_BROWN, 'left');
    for (let r = 0; r < 8; r++)
      drawText(oc, String(8 - r), BX - 12, BY + r * CL + 6, 1, T_BROWN, 'left');
  }

  function drawSide(){
    let status;
    if (U.screen === 'over') status = U.result === 'draw' ? '和棋' : (U.result === 'w' ? '白方胜' : '黑方胜');
    else if (U.thinking > 0) status = '电脑思考中';
    else if (inCheck(U.st, 'w') && U.st.turn === 'w') status = '你被将军';
    else status = U.st.turn === playerSide ? '轮到你走' : '电脑走棋';

    drawText(oc, 'CHESS', SX, BY, 2, T_WHITE, 'left');
    drawText(oc, status, SX, BY + 28, 1, U.screen === 'over' ? T_YELLOW : T_BLUE, 'left');
    drawText(oc, '难度 ' + ['简单', '普通', '困难'][U.level], SX, BY + 54, 1, T_ORANGE, 'left');

    const cap = captured(U.st);
    drawText(oc, '我吃', SX, BY + 84, 1, T_DIM, 'left');
    capMini(cap.b, SX, BY + 102);
    drawText(oc, '被吃', SX, BY + 126, 1, T_DIM, 'left');
    capMini(cap.w, SX, BY + 144);

    drawText(oc, '记录', SX, BY + 174, 1, T_DIM, 'left');
    const last = U.log.slice(-5);
    last.forEach((s, i) => drawText(oc, s.toUpperCase(), SX, BY + 192 + i * 15, 1, T_WHITE, 'left'));

    const tips = ['方向键 选格', '回车 落子', 'U 悔棋 R 重开', 'ESC 返回'];
    tips.forEach((s, i) => drawText(oc, s, SX - 6, BY + 310 + i * 17, 1, T_DIM, 'left'));
  }

  function capMini(list, x, y){
    let px = x;
    list.slice(0, 3).forEach(p => {
      const sp = pieceCanvas(p, 1);
      oc.drawImage(sp, px, y);
      px += 27;
    });
  }

  function drawMenu(){
    oc.fillStyle = 'rgba(10,7,4,.95)';
    oc.fillRect(0, 0, OX_, OY_);
    drawText(oc, 'CHESS', 0, 56, 4, T_WHITE, 'center');
    drawText(oc, 'BOARD', 0, 116, 1, T_ORANGE, 'center');

    const items = [['简单', '随机走子'], ['普通', '一步贪心'], ['困难', '三层搜索']];
    items.forEach((it, i) => {
      const on = i === U.menuIdx, boxY = 168 + i * 52;
      oc.fillStyle = on ? 'rgba(60,224,255,.15)' : 'rgba(255,255,255,.04)';
      oc.fillRect(150, boxY, 230, 42);
      if (on){
        oc.fillStyle = C_SEL;
        oc.fillRect(150, boxY, 230, 2); oc.fillRect(150, boxY + 40, 230, 2);
        oc.fillRect(150, boxY, 2, 42); oc.fillRect(378, boxY, 2, 42);
      }
      drawText(oc, it[0], 0, boxY + 10, 1, on ? T_WHITE : T_DIM, 'center');
      drawText(oc, it[1], 0, boxY + 28, 1, on ? T_BLUE : T_DIM, 'center');
    });

    if (U.hasSave){
      oc.fillStyle = 'rgba(60,224,255,.12)';
      oc.fillRect(150, 336, 230, 26);
      drawText(oc, 'C 继续上一局', 0, 342, 1, T_BLUE, 'center');
    }
    drawText(oc, '上下 选难度', 0, 384, 1, T_DIM, 'center');
    drawText(oc, '回车 开新局', 0, 402, 1, T_DIM, 'center');
  }

  function drawPromote(){
    const order = ['q', 'r', 'b', 'n'];
    const w = 4 * 46 + 20, h = 86;
    const x = (OX_ - w) >> 1, y = (OY_ - h) >> 1;
    oc.fillStyle = 'rgba(6,4,2,.82)'; oc.fillRect(0, 0, OX_, OY_);
    oc.fillStyle = '#26190a'; oc.fillRect(x, y, w, h);
    oc.fillStyle = C_SEL;
    oc.fillRect(x, y, w, 1); oc.fillRect(x, y + h - 1, w, 1);
    oc.fillRect(x, y, 1, h); oc.fillRect(x + w - 1, y, 1, h);
    drawText(oc, '升变为', x + 10, y + 8, 1, T_WHITE, 'left');
    order.forEach((p, i) => {
      const bx = x + 10 + i * 46, by = y + 26;
      const on = i === U.promoteIdx;
      oc.fillStyle = on ? 'rgba(60,224,255,.20)' : 'rgba(255,255,255,.05)';
      oc.fillRect(bx, by, 40, 48);
      if (on){
        oc.fillStyle = C_SEL;
        oc.fillRect(bx, by, 40, 2); oc.fillRect(bx, by + 46, 40, 2);
        oc.fillRect(bx, by, 2, 48); oc.fillRect(bx + 38, by, 2, 48);
      }
      const sp = pieceCanvas(p.toUpperCase(), 3);
      oc.drawImage(sp, bx + ((40 - sp.width) >> 1), by + 4);
    });
  }

  function drawOver(){
    const w = 280, h = 92, x = (OX_ - w) >> 1, y = (OY_ - h) >> 1;
    oc.fillStyle = 'rgba(6,4,2,.72)'; oc.fillRect(0, 0, OX_, OY_);
    oc.fillStyle = '#26190a'; oc.fillRect(x, y, w, h);
    oc.fillStyle = C_SEL;
    oc.fillRect(x, y, w, 2); oc.fillRect(x, y + h - 2, w, 2);
    oc.fillRect(x, y, 2, h); oc.fillRect(x + w - 2, y, 2, h);
    const t = U.result === 'draw' ? '和棋' : (U.result === 'w' ? '白方胜' : '黑方胜');
    drawText(oc, t, 0, y + 18, 2, T_YELLOW, 'center');
    drawText(oc, '回车 再来一局', 0, y + 56, 1, T_WHITE, 'center');
    drawText(oc, 'ESC 回菜单', 0, y + 72, 1, T_DIM, 'center');
  }

  // ==================== 模块 ====================
  const CH = {
    id: 'chess',
    enter(){
      oc = ARCADE.oc;
      U.screen = 'menu';
      U.menuIdx = U.level;
      U.hasSave = !!loadSaved();
      U.sel = -1; U.moves = []; U.promote = null; U.result = ''; U.thinking = 0;
      if (U.hasSave) U.st = loadSaved().st;
    },
    leave(){ U.screen = 'menu'; },
    update(dt){
      U.flash += dt;
      if (U.screen === 'play' && U.thinking > 0){
        U.thinking -= dt;
        if (U.thinking <= 0) runAI();
      }
    },
    key(e){
      const k = e.key;
      if (U.screen === 'menu'){
        if (k === 'ArrowUp' || k === 'w' || k === 'W') U.menuIdx = (U.menuIdx + 2) % 3;
        else if (k === 'ArrowDown' || k === 's' || k === 'S') U.menuIdx = (U.menuIdx + 1) % 3;
        else if (k === 'Enter'){
          U.level = U.menuIdx;
          startNew();
          beep(560, 0.05, 'square', 0.07, 760);
        } else if (k === 'c' || k === 'C'){
          if (U.hasSave) { U.level = U.menuIdx; resumeSaved(); beep(560, 0.05, 'square', 0.07, 760); }
        }
        return;
      }
      if (U.screen === 'promote'){
        const order = ['q', 'r', 'b', 'n'];
        if (k === 'ArrowLeft' || k === 'a') U.promoteIdx = (U.promoteIdx + 3) % 4;
        else if (k === 'ArrowRight' || k === 'd') U.promoteIdx = (U.promoteIdx + 1) % 4;
        else if (k === 'Enter'){
          const want = order[U.promoteIdx];
          const m = U.promote.moves.find(x => x.promo === want) || U.promote.moves[0];
          U.promote = null; U.screen = 'play';
          doMove(m); scheduleAI();
        } else if (k === 'Escape'){
          U.promote = null; U.screen = 'play'; U.sel = -1; U.moves = [];
        }
        return;
      }
      if (U.screen === 'over'){
        if (k === 'Enter') startNew();
        else if (k === 'Escape') U.screen = 'menu';
        return;
      }
      // play
      if (k === 'Escape'){ U.screen = 'menu'; U.hasSave = !!loadSaved(); return; }
      if (k === 'r' || k === 'R'){ startNew(); return; }
      if (k === 'u' || k === 'U'){
        if (U.st.turn === aiSide && U.thinking > 0) return;
        const back = U.st.turn === playerSide ? Math.min(2, U.hist.length) : 1;
        for (let i = 0; i < back; i++){
          const h = U.hist.pop();
          if (!h) break;
          U.st = h.st; U.log = h.log; U.lastMove = h.lastMove;
        }
        U.sel = -1; U.moves = []; U.thinking = 0; U.result = ''; U.screen = 'play';
        beep(300, 0.05, 'sawtooth', 0.06);
        saveGame();
        return;
      }
      if (U.st.turn !== playerSide || U.thinking > 0) return;
      const r = U.cur >> 3, c = U.cur & 7;
      if (k === 'ArrowUp' || k === 'w' || k === 'W') U.cur = idx(Math.max(0, r - 1), c);
      else if (k === 'ArrowDown' || k === 's' || k === 'S') U.cur = idx(Math.min(7, r + 1), c);
      else if (k === 'ArrowLeft' || k === 'a' || k === 'A') U.cur = idx(r, Math.max(0, c - 1));
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') U.cur = idx(r, Math.min(7, c + 1));
      else if (k === 'Enter' || k === ' '){
        if (U.sel >= 0 && U.moves.some(m => m.to === U.cur)) tryCommit(U.cur);
        else selectSq(U.cur);
      }
    },
    draw(){
      drawFrame();
      if (U.screen !== 'menu') drawSide();
      if (U.screen === 'menu') drawMenu();
      else if (U.screen === 'promote') drawPromote();
      else if (U.screen === 'over') drawOver();
      blit();
    },
  };

  // 鼠标: #frame 坐标折回 530x440
  if (win.addEventListener && doc.getElementById){
    win.addEventListener('pointerdown', e => {
      if (typeof ARCADE === 'undefined' || !ARCADE.cur || ARCADE.cur.id !== 'chess') return;
      if (U.screen === 'menu' || U.screen === 'promote' || U.screen === 'over') return;
      const f = doc.getElementById('frame');
      if (!f || !f.getBoundingClientRect) return;
      const r = f.getBoundingClientRect();
      if (!r.width) return;
      const cx = (e.clientX - r.left) / r.width * 1360;
      const cy = (e.clientY - r.top) / r.height * 1440;
      const px = (cx - 152) / 1060 * OX_, py = (cy - 224) / 880 * OY_;
      if (px < BX || py < BY || px > BX + CL * 8 || py > BY + CL * 8) return;
      const cc = ((px - BX) / CL) | 0, rr = ((py - BY) / CL) | 0;
      const i = idx(rr, cc);
      U.cur = i;
      if (U.st.turn === playerSide && U.thinking <= 0){
        if (U.sel >= 0 && U.moves.some(m => m.to === i)) tryCommit(i);
        else selectSq(i);
      }
    }, true);
  }

  if (typeof ARCADE !== 'undefined' && ARCADE.register){
    ARCADE.register({ id: 'chess', name: 'CHESS', tag: 'BOARD',
      enter: CH.enter, leave: CH.leave, update: CH.update, key: CH.key, draw: CH.draw });
  }
  win.__CHESS = { U, CH, newGame, startBoard, legalMoves, apply, genPseudo, inCheck, pickMove, san, attacked };
})();