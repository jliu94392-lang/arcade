// 一次性拆分脚本: game.js -> arcade.js(外壳) + tank.js(坦克)
const fs = require('fs');
const path = require('path');
const dir = __dirname;
const src = fs.readFileSync(path.join(dir, 'game.js'), 'utf8');

function grab(from, to){
  const i = src.indexOf(from);
  if (i < 0) throw new Error('start not found: ' + from);
  const j = src.indexOf(to, i);
  if (j < 0) throw new Error('end not found: ' + to);
  return src.slice(i, j);
}

const head      = src.slice(0, src.indexOf('// ---------- 常量 ----------'));
const gamesBlk  = grab('// ---------- 街机游戏列表 ----------', 'const G = {');
const palBlk    = grab('const PAL = [', '\n// ---- 像素画');
const crtBlk    = grab('// ---- CRT 叠层', '// ---- 组装全部精灵 ----');
const fontBlk   = grab('// ---- 5x7 点阵字体', 'function drawText(');
const textFn    = grab('function drawText(', '// ---- 6x10 点阵字体');
const menuBlk   = grab('// ---------- 街机游戏选单 ----------', 'function draw(){');
const blitFn    = grab('function blit(){', '// ---------- 供外部游戏模块使用的接口 ----------');
const arcadeObj = grab('// ---------- 供外部游戏模块使用的接口 ----------', '// ---------- 主循环 ----------');
const loopBlk   = src.slice(src.indexOf('// ---------- 主循环 ----------'));

// ---------- arcade.js ----------
const menuOut = menuBlk
  .replace(/G\.stateT/g, 'ARCADE.t')
  .replace(/G\.arcadeIdx/g, 'ARCADE.idx')
  .replace(/ARCADE_GAMES/g, 'ARCADE.list')
  .replace(/[ \t]*drawText\(oc, 'M - MUSIC ' \+ \(musicOn \? 'ON' : 'OFF'\), 0, 360, 2, 1, 'center'\);\r?\n/, '');

const blitOut = blitFn.replace('SPR.crt', 'CRT');

const core = `
// ---------- 街机核心 ----------
const ARCADE = {
  // 画布与绘图工具, 供各游戏模块共用
  cv, cx, ocv, oc, OX, OY, PAL, FONT5X7, drawText, blit, CRT,
  list: [],          // 注册进来的游戏, 顺序即选单顺序
  cur: null,         // 当前运行的游戏
  idx: 0,            // 选单选中项
  t: 0,              // 选单动画时钟
  register(def){ this.list.push(def); return def; },
  start(i){
    const g = this.list[i];
    if (!g) return;
    this.cur = g;
    this.t = 0;
    for (const k in keysBus) keysBus[k] = false;
    if (g.enter) g.enter();
  },
  back(){
    this.cur = null;
    this.t = 0;
    for (const k in keysBus) keysBus[k] = false;
  },
};
const keysBus = {};

addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keysBus[e.key] = true;
  if (ARCADE.cur){ if (ARCADE.cur.key) ARCADE.cur.key(e); return; }
  const N = ARCADE.list.length;
  if (!N) return;
  if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') ARCADE.idx = (ARCADE.idx + N - 1) % N;
  else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') ARCADE.idx = (ARCADE.idx + 1) % N;
  else if (e.key === 'Enter') ARCADE.start(ARCADE.idx);
});
addEventListener('keyup', e => {
  keysBus[e.key] = false;
  if (ARCADE.cur && ARCADE.cur.keyup) ARCADE.cur.keyup(e);
});

// ---------- 主循环 ----------
let last = performance.now();
function loop(now){
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  ARCADE.t += dt;
  if (ARCADE.cur){
    ARCADE.cur.update(dt);
    ARCADE.cur.draw();
  } else {
    oc.fillStyle = PAL[0];
    oc.fillRect(0, 0, OX, OY);
    drawArcadeMenu();
    blit();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

window.ARCADE = ARCADE;
`;

const arcadeJs =
  '/* ============================================================\n' +
  ' * ARCADE —— 街机外壳: 画布/调色板/字体/选单/输入总线/主循环\n' +
  ' * 各游戏模块通过 ARCADE.register({...}) 挂进来\n' +
  ' * ============================================================ */\n' +
  head +
  palBlk +
  crtBlk +
  '\nconst CRT = buildCRT();   // 暗角叠层, blit 时压在最上面\n\n' +
  fontBlk +
  textFn +
  menuOut +
  blitOut +
  core;

