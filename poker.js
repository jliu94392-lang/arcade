/* ============================================================
 * TEXAS HOLD'EM —— 无限注德州扑克 · 530x440 像素机台模块
 * 单机: 1玩家 vs 3 CPU(三档难度) / 联机: 2-4人, 服务器权威
 *  - 洗牌发牌只在服务端(或单机本地), 客户端只拿自己的底牌
 *  - 事件驱动同步: phs / pa / ps / pw, 不发整局
 *  - 掉线: 30s 内自动 过牌/跟注托管, 超时本局弃牌, 座位保留可重连
 * 公共画布/点阵字/选单由 arcade.js 提供
 * ============================================================ */
"use strict";

const PKR = (() => {
  /* ---------------- 常量 ---------------- */
  const CYAN = '#22e0ff', MAG = '#ff3d7f', YEL = '#f8d848';
  const FELT = '#0b1420', FELT2 = '#101d2e', EDGE = '#1b3a55';
  const SB_A = 10, BB_A = 20, START_CHIPS = 1000;
  const HUMAN_TIME = 15, NET_TIME = 30;
  const RANKS = ['', '', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const SUITS = ['S', 'H', 'D', 'C'];            // 花色字母
  /* 四花色: 颜色 + 矢量徽记形态双区分 (红桃/方块、黑桃/梅花不再撞色) */
  const SUIT_STYLE = {
    S: { ink: '#e6eef8', inner: '#1d1d2e', edge: '#3a3a58' },   // 黑桃 白
    H: { ink: '#ff4d6a', inner: '#8c1030', edge: '#ff2d55' },   // 红桃 红
    D: { ink: '#ffb03a', inner: '#5e3300', edge: '#ff9f1c' },   // 方块 橙
    C: { ink: '#45d6a8', inner: '#0c3a30', edge: '#1ea882' },   // 梅花 青
  };
  const HAND_NAMES = ['HIGH CARD', 'PAIR', 'TWO PAIR', 'TRIPS', 'STRAIGHT', 'FLUSH', 'QUADS', 'FULL HOUSE', 'STRAIGHT FLUSH'];
  const STREETS = ['PREFLOP', 'FLOP', 'TURN', 'RIVER', 'SHOWDOWN'];
  const NAMES_AI = ['YOU', 'CPU 1', 'CPU 2', 'CPU 3'];
  // 座位面板位置 (530x440): 0下 1左 2上 3右
  const POS4 = [[211, 302], [20, 178], [211, 40], [402, 178]];
  const POS3 = [[211, 302], [20, 178], [402, 178]];
  const POS2 = [[211, 302], [211, 40]];

  // 玩法说明 (3 页): 目标与流程 / 操作 / 牌型大小
  const HELP = [
    [
      '目标: 用你的 2 张底牌, 加上桌面 5 张公共牌,',
      '凑出最大的 5 张, 最大的人赢走底池.',
      '盲注: 小盲 10 / 大盲 20, 每局开始强制下注.',
      '四轮下注: 翻牌前 → 翻牌3张 → 转牌1张 → 河牌1张.',
      '轮到你: 弃牌 / 过牌 / 跟注 / 加注 / 全下 五选一.',
      '比牌只看牌型, 不分花色; 完全一样则平分底池.',
    ],
    [
      '操作: 上下键选动作, 回车确认.',
      '左右键调加注档位, 加注不能低于最小加注额.',
      '15 秒不操作: 能过牌就过牌, 否则自动弃牌.',
      '筹码输光会自动重新补充 (单机模式).',
      'ESC 退出对局, 再按回车确认退出.',
      'H 键在牌桌上随时打开这份说明.',
    ],
    [
      '牌型从大到小:',
      '1 皇家同花顺  同花色的 A K Q J 10',
      '2 同花顺      五张连号且同花色',
      '3 四条        四张同点数',
      '4 葫芦        三条 + 一对',
      '5 同花        五张同花色',
      '6 顺子        五张连号',
      '7 三条   8 两对   9 一对   10 高牌',
    ],
  ];

  /* ============================================================
   * 核心引擎 (与 server/poker.js 同源拷贝, 保持规则一致)
   * 牌: 整数 r*4+s (r 2..14, s 0..3)
   * ============================================================ */
  function makeDeck(){ const d = []; for (let r = 2; r <= 14; r++) for (let s = 0; s < 4; s++) d.push(r * 4 + s); return d; }
  function shuffle(a){ for (let i = a.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function cmpKey(a, b){ for (let i = 0; i < 5; i++){ if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1; } return 0; }

  function eval5(cs){
    const rs = cs.map(c => c >> 2).sort((a, b) => b - a);
    const su = cs[0] & 3;
    const flush = cs.every(c => (c & 3) === su);
    let straight = 0;
    if (rs[0] - rs[4] === 4 && new Set(rs).size === 5) straight = rs[0];
    else if (rs[0] === 14 && rs[1] === 5 && rs[2] === 4 && rs[3] === 3 && rs[4] === 2) straight = 5;
    const m = {};
    for (const r of rs) m[r] = (m[r] || 0) + 1;
    const gs = Object.keys(m).map(r => [+r, m[r]]).sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : b[0] - a[0]));
    const uniq = []; for (const r of rs) if (uniq[uniq.length - 1] !== r) uniq.push(r);
    let k;
    if (flush && straight) k = [8, straight, 0, 0, 0];
    else if (gs[0][1] === 4) k = [7, gs[0][0], gs[1][0], 0, 0];
    else if (gs[0][1] === 3 && gs[1][1] === 2) k = [6, gs[0][0], gs[1][0], 0, 0];
    else if (flush) k = [5, uniq[0], uniq[1], uniq[2], uniq[3]];
    else if (straight) k = [4, straight, 0, 0, 0];
    else if (gs[0][1] === 2 && gs[1][1] === 2) k = [3, gs[0][0], gs[1][0], uniq[2], 0];
    else if (gs[0][1] === 2) k = [2, gs[0][0], uniq[1], uniq[2], uniq[3]];
    else if (gs[0][1] === 3) k = [1, gs[0][0], uniq[1], uniq[2], 0];
    else k = [0, uniq[0], uniq[1], uniq[2], uniq[3], 0];
    return k;
  }
  const C21 = (function(){
    const out = [];
    for (let a = 0; a < 3; a++) for (let b = a + 1; b < 4; b++) for (let c = b + 1; c < 5; c++)
      for (let d = c + 1; d < 5; d++) for (let e = d + 1; e < 5; e++) out.push([a, b, c, d, e]);
    return out;
  })();
  function eval7(c7){
    let best = null;
    for (const cb of C21){
      const k = eval5(cb.map(i => c7[i]));
      if (!best || cmpKey(k, best) > 0) best = k;
    }
    return best;
  }
  const handName = k => HAND_NAMES[k[0]];

  function sumBets(H){ let s = 0; for (const P of H.players) s += P.bet; return s; }
  function livePot(H){ return H.pot + sumBets(H); }
  function activeAlive(H){ const out = []; for (let i = 0; i < H.n; i++){ const P = H.players[i]; if (!P.folded && !P.allin) out.push(i); } return out; }

  function newHand(n, chips, button){
    const H = {
      n, button, street: 0, board: [], pot: 0, toMatch: 0, minRaise: BB_A,
      pending: 0, over: false, result: null, toAct: 0, streetStart: 0,
      players: chips.map(c => ({ chips: c, bet: 0, commit: 0, hole: [], folded: false, allin: false })),
    };
    const deck = shuffle(makeDeck());
    for (let i = 0; i < n; i++) H.players[i].hole = [deck.pop(), deck.pop()];
    H.deck = deck;
    const sb = n === 2 ? button : (button + 1) % n;
    /* 单挑大盲必须是另一个座位, (button+2)%2 会算回按钮自己 */
    const bb = n === 2 ? (button + 1) % n : (button + 2) % n;
    postBlind(H, sb, SB_A);
    postBlind(H, bb, BB_A);
    H.toMatch = Math.max(H.players[sb].bet, H.players[bb].bet);
    H.toAct = sb;                       // 2人时庄家发小盲先行动
    H.streetStart = sb;
    H.pending = activeAlive(H).length;  // 未全下者都要行动
    H.deadline = 0;
    return H;
  }
  function postBlind(H, i, amt){
    const P = H.players[i];
    const a = Math.min(P.chips, amt);
    P.chips -= a; P.bet += a; P.commit += a;
    if (P.chips === 0) P.allin = true;
  }

  /* a: 'f'弃 'c'过/跟 'r'加注(n=加注到多少, 绝对值) */
  function applyAction(H, i, a, n){
    const P = H.players[i];
    if (a === 'f'){
      P.folded = true;
      H.pending = Math.max(0, H.pending - 1);
    } else {
      let target;
      if (a === 'c') target = Math.min(H.toMatch, P.bet + P.chips);
      else target = Math.min(Math.max(n || 0, H.toMatch + H.minRaise), P.bet + P.chips);
      const add = target - P.bet;
      if (add > 0){ P.chips -= add; P.bet += add; P.commit += add; }
      if (P.chips === 0) P.allin = true;
      if (P.bet > H.toMatch){
        H.minRaise = P.bet - H.toMatch;
        H.toMatch = P.bet;
        H.pending = activeAlive(H).filter(j => j !== i).length;
      } else {
        H.pending = Math.max(0, H.pending - 1);
      }
    }
    return advance(H);
  }

  function advance(H){
    const alive = [];
    for (let i = 0; i < H.n; i++) if (!H.players[i].folded) alive.push(i);
    if (alive.length === 1){                        // 全弃: 剩下一人拿底池
      const w = H.players[alive[0]];
      const total = livePot(H);
      w.chips += total;
      H.over = true;
      H.result = { pots: [{ amt: total, winners: [alive[0]] }], hands: [] };
      return 'end';
    }
    // 所有仍能行动的玩家都已表态且把注跟平 -> 进入下一条街
    let allM = true;
    for (const i of alive){ const P = H.players[i]; if (!P.allin && P.bet < H.toMatch){ allM = false; break; } }
    if (H.pending === 0 && allM){
      if (H.street >= 3){ runOut(H); return 'runout'; }   // 河牌打完直接摊牌
      nextStreet(H); return 'street';
    }
    let nxt = -1;
    for (let k = 1; k <= H.n; k++){
      const c = (H.toAct + k) % H.n;
      if (!H.players[c].folded && !H.players[c].allin){ nxt = c; break; }
    }
    if (nxt < 0){ runOut(H); return 'runout'; }      // 全下: 发完公共牌直接摊牌
    H.toAct = nxt;
    H.deadline = 0;
    return null;
  }

  function nextStreet(H){
    H.pot += sumBets(H);
    for (const P of H.players) P.bet = 0;
    H.pending = 0;
    H.minRaise = BB_A;
    H.toMatch = 0;
    H.street++;
    dealBoard(H, H.street === 1 ? 3 : 1);
    const act = activeAlive(H);
    if (act.length <= 1){                            // 没得比: 发完直接摊
      H.streetStart = H.button;
      runOut(H);
      return;
    }
    let j = -1;
    for (let k = 1; k <= H.n; k++){
      const c = (H.button + k) % H.n;
      if (act.includes(c)){ j = c; break; }
    }
    H.streetStart = j;
    H.toAct = j;
    H.pending = act.length;      // 新一条街: 所有能行动的人都要表态
    H.deadline = 0;
  }

  function dealBoard(H, n){
    for (let i = 0; i < n && H.deck.length; i++) H.board.push(H.deck.pop());
  }

  function runOut(H){
    while (H.board.length < 5) H.board.push(H.deck.pop());
    showdown(H);
  }

  function showdown(H){
    const el = H.players.map((P, i) => ({ P, i })).filter(o => !o.P.folded);
    const keys = el.map(o => eval7(o.P.hole.concat(H.board)));
    el.sort((a, b) => a.P.commit - b.P.commit);
    const total = livePot(H);
    const pots = [];
    let level = 0, gi = 0;
    while (gi < el.length && el[gi].P.commit > level){
      const top = el[gi].P.commit;
      const elig = el.slice(gi);
      const best = Math.max(...elig.map((o, j) => cmpKey(keys[gi + j], keys[gi]) >= 0 ? (cmpKey(keys[gi + j], keys[gi]) === 0 ? keys[gi][0] : keys[gi][0]) : 0));
      // 上面一行只取cat会丢同花顺细节, 改用直接比较
      let bk = null;
      for (const o of elig){ const kk = keys[el.indexOf(o)]; if (!bk || cmpKey(kk, bk) > 0) bk = kk; }
      const wins = elig.filter(o => cmpKey(keys[el.indexOf(o)], bk) === 0).map(o => o.i);
      const isMain = top === el[el.length - 1].P.commit;
      const amt = isMain ? total - level : top - level;
      pots.push({ amt, winners: wins });
      level = top;
      while (gi < el.length && el[gi].P.commit <= level) gi++;
    }
    const hands = el.map(o => ({ i: o.i, hole: o.P.hole, name: handName(keys[el.indexOf(o)]) }));
    for (const pot of pots){
      const share = Math.floor(pot.amt / pot.winners.length);
      pot.winners.forEach((w, wi) => {
        H.players[w].chips += share + (wi === 0 ? pot.amt - share * pot.winners.length : 0);
      });
    }
    H.over = true;
    H.result = { pots, hands };
  }

  /* ---------------- AI 决策 (只看自己底牌+公共牌+公开下注信息) ---------------- */
  function chenScore(hole){
    const r0 = Math.max(hole[0] >> 2, hole[1] >> 2), r1 = Math.min(hole[0] >> 2, hole[1] >> 2);
    if (r0 === r1) return Math.min(1, (5 + r0 * r0) / 25);
    const suited = (hole[0] & 3) === (hole[1] & 3);
    const top = r0 >= 14 ? 10 : r0 === 13 ? 9 : r0 === 12 ? 8 : r0 === 11 ? 7 : r0 * 0.5;
    const sec = r1 >= 10 ? 1 : r1 * 0.5;
    let s = top + sec;
    if (r0 === 14 || r0 === 13) s += 5;
    if (suited) s += 4;
    const gap = r0 - r1 - 1;
    if (gap >= 3) s += 2; else if (gap === 2) s += 1;
    return Math.min(1, s / 25);
  }

  function equity(hole, board, nOpp){
    const used = new Set(hole.concat(board));
    const rem = makeDeck().filter(c => !used.has(c));
    const run = 5 - board.length;
    const ITERS = 40;
    let win = 0, tie = 0;
    for (let it = 0; it < ITERS; it++){
      for (let i = rem.length - 1; i > 0; i--){
        const j = Math.floor(Math.random() * (i + 1));
        const t = rem[i]; rem[i] = rem[j]; rem[j] = t;
      }
      const bk = rem.slice(0, run);
      const my = eval7(hole.concat(board).concat(bk));
      let beat = 0, split = 0;
      for (let o = 0; o < nOpp; o++){
        const oc = [rem[run + o * 2], rem[run + o * 2 + 1]];
        const c = cmpKey(eval7(oc.concat(board).concat(bk)), my);
        if (c < 0) beat++; else if (c === 0) split++;
      }
      if (beat === 0){ win++; if (split > 0) tie++; }
    }
    return (win + tie * 0.5) / ITERS;
  }

  /* lv 1=LOOSE 2=STD 3=PRO, 返回 {a, n} */
  function aiDecide(H, i, lv){
    const P = H.players[i];
    const need = H.toMatch - P.bet;
    const potNow = livePot(H);
    const opps = activeAlive(H).filter(j => j !== i).length;
    let s;
    if (H.street === 0) s = chenScore(P.hole);
    else s = equity(P.hole, H.board, Math.max(1, opps));
    // 位置: 我之后还能行动的人越多, 越吃亏; 最后一个行动加成最大
    let after = 0;
    for (let k = 1; k < H.n; k++){
      const j = (i + k) % H.n;
      if (!H.players[j].folded && !H.players[j].allin) after++;
    }
    const posB = after === 0 ? 0.05 : after * 0.015;
    const noise = (Math.random() - 0.5) * (0.16 - lv * 0.04);
    const S = s + posB + noise;
    const maxT = P.bet + P.chips;
    const minTo = H.toMatch + H.minRaise;
    const halfT = Math.min(maxT, H.toMatch + Math.max(H.minRaise, Math.floor(potNow / 2)));
    const potT = Math.min(maxT, H.toMatch + potNow);

    function pickSize(bluff){
      let target;
      if (bluff) target = halfT;
      else if (S > 0.85 && lv >= 2 && Math.random() < 0.2 + lv * 0.1) target = maxT;   // 强牌+高难度: 敢全下
      else if (S > 0.7 || (bluff && Math.random() < 0.3)) target = potT;
      else if (S > 0.55) target = halfT;
      else target = minTo;
      if (target <= H.toMatch) return { a: 'c', n: 0 };                              // 全下额不够加注: 变成跟注
      return { a: 'r', n: target };
    }

    if (need === 0){
      const raiseT = [0, 0.52, 0.60, 0.66][lv];
      const bluffP = [0, 0.06, 0.04, 0.05][lv];
      if (P.chips > 0 && S > raiseT && maxT > H.toMatch) return pickSize(false);
      if (P.chips > 0 && Math.random() < bluffP && maxT > H.toMatch) return pickSize(true);
      return { a: 'c', n: 0 };
    }
    const odds = need / (potNow + need);
    const callT = odds + [0, -0.14, -0.04, 0.04][lv] + (need >= P.chips ? 0.08 : 0);
    if (S >= callT && S > 0.3){
      const raiseT = [0, 0.58, 0.65, 0.70][lv];
      if (P.chips > 0 && S > raiseT && maxT > H.toMatch) return pickSize(false);
      return { a: 'c', n: 0 };
    }
    return { a: 'f', n: 0 };
  }

  /* ============================================================
   * 单机模式
   * ============================================================ */
  const S = {
    st: 'title',            // title | net | table | result | confirm
    from: 'table',
    lv: 2,                  // 1 LOOSE 2 STD 3 PRO
    menuIdx: 0,
    chips: [START_CHIPS, START_CHIPS, START_CHIPS, START_CHIPS],
    button: 0,
    H: null,
    lastActor: -1,
    aiT: 0,
    humT: 0,
    optIdx: 0,
    raiseIdx: 0,            // 0=1/2池 1=池 2=全下
    msg: '', msgT: 0,
    t: 0,
  };

  const LV_NAME = ['', 'LOOSE', 'STD', 'PRO'];
  const LV_AI = [0, 1, 2, 3];

  function aiRebuyCheck(H){
    for (let i = 0; i < H.n; i++){
      const P = H.players[i];
      if (P.chips < SB_A){
        P.chips = START_CHIPS;
        say(NAMES_AI[i], 'BROKE - REBUY +1000');
      }
    }
  }

  function aiStartHand(){
    S.H = newHand(4, S.chips, S.button);
    aiRebuyCheck(S.H);
    S.chips = S.H.players.map(P => P.chips);
    S.st = 'table';
    S.lastActor = -1;
    S.optIdx = 0; S.raiseIdx = 0;
    S.msg = ''; S.msgT = 0;
    syncTimers();
  }

  function syncTimers(){
    const H = S.H;
    if (!H || H.over) return;
    if (H.toAct === 0) S.humT = HUMAN_TIME;
    S.aiT = H.toAct === 0 ? 0 : 0.5 + Math.random() * 0.4;
  }

  function doAct(i, a, n){
    const H = S.H;
    const r = applyAction(H, i, a, n);
    S.chips = H.players.map(P => P.chips);
    S.lastActor = i;
    S.optIdx = 0;
    if (r === 'street'){
      if (H.over){ S.st = 'result'; return; }
      flash(STREETS[H.street] || '');
      syncTimers();
      return;
    }
    if (r === 'end' || r === 'runout'){
      S.st = 'result';
      return;
    }
    syncTimers();
  }

  function flash(m){ S.msg = m; S.msgT = 2.2; }
  /* 轮到自己时把光标默认停在"跟注/过牌"而不是"弃牌": 之前按回车就直接弃牌,
     误触一次就是白送一个底池 */
  function armDefault(){ if (U.st === 'play' && U.toAct === U.seat && !U.over) S.optIdx = 1; }
  /* 播报里的动作词要先本地化: "CPU 3" 会被 i18n 前缀表换成"电脑 3",
     但 RAISES/CALLS 这些动作词不查表, 之前整行会变成中英混排 */
  function tr(s){ return window.I18N ? (I18N.T(s) || s) : s; }
  function say(who, title){ flash(who + ' ' + tr(title)); }

  function raiseTargets(){
    const H = S.H;
    const P = H.players[0];
    const potNow = livePot(H);
    const maxT = P.bet + P.chips;
    return [
      Math.min(maxT, H.toMatch + Math.max(H.minRaise, Math.floor(potNow / 2))),
      Math.min(maxT, H.toMatch + potNow),
      maxT,
    ];
  }

  function needOf(H, i){ return H.toMatch - H.players[i].bet; }
  function humanNeed(){ const H = S.H; return H ? Math.max(0, needOf(H, 0)) : 0; }

  /* ============================================================
   * 联机模式 (客户端) —— 服务器权威, 见 server/poker.js
   * ============================================================ */
  const U = {
    st: 'menu',            // menu | join | wait | room | play | result
    idx: 0,
    code: '', token: '', seat: -1,
    ws: null, err: '', t: 0, potNow: null,
    input: '',
    roomN: 0, inHand: false,
    // 对局本地镜像 (只含自己的底牌)
    n: 0, hole: [], chips: [0, 0, 0, 0], bet: [0, 0, 0, 0],
    street: 0,
    board: [], toAct: -1, over: false, result: null, button: 0,
    off: [false, false, false, false], auto: [false, false, false, false],
    fold: [false, false, false, false],   // 联机: 由服务器下发, 用来给弃牌者打标
    prev: 'play',                         // 离开确认前的状态
    reC: 0, lastEvT: 0,
    host: -1, dead: false,                // host: 当前房主座位(掉线自动移交); dead: 重连次数耗尽
  };

  function wsURL(){ return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/'; }
  function send(o){ if (U.ws && U.ws.readyState === 1) U.ws.send(JSON.stringify(o)); }
  function closeWs(){
    if (U.ws){ try { U.ws.onclose = null; U.ws.close(); } catch (e) {} U.ws = null; }
  }

  function connect(cb){
    closeWs();
    let ws;
    try { ws = new WebSocket(wsURL()); } catch (e){ U.err = 'CANNOT CONNECT'; return; }
    U.ws = ws;
    ws.onopen = cb;
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      onMsg(m);
    };
    ws.onclose = () => {
      if (U.st === 'play' || U.st === 'result'){
        U.reC++;
        if (U.reC <= 12 && U.token){ U.err = 'RECONNECTING...'; setTimeout(() => { if (U.token && U.st !== 'menu') connect(() => send({ k: 'pre', code: U.code, token: U.token })); }, 2000 + U.reC * 400); }
        else {
          /* 重连耗尽: 明确告知断开, 并给出退出口, 不能永远卡在"重连中" */
          U.dead = true; U.err = 'CONNECTION LOST'; U.toAct = -1; U.over = true;
        }
      }
    };
    ws.onerror = () => { U.err = 'CONNECTION ERROR'; };
  }

  function resetHandView(){
    U.board = []; U.bet = [0, 0, 0, 0]; U.toAct = -1; U.over = false; U.result = null; U.street = 0;
    U.auto = [false, false, false, false]; U.fold = [false, false, false, false]; U.lastEvT = performance.now();
  }

  function onMsg(m){
    switch (m.k) {
      case 'pcc':
        U.st = 'room'; U.code = m.code; U.seat = m.seat; U.token = m.token; U.err = ''; U.roomN = 1; U.reC = 0;
        break;
      case 'pjoin':
        U.st = 'room'; U.code = m.code; U.seat = m.seat; U.token = m.token; U.err = ''; U.roomN = m.n; U.reC = 0;
        break;
      case 'preok':
        U.st = m.snap.hand ? (m.snap.hand.over ? 'result' : 'play') : 'room';
        U.seat = m.seat; U.token = m.token; U.err = ''; U.reC = 0;
        if (m.snap.hand){
          const h = m.snap.hand;
          U.n = h.n; U.button = h.button; U.board = h.board.slice(); U.bet = h.bet.slice();
          U.chips = h.chips.slice(); U.toAct = h.toAct; U.hole = h.hole; U.over = !!h.over;
          /* 重连必须把整桌镜像一起恢复: 街道/底池/弃牌/托管/掉线, 漏一个就会显示错乱 */
          if (typeof h.street === 'number') U.street = h.street;
          if (typeof h.potNow === 'number') U.potNow = h.potNow;
          if (h.folded) U.fold = h.folded.slice(0, 4);
          if (h.auto) U.auto = h.auto.slice(0, 4);
          if (h.off) U.off = h.off.slice(0, 4);
          U.dead = false;
          armDefault();
        } else {
          U.chips = (m.snap.chips || []).slice();
          resetHandView();
          U.off = [false, false, false, false];
          U.dead = false;
        }
        break;
      case 'proom':
        U.roomN = m.n; U.inHand = !!m.inHand;
        if (U.st !== 'play' && U.st !== 'result' && !U.inHand) U.st = 'room';
        break;
      case 'phs':
        U.st = 'play';
        U.n = m.n; U.button = m.button; U.hole = m.hole;
        U.chips = m.chips.slice();
        U.err = ''; U.dead = false;
        resetHandView();
        U.bet = (m.bets || [0, 0, 0, 0]).slice(0, U.n).concat([0, 0, 0, 0].slice((m.bets || [0,0,0,0]).length));
        U.potNow = m.pot;
        U.toAct = m.toAct;
        if (typeof m.street === 'number') U.street = m.street;
        if (m.auto) U.auto = m.auto.slice(0, 4);
        if (m.folded) U.fold = m.folded.slice(0, 4);
        armDefault();
        break;
      case 'pa': {
        U.lastEvT = performance.now();
        /* 联机之前没有任何行动播报, 桌上只能靠"下注 xx"猜谁做了什么;
           这里按"动作前的下注额"判断过牌/跟注, 全下单独标记 */
        const prev = U.bet[m.i] || 0;
        const who = m.i >= 0 ? ('P' + (m.i + 1) + ' ') : '';
        if (m.i >= 0 && m.act && m.act !== '-'){
          const allin = m.act !== 'f' && m.chips && m.chips[m.i] === 0;
          const verb = m.act === 'f' ? tr('FOLD')
            : allin ? tr('ALL IN')
            : m.act === 'r' ? tr('RAISE')
            : (m.amt > prev ? tr('CALL') : tr('CHECK'));
          const amt = (m.act === 'r' || (m.act === 'c' && m.amt > prev)) ? (' ' + m.amt) : '';
          const auto = (m.auto && m.auto[m.i]) ? (tr('AUTO') + ' ') : '';
          flash(who + auto + verb + amt);
        }
        U.bet[m.i] = m.amt; U.potNow = m.pot;
        if (m.chips) U.chips = m.chips.slice();
        if (m.folded) U.fold = m.folded.slice(0, 4);
        if (m.auto) U.auto = m.auto.slice(0, 4);
        U.toAct = m.toAct;
        armDefault();
        break;
      }
      case 'ps':
        U.lastEvT = performance.now();
        U.board = m.board.slice(); U.potNow = m.pot;
        if (typeof m.street === 'number') U.street = m.street;
        if (m.chips) U.chips = m.chips.slice();
        if (m.folded) U.fold = m.folded.slice(0, 4);
        if (m.auto) U.auto = m.auto.slice(0, 4);
        if (typeof m.toAct === 'number') U.toAct = m.toAct;
        U.bet = [0, 0, 0, 0];
        break;
      case 'pstate':   // 掉线/托管引起的状态变化(不换街道)
        if (m.folded) U.fold = m.folded.slice(0, 4);
        if (m.off) U.off = m.off.slice(0, 4);
        if (m.auto) U.auto = m.auto.slice(0, 4);
        break;
      case 'phost':
        U.host = (typeof m.i === 'number') ? m.i : -1;
        break;
      case 'pseat':
        U.seat = m.seat; U.n = m.n;
        break;
      case 'pw':
        U.lastEvT = performance.now();
        U.chips = m.chips.slice(); U.result = { pots: m.pots, hands: m.hands };
        U.potNow = m.pot;
        U.toAct = -1; U.over = true; U.st = 'result';
        U.auto = [false, false, false, false];
        break;
      case 'poff':
        U.off[m.i] = true;
        if (m.off) U.off = m.off.slice(0, 4);
        break;
      case 'pon':
        U.off[m.i] = false;
        if (m.off) U.off = m.off.slice(0, 4);
        if (m.folded) U.fold = m.folded.slice(0, 4);
        break;
      case 'pleft':
        U.roomN = m.n; U.inHand = !!m.inHand;
        if (m.off) U.off = m.off.slice(0, 4);
        if (m.folded) U.fold = m.folded.slice(0, 4);
        break;
      case 'perr': U.err = m.msg || 'ERROR'; break;
    }
  }

  /* 本地推算的最大注 (客户端不用服务器下发 toMatch) */
  function uMaxBet(){ let m = 0; for (let i = 0; i < U.n; i++) m = Math.max(m, U.bet[i] || 0); return m; }

  function netRaiseTargets(){
    const me = U.seat;
    const match = uMaxBet();
    const myBet = U.bet[me] || 0;
    const myMax = myBet + (U.chips[me] || 0);
    const pot = (U.potNow != null ? U.potNow : match);
    return [
      Math.min(myMax, match + Math.max(BB_A, Math.floor(pot / 2))),
      Math.min(myMax, match + pot),
      myMax,
    ];
  }

  function netKey(e){
    const k = e.key;
    if (U.st === 'menu'){
      if (k === 'ArrowUp' || k === 'w' || k === 'W') { U.idx = 0; U.err = ''; }
      else if (k === 'ArrowDown' || k === 's' || k === 'S') { U.idx = 1; U.err = ''; }
      else if (k === 'Enter'){
        U.err = '';
        if (U.idx === 0) connect(() => send({ k: 'pc' }));
        else { U.st = 'join'; U.input = ''; }
      } else if (k === 'Escape') { closeWs(); S.st = 'title'; S.menuIdx = 0; }
      return;
    }
    if (U.st === 'join'){
      if (k === 'Escape'){ closeWs(); U.st = 'menu'; return; }
      if (k === 'Backspace'){ U.input = U.input.slice(0, -1); return; }
      if (k === 'Enter'){
        if (U.input.length === 4){ U.st = 'wait'; U.err = ''; connect(() => send({ k: 'pj', code: U.input })); }
        return;
      }
      if (/^[0-9]$/.test(k) && U.input.length < 4) U.input += k;
      return;
    }
    if (U.st === 'wait'){
      if (k === 'Escape'){ closeWs(); U.st = 'menu'; S.st = 'title'; }
      return;
    }
    if (U.st === 'room'){
      if (k === 'Enter' && (U.host === U.seat || (U.host < 0 && U.seat === 0)) && U.roomN >= 2 && !U.inHand){ send({ k: 'ps' }); U.st = 'wait'; U.err = 'DEALING...'; return; }
      if (k === 'Escape'){ try { send({ k: 'pl' }); } catch (e) {} closeWs(); U.st = 'menu'; S.st = 'title'; }
      return;
    }
    if (U.st === 'play'){
      if (U.dead){ if (k === 'Escape'){ U.prev = 'play'; U.st = 'leave'; U.err = ''; } return; }
      if (U.over) return;
      if (U.toAct !== U.seat) return;
      const sel = S.optIdx, rz = S.raiseIdx;
      if (k === 'ArrowUp' || k === 'w' || k === 'W') S.optIdx = Math.max(0, sel - 1);
      else if (k === 'ArrowDown' || k === 's' || k === 'S') S.optIdx = Math.min(3, sel + 1);
      else if (k === 'ArrowLeft' || k === 'a' || k === 'A') S.raiseIdx = (rz + 3) % 3;
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') S.raiseIdx = (rz + 1) % 3;
      else if (k === 'Enter'){
        if (sel === 0) send({ k: 'pa', a: 'f' });
        else if (sel === 1) send({ k: 'pa', a: 'c' });
        else {
          const ts = netRaiseTargets();
          const n = sel === 3 ? ts[2] : ts[S.raiseIdx];   // ALL IN 键或 RAISE 当前档位
          send({ k: 'pa', a: 'r', n });
        }
        U.lastEvT = performance.now();
      }
      else if (k === 'Escape'){ U.prev = 'play'; U.st = 'leave'; U.err = ''; }
      return;
    }
    if (U.st === 'result'){
      if (k === 'Enter'){
        if (U.dead) return;
        if (U.host === U.seat || (U.host < 0 && U.seat === 0)){ send({ k: 'ps' }); U.st = 'wait'; U.err = 'DEALING...'; }
        else U.err = 'WAITING HOST';
        return;
      }
      if (k === 'l' || k === 'L'){ leaveRoom(); return; }
      if (k === 'Escape'){ U.prev = 'result'; U.st = 'leave'; U.err = ''; }
      return;
    }
    if (U.st === 'leave'){
      if (k === 'Enter'){ leaveRoom(); return; }
      if (k === 'Escape'){ U.st = U.prev || 'room'; return; }
      return;
    }
  }

  /* 主动离房: 先告知服务器, 再断连, 避免座位挂到超时 */
  function leaveRoom(){
    try { send({ k: 'pl' }); } catch (e) {}
    setTimeout(closeWs, 60);
    U.st = 'menu'; U.err = '';
    S.st = 'title'; S.menuIdx = 0;
  }

  /* ============================================================
   * 主状态机: key
   * ============================================================ */
  function key(e){
    const k = e.key;
    if (S.st === 'net'){ netKey(e); return; }

    switch (S.st) {
      case 'title':
        if (k === 'ArrowUp' || k === 'w' || k === 'W') S.menuIdx = (S.menuIdx + 3) % 4;
        else if (k === 'ArrowDown' || k === 's' || k === 'S') S.menuIdx = (S.menuIdx + 1) % 4;
        else if (k === 'Enter'){
          if (S.menuIdx === 0){
            S.chips = [START_CHIPS, START_CHIPS, START_CHIPS, START_CHIPS];
            S.button = 0;
            aiStartHand();
          } else if (S.menuIdx === 1){
            S.st = 'net'; U.st = 'menu'; U.idx = 0; U.err = '';
          } else if (S.menuIdx === 2) S.lv = S.lv % 3 + 1;   // 难度循环 LOOSE → STD → PRO
          else { S.helpPage = 0; S.from = 'title'; S.st = 'help'; }
        }
        else if (k === 'h' || k === 'H'){ S.helpPage = 0; S.from = 'title'; S.st = 'help'; }
        else if (k === 'Escape') ARCADE.back();
        return;
      case 'help':
        if (k === 'ArrowLeft' || k === 'a' || k === 'A') S.helpPage = (S.helpPage + 2) % 3;
        else if (k === 'ArrowRight' || k === 'd' || k === 'D') S.helpPage = (S.helpPage + 1) % 3;
        else if (k === 'Enter' || k === 'Escape') S.st = S.from || 'title';
        return;
      case 'table':
        if (k === 'h' || k === 'H'){ S.helpPage = 0; S.from = 'table'; S.st = 'help'; return; }
        if (k === 'Escape'){ S.from = 'table'; S.st = 'confirm'; return; }
        if (!S.H || S.H.over || S.H.toAct !== 0) return;
        const sel = S.optIdx, rz = S.raiseIdx;
        if (k === 'ArrowUp' || k === 'w' || k === 'W') S.optIdx = Math.max(0, sel - 1);
        else if (k === 'ArrowDown' || k === 's' || k === 'S') S.optIdx = Math.min(3, sel + 1);
        else if (k === 'ArrowLeft' || k === 'a' || k === 'A') S.raiseIdx = (rz + 3) % 3;
        else if (k === 'ArrowRight' || k === 'd' || k === 'D') S.raiseIdx = (rz + 1) % 3;
        else if (k === 'Enter'){
          const H = S.H, P = H.players[0];
          if (P.folded || (P.allin && needOf(H, 0) <= 0)) return;
          const ts = raiseTargets();
          if (sel === 0) doAct(0, 'f', 0);
          else if (sel === 1) doAct(0, 'c', 0);
          else {
            let n = ts[S.raiseIdx];
            if (n <= H.toMatch && P.chips > 0) n = H.toMatch + H.minRaise;  // 额不够: 最小加注/全下
            doAct(0, 'r', n);
          }
        }
        return;
      case 'result':
        if (k === 'Enter'){
          S.button = (S.button + 1) % 4;
          aiStartHand();
        }
        else if (k === 'Escape') S.st = 'confirm';
        return;
      case 'confirm':
        if (k === 'Enter') ARCADE.back();
        else if (k === 'Escape') S.st = S.from;
        return;
    }
  }

  /* ============================================================
   * update
   * ============================================================ */
  function update(dt){
    S.t += dt;
    U.t += dt;
    if (S.msgT > 0) S.msgT -= dt;

    if (S.st === 'table' && S.H && !S.H.over){
      const H = S.H;
      if (H.toAct !== S.lastActor){
        S.lastActor = H.toAct;
        syncTimers();
        if (H.toAct === 0) S.optIdx = 1;   // 轮到自己默认停在"跟注/过牌", 避免回车误弃
      }
      if (H.toAct === 0){
        S.humT -= dt;
        if (S.humT <= 0){                       // 超时: 能过牌就过, 否则弃
          const a = humanNeed() === 0 ? 'c' : 'f';
          flash('TIME OUT - AUTO ' + (a === 'c' ? 'CHECK' : 'FOLD'));
          doAct(0, a, 0);
        }
      } else {
        S.aiT -= dt;
        if (S.aiT <= 0){
          const d = aiDecide(H, H.toAct, S.lv);
          say(NAMES_AI[H.toAct], d.a === 'f' ? 'FOLDS' : d.a === 'c' ? (needOf(H, H.toAct) === 0 ? 'CHECKS' : 'CALLS') : 'RAISES');
          doAct(H.toAct, d.a, d.n);
        }
      }
    }
  }

  /* ============================================================
   * 绘制
   * ============================================================ */
  function rrect(x, y, w, h, r){
    oc.beginPath();
    oc.moveTo(x + r, y);
    oc.lineTo(x + w - r, y); oc.lineTo(x + w, y + r);
    oc.lineTo(x + w, y + h - r); oc.lineTo(x + w - r, y + h);
    oc.lineTo(x + r, y + h); oc.lineTo(x, y + h - r);
    oc.lineTo(x, y + r); oc.closePath();
  }

  /* ---- 美化用的纯视觉素材 (不参与规则) ---- */
  let _felt = null;
  function feltPat(){
    if (_felt) return _felt;
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d');
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++){
      const v = (x * 7 + y * 13 + ((x * y) % 5) * 3) % 11;
      if (v === 0){ g.fillStyle = 'rgba(200,230,255,.030)'; g.fillRect(x, y, 1, 1); }
      else if (v === 1){ g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(x, y, 1, 1); }
    }
    _felt = oc.createPattern(c, 'repeat');
    return _felt;
  }
  function drawChipStack(x, y, n){
    const cs = [MAG, CYAN, YEL];
    const cnt = Math.max(1, n || 3);
    for (let i = cnt - 1; i >= 0; i--){
      const yy = y - i * 3;
      oc.fillStyle = 'rgba(0,0,0,.40)'; oc.fillRect(x + 1, yy + 2, 9, 3);
      oc.fillStyle = cs[i % cs.length]; oc.fillRect(x, yy, 9, 3);
      oc.fillStyle = 'rgba(255,255,255,.45)'; oc.fillRect(x, yy, 9, 1);
    }
  }
  function textW(str, sc){
    /* 中文实宽 = 位图边长(size+2), 与 drawTextCJK 的字进位一致, 否则右对齐会算短 */
    const cjkW = (sc >= 2 ? Math.max(14, 7 * sc) : 14) + 2;
    let w = 0;
    for (const ch of String(str)) w += /[\u3400-\u4dbf\u4e00-\u9fff]/.test(ch) ? cjkW : 6 * sc;
    return w;
  }

  /* 花色像素徽记: 在 N x N 网格上按形状方程逐格采样, 得到硬边像素轮廓,
     比 7x7 粗糙点阵细腻、又不像矢量那样丢像素味; 外圈压暗一格做描边。 */
  function triHit(u, v, ax, ay, bx, by, cx, cy){
    const d1 = (u - bx) * (ay - by) - (ax - bx) * (v - by);
    const d2 = (u - cx) * (by - cy) - (bx - cx) * (v - cy);
    const d3 = (u - ax) * (cy - ay) - (cx - ax) * (v - ay);
    const neg = (d1 < 0) || (d2 < 0) || (d3 < 0), pos = (d1 > 0) || (d2 > 0) || (d3 > 0);
    return !(neg && pos);
  }
  function hitHeart(u, v, w){
    const r = 0.54 * w, dx = 0.42 * w;
    const a = (u + dx) * (u + dx) + (v + 0.32) * (v + 0.32) <= r * r;
    const b = (u - dx) * (u - dx) + (v + 0.32) * (v + 0.32) <= r * r;
    return a || b || triHit(u, v, -0.96 * w, -0.16, 0.96 * w, -0.16, 0, 1.0);
  }
  function suitHit(su, u, v){
    if (su === 'D') return Math.abs(u) / 0.84 + Math.abs(v) <= 1;
    if (su === 'H') return hitHeart(u, v, 1);
    if (su === 'S'){
      if (triHit(u, v, 0, -1.02, -0.94, 0.18, 0.94, 0.18)) return true;
      if ((u + 0.44) * (u + 0.44) + (v - 0.02) * (v - 0.02) <= 0.25) return true;
      if ((u - 0.44) * (u - 0.44) + (v - 0.02) * (v - 0.02) <= 0.25) return true;
      const t = Math.min(1, Math.max(0, (v - 0.12) / 0.88));
      const w = 0.22 - 0.08 * t, f = v > 0.84 ? 0.09 : 0;
      return v > 0.12 && v <= 1.0 && Math.abs(u) <= w + f;
    }
    const r = 0.42;
    if (u * u + (v + 0.50) * (v + 0.50) <= r * r) return true;
    if ((u + 0.48) * (u + 0.48) + (v - 0.06) * (v - 0.06) <= r * r) return true;
    if ((u - 0.48) * (u - 0.48) + (v - 0.06) * (v - 0.06) <= r * r) return true;
    const w = 0.16 - 0.03 * Math.max(0, v - 0.30), f = v > 0.88 ? 0.10 : 0;
    return v > 0.30 && v <= 1.0 && Math.abs(u) <= w + f;
  }
  function suitMask(su, N){
    const m = [];
    for (let gy = 0; gy < N; gy++){
      const row = [];
      for (let gx = 0; gx < N; gx++)
        row.push(suitHit(su, (gx + 0.5) / N * 2 - 1, (gy + 0.5) / N * 2 - 1));
      m.push(row);
    }
    return m;
  }
  function shade(hex, f){
    const n = parseInt(hex.slice(1), 16);
    return 'rgb(' + Math.round(((n >> 16) & 255) * f) + ',' + Math.round(((n >> 8) & 255) * f) + ',' + Math.round((n & 255) * f) + ')';
  }
  /* 点数按 5x7 点阵裁掉空白左右列后拼接, "10" 两字符也能塞进花色内部 */
  function rankBits(rank){
    const parts = []; let total = 0;
    for (const ch of rank){
      const gl = FONT5X7[ch] || [], cols = [];
      for (let c = 0; c < 5; c++){
        let any = false;
        for (let r = 0; r < 7; r++) if (gl[r] & (16 >> c)) any = true;
        if (any) cols.push(c);
      }
      if (!cols.length) cols.push(2);
      parts.push({ gl, cols }); total += cols.length + 2;
    }
    total -= 2;
    const bits = [];
    for (let y = 0; y < 7; y++) bits.push(new Array(Math.max(1, total)).fill(false));
    let ox = 0;
    parts.forEach(p => {
      p.cols.forEach((c, ci) => {
        for (let r = 0; r < 7; r++) if (p.gl[r] & (16 >> c)) bits[r][ox + ci] = true;
      });
      ox += p.cols.length + 2;
    });
    return { bits, w: Math.max(1, total), h: 7 };
  }
  const RANK_DY = { H: 1, S: 1, D: 0, C: 1 };
  const SPRITE_CACHE = {};
  function suitSprite(su, rank, big){
    const N = big ? 23 : 19;
    const key = su + '|' + rank + '|' + N;
    if (SPRITE_CACHE[key]) return SPRITE_CACHE[key];
    const sty = SUIT_STYLE[su] || SUIT_STYLE.S, m = suitMask(su, N);
    const cv = document.createElement('canvas');
    cv.width = N; cv.height = N;
    const g = cv.getContext('2d');
    const rim = shade(sty.ink, 0.45);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++){
      if (m[y][x]) continue;
      const near = (x > 0 && m[y][x - 1]) || (x < N - 1 && m[y][x + 1]) ||
                   (y > 0 && m[y - 1][x]) || (y < N - 1 && m[y + 1][x]);
      if (near){ g.fillStyle = rim; g.fillRect(x, y, 1, 1); }
    }
    g.fillStyle = sty.ink;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (m[y][x]) g.fillRect(x, y, 1, 1);
    if (rank){
      const rb = rankBits(rank);
      const dx = Math.round((N - rb.w) / 2), dy = Math.round((N - rb.h) / 2 + (RANK_DY[su] || 0));
      g.fillStyle = sty.inner;
      for (let y = 0; y < rb.h; y++) for (let x = 0; x < rb.w; x++)
        if (rb.bits[y][x]) g.fillRect(dx + x, dy + y, 1, 1);
    }
    SPRITE_CACHE[key] = cv;
    return cv;
  }

  function drawCard(x, y, face, card, big){
    const w = big ? 30 : 24, h = big ? 42 : 34;
    if (face){
      const c = card >> 2, s = card & 3;
      const su = SUITS[s], sty = SUIT_STYLE[su] || SUIT_STYLE.S;
      oc.fillStyle = PAL[4]; oc.fillRect(x, y, w, h);
      oc.fillStyle = sty.edge;
      oc.fillRect(x, y, w, 1); oc.fillRect(x, y + h - 1, w, 1); oc.fillRect(x, y, 1, h); oc.fillRect(x + w - 1, y, 1, h);
      oc.fillStyle = sty.inner;
      oc.fillRect(x + 2, y + 2, w - 4, h - 4);
      // 整张牌 = 一枚像素花色徽记, 中心镂出点数
      const sp = suitSprite(su, RANKS[c], big);
      oc.imageSmoothingEnabled = false;
      oc.drawImage(sp, Math.round(x + w / 2 - sp.width / 2), Math.round(y + h / 2 - sp.height / 2));
    } else {
      oc.fillStyle = '#0e2438'; oc.fillRect(x, y, w, h);
      oc.fillStyle = CYAN; oc.fillRect(x, y, w, 1); oc.fillRect(x, y + h - 1, w, 1); oc.fillRect(x, y, 1, h); oc.fillRect(x + w - 1, y, 1, h);
      oc.fillStyle = EDGE;
      for (let d = 0; d < w + h; d += 6){
        oc.fillRect(x + Math.max(0, d - h + 2), y + Math.max(0, 2 - d + h - 2) >= h ? y : y + Math.min(h - 3, Math.max(0, d)) - (h - 3), 2, 2);
      }
      oc.fillStyle = '#123152'; oc.fillRect(x + w / 2 - 4, y + h / 2 - 4, 8, 8);
      oc.fillStyle = CYAN; oc.fillRect(x + w / 2 - 2, y + h / 2 - 2, 4, 4);
    }
  }
  // 大字版 (结果面板用): 2x 点阵
  function drawTextBig(ctx, str, x, y, sc, col){
    const chars = String(str).toUpperCase();
    ctx.fillStyle = col;
    for (let i = 0; i < chars.length; i++){
      const gl = FONT5X7[chars[i]];
      if (!gl) continue;
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++)
        if (gl[r] & (16 >> c)) ctx.fillRect(x + i * 6 * sc + c * sc, y + r * sc, sc, sc);
    }
  }

  function seatPos(){
    if (U.st === 'play' || U.st === 'result') return U.n >= 4 ? POS4 : U.n === 3 ? POS3 : POS2;
    return POS4;
  }

  function drawTable(){
    const isNet = U.st === 'play' || U.st === 'result';
    const n = isNet ? U.n : 4;
    const base = n >= 4 ? POS4 : n === 3 ? POS3 : POS2;
    /* 联机: 自己的座位永远排在屏幕下方 (视角随座位旋转).
       base 已是"相对方位表", 不能再按 myS 轮转一次 —— 之前 POS 构建和 viewOf 各转一次,
       两次抵消, 结果后加入的人会看到自己坐在左侧/上方 */
    const POS = base;
    const myS = isNet ? (U.seat >= 0 ? U.seat : 0) : 0;
    const viewOf = i => (i - myS + n) % n;
    const H = S.H;
    const chips = isNet ? U.chips : S.chips;
    const bets = isNet ? U.bet : (H ? H.players.map(P => P.bet) : [0, 0, 0, 0]);
    const board = isNet ? U.board : (H ? H.board : []);
    const street = isNet ? U.street : (H ? H.street : 0);
    const pot = isNet ? (U.potNow != null ? U.potNow : uMaxBet()) : (H ? livePot(H) : 0);
    const maxBet = isNet ? uMaxBet() : (H ? H.toMatch : 0);
    const toAct = isNet ? U.toAct : (H && !H.over ? H.toAct : -1);
    const over = isNet ? U.over : (H ? H.over : false);
    const names = isNet ? null : NAMES_AI;

    oc.fillStyle = FELT; oc.fillRect(0, 0, OX, OY);
    oc.fillStyle = feltPat(); oc.fillRect(0, 0, OX, OY);

    /* 桌面: 钢板外沿 + 绿绒台面 + 阶梯聚光(色块分层, 不用渐变) + 四角铆钉 */
    oc.fillStyle = '#0a1a1b'; rrect(92, 58, 346, 240, 22); oc.fill();
    oc.save(); rrect(96, 62, 338, 232, 18); oc.clip();
    oc.fillStyle = '#0b221f'; oc.fillRect(96, 62, 338, 232);
    /* 四圈同心色阶: 越靠中心越亮, 边界是硬边, 保持像素观感 */
    oc.fillStyle = '#0d2925'; rrect(104, 70, 322, 216, 16); oc.fill();
    oc.fillStyle = '#0f302a'; rrect(122, 88, 286, 180, 14); oc.fill();
    oc.fillStyle = '#113930'; rrect(150, 112, 230, 132, 12); oc.fill();
    oc.fillStyle = feltPat(); oc.fillRect(96, 62, 338, 232);
    // 角落压暗: 四边各来一条 2px 暗带, 替掉平滑暗角
    oc.fillStyle = 'rgba(0,0,0,.30)'; oc.fillRect(96, 62, 338, 3); oc.fillRect(96, 291, 338, 3);
    oc.fillStyle = 'rgba(0,0,0,.20)'; oc.fillRect(96, 62, 3, 232); oc.fillRect(431, 62, 3, 232);
    // 台面烫印 (不走 i18n, 保持英文标牌味)
    oc.globalAlpha = .05;
    drawTextBig(oc, "TEXAS HOLD'EM", 148, 240, 3, '#9fe6c8');
    oc.globalAlpha = 1;
    oc.restore();
    oc.strokeStyle = '#153c46'; oc.lineWidth = 4; rrect(96, 62, 338, 232, 18); oc.stroke();
    oc.strokeStyle = 'rgba(34,224,255,.26)'; oc.lineWidth = 1; rrect(100.5, 66.5, 329, 223, 15); oc.stroke();
    oc.fillStyle = 'rgba(34,224,255,.40)';
    for (const [rx, ry] of [[104, 70], [424, 70], [104, 282], [424, 282]]) oc.fillRect(rx, ry, 3, 3);

    /* 顶栏信息: 屏幕顶部会被机台边框压掉几像素, 所以整行放到 y=44 的黑区,
       彻底离开危险区; 左盲注 / 右街道名, 中间留给顶部座位卡 */
    drawChipStack(6, 52, 2);
    drawText(oc, 'BLD ' + SB_A + '/' + BB_A, 22, 44, 1, 2, 'left');
    const stName = (window.I18N ? (I18N.T(STREETS[Math.min(street, 3)]) || STREETS[Math.min(street, 3)]) : STREETS[Math.min(street, 3)]);
    drawText(oc, STREETS[Math.min(street, 3)], 522 - textW(stName, 1), 44, 1, isNet ? 15 : 4, 'left');
    if (isNet) drawText(oc, 'ROOM ' + U.code, 120, 44, 1, 15, 'left');
    // 按钮位: 挂在座位卡左上外沿, 四方位都不会被卡面和辉光盖住
    const bp = POS[viewOf(isNet ? U.button : (H ? H.button : 0))] || POS[0];
    oc.fillStyle = YEL;
    oc.fillRect(bp[0] - 18, bp[1] + 40, 12, 10);
    drawText(oc, 'D', bp[0] - 14, bp[1] + 41, 1, 0, 'left');

    // 公共牌: 空位画虚线坑位, 已发牌带投影
    for (let i = 0; i < 5; i++){
      const x = 180 + i * 34, y = 138;
      if (i < board.length){
        oc.fillStyle = 'rgba(0,0,0,.45)'; oc.fillRect(x + 2, y + 3, 30, 42);
        drawCard(x, y, true, board[i], true);
      } else {
        oc.fillStyle = 'rgba(3,10,14,.75)'; oc.fillRect(x, y, 30, 42);
        oc.fillStyle = 'rgba(34,224,255,.05)'; oc.fillRect(x + 1, y + 1, 28, 40);
        oc.strokeStyle = '#16394a'; oc.lineWidth = 1; oc.strokeRect(x + 0.5, y + 0.5, 29, 41);
        oc.fillStyle = 'rgba(34,224,255,.22)'; oc.fillRect(x + 14, y + 19, 2, 6); oc.fillRect(x + 12, y + 21, 6, 2);
      }
    }
    // 底池: 底衬 + 筹码堆 + 放大数字
    oc.fillStyle = 'rgba(2,10,14,.55)'; rrect(196, 190, 138, 26, 7); oc.fill();
    oc.strokeStyle = 'rgba(248,216,72,.22)'; oc.lineWidth = 1; rrect(196.5, 190.5, 137, 25, 7); oc.stroke();
    drawText(oc, 'POOL ' + pot, 0, 195, 2, 10, 'center');
    drawText(oc, 'MAX BET ' + maxBet, 0, 220, 1, maxBet > 0 ? 3 : 1, 'center');

    // 座位
    for (let i = 0; i < n; i++){
      const p = POS[isNet ? viewOf(i) : i];
      const x = p[0], y = p[1];
      const isMe = isNet ? i === U.seat : i === 0;
      const off = isNet && U.off[i];
      const folded = isNet ? !!U.fold[i] : (H ? H.players[i].folded : false);
      const allin = !isNet && H ? H.players[i].allin && H.players[i].bet > 0 : (isNet && !folded && !off && bets[i] > 0 && chips[i] === 0);
      // 席位: 深色玻璃板 + 左侧身份色条 + 当前行动者呼吸描边
      oc.fillStyle = 'rgba(3,9,14,.55)'; rrect(x + 2, y + 3, 108, 52, 6); oc.fill();
      oc.fillStyle = 'rgba(6,14,20,.92)'; rrect(x, y, 108, 52, 6); oc.fill();
      oc.fillStyle = isMe ? '#1a90b8' : (i === toAct ? '#c8a020' : '#1d3a4e');
      oc.fillRect(x, y + 3, 3, 46);
      if (i === toAct && !over){
        oc.strokeStyle = 'rgba(34,224,255,.14)'; oc.lineWidth = 4; rrect(x - 1.5, y - 1.5, 111, 55, 7); oc.stroke();
        oc.strokeStyle = CYAN; oc.lineWidth = 1; rrect(x + 0.5, y + 0.5, 107, 51, 6); oc.stroke();
      } else {
        oc.strokeStyle = isMe ? '#1e5f7a' : EDGE; oc.lineWidth = 1;
        rrect(x + 0.5, y + 0.5, 107, 51, 6); oc.stroke();
      }
      const nm = isNet ? ('P' + (i + 1) + (i === U.seat ? (window.I18N ? I18N.T('(YOU)') : '(YOU)') : '')) : NAMES_AI[i];
      drawText(oc, nm.slice(0, 16), x + 9, y + 5, 1, isMe ? 15 : 2, 'left');
      drawText(oc, String(chips[i] || 0), x + 9, y + 16, 2, chips[i] < SB_A ? 8 : 10, 'left');
      /* 中文状态词是 14px 位图, 行高比 7px 点阵大一倍; 三行排下来必须压紧,
         否则"托管/已弃牌"会盖住上面的筹码数字 */
      if (folded) drawText(oc, 'FOLDED', x + 9, y + 35, 1, 8, 'left');
      else if (off) drawText(oc, 'OFFLINE', x + 9, y + 35, 1, 8, 'left');
      else if (isNet && U.auto[i]) drawText(oc, 'AUTO', x + 9, y + 35, 1, (Math.floor(S.t * 3) % 2 === 0) ? 10 : 3, 'left');
      else if (allin) drawText(oc, 'ALL IN', x + 9, y + 35, 1, 8, 'left');
      else if (bets[i] > 0) drawText(oc, 'BET ' + bets[i], x + 9, y + 35, 1, 10, 'left');
      // 对手牌背 (自己的底牌在下方 HUD, 座位上不重复显示); 弃牌/掉线的人不再露牌背
      if (!folded && !off && (isNet ? i !== U.seat : i !== 0)){
        const cx2 = x + 75, cy2 = y + 9;
        /* 24x34 的牌背贴到卡右沿会盖住圆角与边框, 看着像戳出卡片;
           按卡面圆角裁一下, 牌背就规规矩矩待在框里 */
        oc.save(); rrect(x + 2, y + 2, 104, 48, 5); oc.clip();
        for (let c2 = 0; c2 < 2; c2++) drawCard(cx2 + c2 * 8, cy2 + c2 * 3, false, 0, false);
        oc.restore();
      }
      // 行动倒计时环
      if (i === toAct && !over){
        let frac = 1, timeMax;
        if (isNet){
          timeMax = NET_TIME;
          frac = 1 - Math.min(1, (performance.now() - U.lastEvT) / (NET_TIME * 1000));
        } else {
          timeMax = HUMAN_TIME;
          frac = i === 0 ? Math.max(0, S.humT / HUMAN_TIME) : 1;
        }
        const barW = Math.max(2, Math.round(100 * frac));
        oc.fillStyle = 'rgba(255,255,255,.06)'; oc.fillRect(x + 4, y + 48, 100, 3);
        oc.fillStyle = frac > 0.3 ? CYAN : MAG;
        oc.fillRect(x + 4, y + 48, barW, 3);
      }
    }

    /* 提示/消息: 单独垫一层深色底衬, 免得压在台面烫印上读不出来;
       联机的"重连中"原本紧跟这行(244/258), 两者会挤在一起, 所以把状态行再往下挪 12px */
    if (S.msgT > 0){
      const tw2 = textW(S.msg, 2) + 14;
      const bx2 = Math.round((OX - tw2) / 2);
      oc.fillStyle = 'rgba(2,10,14,.78)'; oc.fillRect(bx2, 240, tw2, 20);
      oc.strokeStyle = 'rgba(34,224,255,.30)'; oc.lineWidth = 1; oc.strokeRect(bx2 + .5, 240.5, tw2 - 1, 19);
      drawText(oc, S.msg, 0, 243, 2, 15, 'center');
    }
    if (isNet && U.err) drawText(oc, U.err, 0, 268, 2, 8, 'center');
  }

  function drawMyCards(big){
    const hole = U.st === 'play' || U.st === 'result' ? U.hole : (S.H ? S.H.players[0].hole : []);
    const x = big ? 16 : 16, y = big ? 386 : 388;
    if (hole.length < 2){
      oc.fillStyle = '#0e1826'; oc.fillRect(x, y, 30, 42); oc.fillRect(x + 34, y, 30, 42);
      return;
    }
    drawCard(x, y, true, hole[0], big);
    drawCard(x + 34, y, true, hole[1], big);
  }

  function drawActionBar(){
    const isNet = U.st === 'play';
    const H = S.H;
    const acting = isNet ? (U.toAct === U.seat && !U.over) : (!isNet && H && !H.over && H.toAct === 0 && S.st === 'table');
    // 底栏
    oc.fillStyle = 'rgba(6,12,20,.9)'; oc.fillRect(0, 376, OX, 64);
    oc.fillStyle = 'rgba(34,224,255,.18)'; oc.fillRect(0, 376, OX, 1);

    drawMyCards(true);
    drawText(oc, 'HOLE', 88, 386, 1, 2, 'left');
    /* 中文这份提示比英文长一倍, 左对齐会被画布右边缘切掉半截;
       先量出译文宽度再右对齐到 524, 任何语言都不会出界 */
    const hintSrc = 'A/D SIZE - UP/DN PICK - ENTER';
    const hintTxt = window.I18N ? (I18N.T(hintSrc) || hintSrc) : hintSrc;
    drawText(oc, hintSrc, Math.max(120, 524 - textW(hintTxt, 1)), 380, 1, 1, 'left');

    if (!acting){
      const W = s => (window.I18N ? (I18N.T(s) || s) : s);
      let m;
      if (isNet){
        if (U.dead) m = W('CONNECTION LOST');
        else if (U.toAct === -1) m = W('HAND ENDS');
        else if (U.toAct === U.seat) m = W('YOUR TURN');
        else if (U.off[U.toAct]) m = 'P' + (U.toAct + 1) + ' ' + W('AUTO-PLAY');
        else m = 'P' + (U.toAct + 1) + ' ' + W('THINKING');
      } else {
        m = !H ? W('DEALING...') : H.over ? W('HAND OVER') : (H.toAct === 0 ? W('YOUR TURN') : NAMES_AI[H.toAct] + ' ' + W('THINKING'));
      }
      drawText(oc, m, 0, 404, 2, 15, 'center');
      return;
    }

    // 加注额预览
    const ts = isNet ? netRaiseTargets() : raiseTargets();
    const sizeNames = ['1/2 POT', 'POT', 'ALL IN'];
    const showSel = S.optIdx === 2 || S.optIdx === 3;
    if (showSel) drawText(oc, 'RAISE: ' + sizeNames[S.raiseIdx] + ' (TO ' + ts[S.raiseIdx === 2 ? 2 : S.raiseIdx] + ')', 0, 392, 1, S.raiseIdx === 2 ? 8 : 10, 'center');

    const need = isNet ? uMaxBet() - (U.bet[U.seat] || 0) : humanNeed();
    const btns = ['FOLD', need > 0 ? 'CALL ' + Math.min(need, isNet ? U.chips[U.seat] : S.H.players[0].chips) : 'CHECK', 'RAISE', 'ALL IN'];
    const bx = 91, bw = 82, gap = 7, by = 404, bh = 28;
    for (let i = 0; i < 4; i++){
      const x = bx + i * (bw + gap);
      const on = S.optIdx === i;
      oc.fillStyle = 'rgba(0,0,0,.55)'; oc.fillRect(x + 1, by + 2, bw, bh);          // 投影
      oc.fillStyle = on ? '#0f4a60' : '#0a1a24'; oc.fillRect(x, by, bw, bh);          // 面板
      /* 立体渐变用两条硬边色带模拟, 不做平滑过渡 */
      oc.fillStyle = on ? '#1d7592' : '#12303f'; oc.fillRect(x, by + 1, bw, 3);
      oc.fillStyle = on ? '#0b3040' : '#071320'; oc.fillRect(x, by + bh - 4, bw, 3);
      oc.fillStyle = on ? 'rgba(190,245,255,.75)' : 'rgba(90,130,160,.28)'; oc.fillRect(x, by, bw, 1);
      oc.fillStyle = 'rgba(0,0,0,.65)'; oc.fillRect(x, by + bh - 1, bw, 1);
      oc.strokeStyle = on ? CYAN : '#1b4256'; oc.lineWidth = 1;
      oc.strokeRect(x + 0.5, by + 0.5, bw - 1, bh - 1);
      const label = i === 0 ? btns[0] : i === 1 ? btns[1] : i === 2 ? 'RAISE' : 'ALL IN';
      const shown = window.I18N ? (I18N.T(label) || label) : label;
      const tw = textW(shown, 1);
      drawText(oc, label, Math.round(x + (bw - tw) / 2), by + 10, 1, on ? 15 : 3, 'left');
    }
  }

  function drawResult(){
    const isNet = U.st === 'result';
    const res = isNet ? U.result : S.H.result;
    oc.fillStyle = 'rgba(0,0,0,.74)'; oc.fillRect(0, 0, OX, OY);
    const px = 115, py = 118, pw = 300, ph = 200;
    oc.fillStyle = '#0a1018'; oc.fillRect(px, py, pw, ph);
    oc.strokeStyle = CYAN; oc.lineWidth = 2; oc.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
    oc.fillStyle = YEL; oc.fillRect(px, py, pw, 3);

    if (!res || !res.pots || !res.pots.length){
      drawText(oc, 'HAND OVER', 0, 200, 2, 4, 'center');
      drawText(oc, 'ENTER = NEXT HAND   ESC = MENU', 0, 372, 2, 15, 'center');
      return;
    }
    let ty = py + 22;
    const main = res.pots[res.pots.length - 1];
    const hands = res.hands || [];
    if (!main || !main.winners || !main.winners.length){
      drawText(oc, 'HAND OVER', 0, 200, 2, 4, 'center');
      return;
    }
    const split = main.winners.length > 1;
    /* “赢家”是 17 画的复杂字, 14px 位图会把里面的点笔吞掉; 标题用 3 倍档(21px)重画 */
    drawText(oc, split ? 'SPLIT POT' : 'WINNER', 0, ty, 3, 4, 'center'); ty += 26;
    for (const w of main.winners){
      const nm = isNet ? 'P' + (w + 1) + (w === U.seat ? ' ' + (window.I18N ? (I18N.T('(YOU)') || '(YOU)') : '(YOU)') : '') : NAMES_AI[w];
      const hand = hands.find(h => h.i === w);
      drawText(oc, nm + '  +' + Math.floor(main.amt / main.winners.length), 0, ty, 2, w === (isNet ? U.seat : 0) ? 10 : 15, 'center');
      if (hand) drawText(oc, hand.name, 0, ty + 20, 2, 4, 'center');
      // 赢家底牌: 只有真摊牌才有牌可看, 靠别人弃牌赢的不能亮牌
      const canShow = hand && hand.hole && hand.hole.length >= 2;
      if (canShow && ty + 92 <= py + ph - 6){
        drawCard(232, ty + 40, true, hand.hole[0], true);
        drawCard(268, ty + 40, true, hand.hole[1], true);
        ty += 90;
      } else {
        ty += 40;
      }
      if (ty > py + ph - 26) break;
    }
    // 边池: 逐层列出, 每层把所有赢家都写上(之前只取第一个, 平分时看不全)
    if (res.pots.length > 1){
      const side = res.pots.slice(0, -1);
      for (let k = 0; k < side.length; k++){
        const p = side[k];
        const who = p.winners.map(w => 'P' + (w + 1)).join('/');
        drawText(oc, 'SIDE POTS: ' + p.amt + ' -> ' + who, 0, py + ph - 18 - (side.length - 1 - k) * 16, 1, 2, 'center');
      }
    } else {
      /* 单一底池: 补一行总额, 面板下半截不再空着 */
      drawText(oc, 'POOL ' + res.pots.reduce((s, p) => s + p.amt, 0), 0, py + ph - 18, 1, 2, 'center');
    }
    if (isNet){
      if (U.dead){
        drawText(oc, 'CONNECTION LOST', 0, 372, 2, 8, 'center');
        drawText(oc, 'ESC = LEAVE ROOM', 0, 394, 1, 2, 'center');
      } else {
        drawText(oc, (U.host === U.seat || (U.host < 0 && U.seat === 0)) ? 'ENTER = START NEXT HAND' : 'ENTER = WAIT FOR HOST', 0, 372, 2, 15, 'center');
        drawText(oc, 'ESC = LEAVE ROOM', 0, 394, 1, 2, 'center');
      }
      /* 报错放在面板内: 原来画在 y=334, 正好压在下方座位卡上, 还和外层
         的 360 再画一遍重影。断开提示已有单独一行, 这里不重复画 */
      if (U.err && !U.dead) drawText(oc, U.err, 0, 300, 2, 8, 'center');
    } else {
      drawText(oc, 'ENTER = NEXT HAND   ESC = MENU', 0, 372, 2, 15, 'center');
      drawText(oc, 'AI: ' + LV_NAME[S.lv], 0, 394, 1, 2, 'center');
    }
  }

  function draw(){
    switch (S.st) {
      case 'title': {
        oc.fillStyle = PAL[0]; oc.fillRect(0, 0, OX, OY);
        oc.fillStyle = FELT; oc.fillRect(30, 60, OX - 60, 320);
        oc.strokeStyle = CYAN; oc.lineWidth = 2; oc.strokeRect(31, 61, OX - 62, 318);
        drawCard(235, 100, true, 14 * 4 + 1, true);
        drawCard(272, 112, true, 13 * 4 + 2, true);
        drawText(oc, "TEXAS HOLD'EM", 0, 168, 3, 10, 'center');
        drawText(oc, 'NO-LIMIT ' + SB_A + '/' + BB_A + ' · ' + (window.I18N ? I18N.T('START') : 'START') + ' ' + START_CHIPS + ' · ' + (window.I18N ? I18N.T('BROKE-REBUY') : 'BROKE-REBUY'), 0, 196, 1, 2, 'center');
        const opts = ['SINGLE VS 3 CPU', 'ONLINE 2-4P', 'AI LEVEL: ' + LV_NAME[S.lv], 'HOW TO PLAY'];
        for (let i = 0; i < 4; i++){
          const on = S.menuIdx === i;
          const y = 222 + i * 30;
          if (on && Math.floor(S.t * 3) % 2 === 0) drawText(oc, '>', 150, y, 2, 15, 'left');
          drawText(oc, opts[i], 0, y, 2, on ? 10 : 3, 'center');
        }
        drawText(oc, 'UP/DOWN + ENTER', 0, 342, 1, 2, 'center');
        drawText(oc, 'ESC = BACK', 0, 361, 1, 2, 'center');
        blit();
        return;
      }
      case 'net': {
        if (U.st === 'play' || U.st === 'result'){
          drawTable();
          if (U.st === 'play') drawActionBar();
          if (U.st === 'result') drawResult();
          } else drawNetScreen();
        blit();
        return;
      }
      case 'help': {
        oc.fillStyle = PAL[0]; oc.fillRect(0, 0, OX, OY);
        oc.fillStyle = FELT; oc.fillRect(20, 20, OX - 40, OY - 40);
        oc.strokeStyle = EDGE; oc.lineWidth = 2; oc.strokeRect(21, 21, OX - 42, OY - 42);
        drawText(oc, '玩法说明  ' + (S.helpPage + 1) + '/3', 0, 32, 2, 10, 'center');
        const lines = HELP[S.helpPage];
        for (let i = 0; i < lines.length; i++){
          drawText(oc, lines[i], 44, 112 + i * 30, 1, 15, 'left');
        }
        drawText(oc, '< > 翻页    ENTER / ESC 返回', 0, 396, 1, 2, 'center');
        blit();
        return;
      }
      case 'confirm': {
        if (S.from === 'table') drawTable();
        else if (S.from === 'result') { drawTable(); drawResult(); }
        else { oc.fillStyle = PAL[0]; oc.fillRect(0, 0, OX, OY); }
        oc.fillStyle = 'rgba(0,0,0,.78)'; oc.fillRect(0, 0, OX, OY);
        drawText(oc, 'QUIT TO MENU?', 0, 168, 4, 10, 'center');
        drawText(oc, 'ENTER = YES   ESC = NO', 0, 232, 2, 4, 'center');
        blit();
        return;
      }
      case 'result':
        drawTable();
        drawResult();
        blit();
        return;
      default: {
        // table (单机对局中)
        drawTable();
        drawActionBar();
        blit();
      }
    }
  }

  function drawNetScreen(){
    oc.fillStyle = PAL[0]; oc.fillRect(0, 0, OX, OY);
    oc.fillStyle = FELT; oc.fillRect(60, 80, OX - 120, 280);
    oc.strokeStyle = EDGE; oc.lineWidth = 2; oc.strokeRect(61, 81, OX - 122, 278);
    const dots = '.'.repeat(1 + Math.floor(U.t * 2) % 3);
    if (U.st === 'menu'){
      drawText(oc, 'POKER ONLINE', 0, 120, 3, 10, 'center');
      for (let i = 0; i < 2; i++){
        const on = U.idx === i;
        const y = 200 + i * 40;
        if (on && Math.floor(U.t * 3) % 2 === 0) drawText(oc, '>', 150, y, 2, 15, 'left');
        drawText(oc, i === 0 ? 'CREATE ROOM' : 'JOIN ROOM', 0, y, 2, on ? 10 : 3, 'center');
      }
      if (U.err) drawText(oc, U.err, 0, 300, 2, 8, 'center');
      drawText(oc, 'UP/DOWN + ENTER · ESC = BACK', 0, 336, 1, 2, 'center');
    } else if (U.st === 'join'){
      drawText(oc, 'ENTER ROOM CODE', 0, 120, 2, 4, 'center');
      for (let i = 0; i < 4; i++){
        const x = 175 + i * 46;
        oc.fillStyle = PAL[1]; oc.fillRect(x, 180, 38, 52);
        oc.fillStyle = PAL[2]; oc.fillRect(x + 2, 182, 34, 48);
        const ch = U.input[i];
        if (ch) drawText(oc, ch, x + 19 - 15, 192, 5, 10, 'left');
        else if (i === U.input.length && Math.floor(U.t * 4) % 2 === 0){ oc.fillStyle = YEL; oc.fillRect(x + 17, 222, 4, 4); }
      }
      if (U.err) drawText(oc, U.err, 0, 272, 2, 8, 'center');
      drawText(oc, 'TYPE 4 DIGITS + ENTER · ESC = BACK', 0, 336, 1, 2, 'center');
    } else if (U.st === 'wait'){
      drawText(oc, 'ROOM ' + (U.code || '....'), 0, 150, 3, 10, 'center');
      const dealing = U.err === 'DEALING...';
      if (U.err && !dealing){
        /* 被拒/连不上: 明确报错并给退出方式, 不能一直假装在连接 */
        drawText(oc, U.err, 0, 216, 2, 8, 'center');
        drawText(oc, 'ESC = BACK', 0, 336, 1, 1, 'center');
      } else {
        drawText(oc, (dealing ? 'DEALING' : 'CONNECTING') + dots, 0, 220, 2, 11, 'center');
        drawText(oc, 'ESC = CANCEL', 0, 336, 1, 1, 'center');
      }
    } else if (U.st === 'room'){
      drawText(oc, 'ROOM CODE', 0, 110, 2, 4, 'center');
      const sp = (U.code || '....').split('').join(' ');
      drawText(oc, sp, 0, 150, 6, 10, 'center');
      drawText(oc, 'SHARE THE CODE', 0, 216, 1, 2, 'center');
      drawText(oc, U.roomN + ' / 4 ' + (window.I18N ? I18N.T('PLAYERS') : 'PLAYERS'), 0, 240, 2, 15, 'center');
      if (U.seat === (U.host >= 0 ? U.host : 0) && U.roomN >= 2 && !U.inHand)
        drawText(oc, Math.floor(U.t * 2) % 2 === 0 ? 'PRESS ENTER TO START' : '', 0, 278, 2, 10, 'center');
      else drawText(oc, (window.I18N ? I18N.T('WAITING FOR MORE PLAYERS') : 'WAITING FOR MORE PLAYERS') + dots, 0, 278, 1, 2, 'center');
      drawText(oc, U.seat === (U.host >= 0 ? U.host : 0) ? 'ESC = CANCEL' : 'HOST WILL START · ESC = LEAVE', 0, 336, 1, 1, 'center');
    } else if (U.st === 'leave'){
      drawText(oc, 'LEAVE ROOM?', 0, 178, 3, 10, 'center');
      drawText(oc, 'ENTER = YES   ESC = NO', 0, 240, 2, 4, 'center');
    }
  }

  /* ---------------- 生命周期 ---------------- */
  function enter(){
    S.st = 'title'; S.menuIdx = 0; S.t = 0;
    S.H = null; S.msg = ''; S.msgT = 0;
    U.st = 'menu'; U.idx = 0; U.err = ''; U.code = ''; U.token = ''; U.seat = -1;
    U.input = ''; U.reC = 0; U.potNow = null;
    S.chips = [START_CHIPS, START_CHIPS, START_CHIPS, START_CHIPS];
    S.helpPage = 0; S.from = 'title';
  }

  function leave(){
    closeWs();
    U.st = 'menu';
    S.st = 'title'; S.H = null;
  }

  function keyup(){ /* 不需要持续按键 */ }

  return {
    enter, leave, update, draw, key, keyup,
    _engine: { makeDeck, shuffle, newHand, applyAction, advance, nextStreet, runOut, showdown, eval5, eval7, cmpKey, handName, livePot, sumBets, SB_A, BB_A, START_CHIPS },
    _U: U, _S: S,
  };
})();

ARCADE.register({
  id: 'poker',
  name: "TEXAS HOLD'EM",
  tag: 'CARD',
  enter: PKR.enter,
  leave: PKR.leave,
  update: PKR.update,
  draw: PKR.draw,
  key: PKR.key,
  keyup: PKR.keyup,
});
window.__PKR = PKR;
