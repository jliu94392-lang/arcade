/* ============================================================
 * 德州扑克 · 服务端牌局引擎 (与客户端 poker.js 同规则)
 * 牌: 整数 r*4+s (r 2..14, s 0..3)
 * 只做规则, 不碰网络
 * ============================================================ */
"use strict";

const SB_A = 10, BB_A = 20, START_CHIPS = 1000;
const RANKS = ['', '', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUITS = ['S', 'H', 'D', 'C'];
const HAND_NAMES = ['HIGH CARD', 'PAIR', 'TWO PAIR', 'TRIPS', 'STRAIGHT', 'FLUSH', 'QUADS', 'FULL HOUSE', 'STRAIGHT FLUSH'];
const STREETS = ['PREFLOP', 'FLOP', 'TURN', 'RIVER', 'SHOWDOWN'];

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
  else k = [0, uniq[0], uniq[1], uniq[2], uniq[3]];
  return k;
}

const C21 = (function(){
  const out = [];
  for (let a = 0; a < 3; a++) for (let b = a + 1; b < 4; b++) for (let c = b + 1; c < 5; c++)
    for (let d = c + 1; d < 6; d++) for (let e = d + 1; e < 7; e++) out.push([a, b, c, d, e]);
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
const sumBets = H => H.players.reduce((s, P) => s + P.bet, 0);
const livePot = H => H.pot + sumBets(H);
function activeAlive(H){ const out = []; for (let i = 0; i < H.n; i++){ const P = H.players[i]; if (!P.folded && !P.allin) out.push(i); } return out; }

function newHand(n, chips, button){
  const H = {
    n, button, street: 0, board: [], pot: 0, toMatch: 0, minRaise: BB_A,
    pending: 0, over: false, result: null, toAct: 0, streetStart: 0,
    players: chips.slice(0, n).map(c => ({ chips: c, bet: 0, commit: 0, hole: [], folded: false, allin: false })),
  };
  const deck = shuffle(makeDeck());
  for (let i = 0; i < n; i++) H.players[i].hole = [deck.pop(), deck.pop()];
  H.deck = deck;
  const sb = n === 2 ? button : (button + 1) % n;
  /* 单挑时按钮是小盲, 大盲必须是另一个座位; (button+2)%2 会算回按钮自己,
     导致两人桌把两个盲注都压在庄家身上 */
  const bb = n === 2 ? (button + 1) % n : (button + 2) % n;
  postBlind(H, sb, SB_A);
  postBlind(H, bb, BB_A);
  H.toMatch = Math.max(H.players[sb].bet, H.players[bb].bet);
  H.toAct = n === 2 ? button : sb;
  H.streetStart = sb;
  H.pending = activeAlive(H).length;
  return H;
}

function postBlind(H, i, amt){
  const P = H.players[i];
  const a = Math.min(P.chips, amt);
  P.chips -= a; P.bet += a; P.commit += a;
  if (P.chips === 0) P.allin = true;
}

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
  if (alive.length === 1){
    const w = H.players[alive[0]];
    const total = livePot(H);
    w.chips += total;
    H.over = true;
    H.result = { pots: [{ amt: total, winners: [alive[0]] }], hands: [{ i: alive[0], hole: [], name: 'FOLD WIN' }] };
    return 'end';
  }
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
  if (nxt < 0){ runOut(H); return 'runout'; }
  H.toAct = nxt;
  return null;
}

function nextStreet(H){
  H.pot += sumBets(H);
  for (const P of H.players) P.bet = 0;
  H.minRaise = BB_A;
  H.toMatch = 0;
  H.street++;
  dealBoard(H, H.street === 1 ? 3 : 1);
  const act = activeAlive(H);
  if (act.length <= 1){ H.streetStart = H.button; runOut(H); return; }
  let j = -1;
  for (let k = 1; k <= H.n; k++){
    const c = (H.button + k) % H.n;
    if (act.includes(c)){ j = c; break; }
  }
  H.streetStart = j;
  H.toAct = j;
  H.pending = act.length;
}

function dealBoard(H, n){ for (let i = 0; i < n && H.deck.length; i++) H.board.push(H.deck.pop()); }

function runOut(H){
  while (H.board.length < 5 && H.deck.length) H.board.push(H.deck.pop());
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

module.exports = {
  SB_A, BB_A, START_CHIPS, STREETS, RANKS, SUITS,
  makeDeck, shuffle, eval5, eval7, cmpKey, handName,
  sumBets, livePot, activeAlive, newHand, applyAction, advance,
  nextStreet, dealBoard, runOut, showdown,
};