// ---------- tank.js ----------
let tank = src;
[head, gamesBlk, palBlk, crtBlk, fontBlk, textFn, menuBlk, blitFn, arcadeObj, loopBlk].forEach(blk => {
  const k = tank.indexOf(blk);
  if (k < 0) throw new Error('cut miss: ' + blk.slice(0, 40));
  tank = tank.slice(0, k) + tank.slice(k + blk.length);
});

tank = '/* ============================================================\n' +
       ' * TANK BATTLE —— FC 风格(1990)坦克大战, 作为 arcade 的一个游戏模块\n' +
       ' * 公共的画布/字体/选单由 arcade.js 提供, 这里只保留玩法本体\n' +
       ' * ============================================================ */\n' + tank;

tank = tank.replace("state:'arcade', stateT:0,\n  arcadeIdx:0,       // 街机选单选中项", "state:'title', stateT:0,");
tank = tank.replace("  state:'arcade', stateT:0,\r\n  arcadeIdx:0,       // 街机选单选中项", "  state:'title', stateT:0,");

// 键盘: 去掉外部游戏/选单分支, 改成具名函数交给外壳调度
tank = tank.replace(
  "addEventListener('keydown', e => {\r\n  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();",
  "function tankKey(e){\r\n  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();");
tank = tank.replace(
  "addEventListener('keydown', e => {\n  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();",
  "function tankKey(e){\n  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();");

const branchStart = tank.indexOf('  // 外部游戏接管键盘');
if (branchStart >= 0){
  const branchEnd = tank.indexOf("  if (G.state === 'title'){", branchStart);
  tank = tank.slice(0, branchStart) + tank.slice(branchEnd);
}

tank = tank.replace(
  "addEventListener('keyup', e => { keys[e.key] = false; });",
  "}\nfunction tankKeyUp(e){ keys[e.key] = false; }");
tank = tank.replace(
  "addEventListener('keyup', e => { keys[e.key] = false; });\r",
  "}\r\nfunction tankKeyUp(e){ keys[e.key] = false; }\r");
// keydown 原本以 "});" 收尾, 改成函数后只留 "}"
tank = tank.replace("});\n}\nfunction tankKeyUp", "}\nfunction tankKeyUp");
tank = tank.replace("});\r\n}\r\nfunction tankKeyUp", "}\r\nfunction tankKeyUp");

// 标题页 ESC: 回街机选单改由外壳处理
tank = tank.replace(
  "    if (e.key === 'Escape'){                       // 退回街机游戏列表\r\n      G.state = 'arcade'; G.stateT = 0;\r\n      for (const k in keys) keys[k] = false;\r\n      return;\r\n    }",
  "    if (e.key === 'Escape'){ ARCADE.back(); return; }");
tank = tank.replace(
  "    if (e.key === 'Escape'){                       // 退回街机游戏列表\n      G.state = 'arcade'; G.stateT = 0;\n      for (const k in keys) keys[k] = false;\n      return;\n    }",
  "    if (e.key === 'Escape'){ ARCADE.back(); return; }");

tank = tank.replace("  if (G.state === 'arcade') return;      // 街机选单: 只走绘制\r\n", '');
tank = tank.replace("  if (G.state === 'arcade') return;      // 街机选单: 只走绘制\n", '');
tank = tank.replace("  if (G.state === 'arcade'){ drawArcadeMenu(); blit(); return; }\r\n", '');
tank = tank.replace("  if (G.state === 'arcade'){ drawArcadeMenu(); blit(); return; }\n", '');
tank = tank.replace('  SPR.crt = buildCRT();\r\n', '');
tank = tank.replace('  SPR.crt = buildCRT();\n', '');

tank = tank.replace(
  '/* ============================================================\r\n * TANK BATTLE —— FC风格(1990)坦克大战 · Web版',
  '/* ============================================================\r\n * TANK BATTLE —— FC风格(1990)坦克大战 (arcade 里的一个游戏模块)');
tank = tank.replace(
  '/* ============================================================\n * TANK BATTLE —— FC风格(1990)坦克大战 · Web版',
  '/* ============================================================\n * TANK BATTLE —— FC风格(1990)坦克大战 (arcade 里的一个游戏模块)');

tank += `
// ---------- 注册到街机 ----------
ARCADE.register({
  id: 'tank',
  name: 'TANK BATTLE',
  tag: 'ACTION',
  enter(){ G.state = 'title'; G.stateT = 0; G.menuIdx = 0; },
  update, draw,
  key: tankKey, keyup: tankKeyUp,
});
`;

fs.writeFileSync(path.join(dir, 'arcade.js'), arcadeJs, 'utf8');
fs.writeFileSync(path.join(dir, 'tank.js'), tank, 'utf8');
console.log('arcade.js', arcadeJs.length, 'tank.js', tank.length);