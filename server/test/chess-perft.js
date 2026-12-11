/* chess.js 规则校验: perft 对照标准答案 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const code = fs.readFileSync(path.join(__dirname, '..', '..', 'chess.js'), 'utf8');
const sandbox = {
  window: { addEventListener(){}, localStorage: { getItem(){ return null; }, setItem(){}, removeItem(){} } },
  document: { getElementById(){ return null; }, createElement(){ return { getContext(){ return { fillRect(){} }; } }; } },
  ARCADE: { oc: null, register(){} },
  console, Math, JSON, Date,
};
sandbox.window.document = sandbox.document;
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const E = sandbox.window.__CHESS;

function parseFen(fen){
  const [pos, turn, cast, ep] = fen.split(' ');
  const b = new Array(64).fill('');
  let i = 0;
  for (const ch of pos){
    if (ch === '/') continue;
    if (/\d/.test(ch)) { i += +ch; continue; }
    b[i++] = ch;
  }
  const c = { K: cast.includes('K'), Q: cast.includes('Q'), k: cast.includes('k'), q: cast.includes('q') };
  let epIdx = -1;
  if (ep && ep !== '-') epIdx = ('abcdefgh'.indexOf(ep[0])) + (8 - +ep[1]) * 8;
  return { b, turn, cast: c, ep: epIdx, half: 0, full: 1 };
}

function perft(st, d){
  if (d === 0) return 1;
  let n = 0;
  for (const m of E.legalMoves(st)) n += perft(E.apply(st, m), d - 1);
  return n;
}

const CASES = [
  { name: '开局', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', want: [20, 400, 8902] },
  { name: 'Kiwipete(易位/牵制)', fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', want: [48, 2039] },
  { name: '吃过路兵局面', fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', want: [14, 191, 2812] },
  { name: '升变局面', fen: 'n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1', want: [24, 496] },
];

let fail = 0;
for (const c of CASES){
  const st = parseFen(c.fen);
  c.want.forEach((want, k) => {
    const t0 = Date.now();
    const got = perft(st, k + 1);
    const ok = got === want;
    if (!ok) fail++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${c.name} depth=${k + 1}  got=${got} want=${want}  ${Date.now() - t0}ms`);
  });
}
console.log(fail ? `\n${fail} 项不通过` : '\n全部通过');
process.exit(fail ? 1 : 0);