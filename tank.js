/* ============================================================
 * TANK BATTLE —— FC 风格(1990)坦克大战, 作为 arcade 的一个游戏模块
 * 公共的画布/字体/选单由 arcade.js 提供, 这里只保留玩法本体
 * ============================================================ */
// ---------- 常量 ----------
const CELL = 32, COLS = 13, ROWS = 13;
const BX = 16, BY = 16;                // 战场偏移 (离屏全分辨率坐标)
const TW = COLS * CELL, TH = ROWS * CELL; // 战场尺寸 416
const PX = 30;                        // 坦克尺寸
const T_EMPTY = 0, T_BRICK = 1, T_STEEL = 2, T_WATER = 3, T_BASE = 4, T_RUBBLE = 5, T_GRASS = 6;
const BASE_R = 12, BASE_C = 6;

// ---------- 关卡地图 (B砖墙 S钢墙 W水 E敌方出生点 P玩家出生点 X基地) ----------
const MAPS = [
[
"E.....E.....E",
".BB.BB.SS.BB.",
".BB.BB.SS.BB.",
".BB.BB.BB.BB.",
".BB.BB.BB.BB.",
".G.........G.",
"..B..W.W..B..",
"..B..W.W..B..",
"....W...W....",
"....W...W....",
".GG..BBB..GG.",
".....BBB.....",
"...P.BXB.....",
],
[
"E.....E.....E",
".SS.SS.SS.SS.",
".SS.SS.SS.SS.",
"..BB....BB...",
"..BB....BB...",
"....WW..WW...",
"....WW..WW...",
".....B..B....",
".....B..B....",
"S.GG.BB.GG.S.",
"..BB..BBB....",
".....BBB.....",
"...P.BXB.....",
],
[
"E.....E.....E",
".BB.BB.BB.BB.",
".BB.SS.SS.BB.",
".BB.SS.SS.BB.",
"....W.S.W....",
"....W.S.W....",
"BB..W..W..BB.",
"BB..W..W..BB.",
"...S.W.W.S...",
"S.GG...GG....",
"....B.B.B....",
".....BBB.....",
"...P.BXB.....",
],
];

// 敌人配置 [类型,数量]
const COMPS = [
  [['basic',10],['fast',4],['power',3],['armor',3]],
  [['basic',6],['fast',6],['power',5],['armor',3]],
  [['basic',4],['fast',6],['power',6],['armor',4]],
];

const TYPE_INFO = {
  basic: { color:'#b0b0b0', speed:42, fire:1.1, score:100, hp:2 },              // 灰: 装甲厚, 要两炮
  fast:  { color:'#e8b820', speed:60, fire:0.9, score:200, hp:1, twin:true },   // 橙: 双主炮齐射
  power: { color:'#4a90e8', speed:88, fire:0.7, score:300, hp:1 },              // 蓝: 高速
  armor: { color:'#c070e0', speed:34, fire:1.0, score:400, hp:3 },              // 白: 重甲
};

// ---------- 游戏状态 ----------
const G = {
  state:'title', stateT:0,
  mode:'pve',        // 'pve' | 'pvp'
  menuIdx:0,         // 标题菜单选中项: 0=1P GAME, 1=2P BATTLE
  prevState:'title', // ESC 二次确认框退出后要回到的状态
  winIdx:0,          // PvP 胜利菜单: 0=REMATCH, 1=MAIN MENU
  stage:1,           // 关卡序号(循环)
  score:0, lives:3, lives2:0,   // lives2: PvP 红方命数
  winner:0,          // PvP 胜利方 (1=绿 / 2=红)
  baseR:BASE_R, baseC:BASE_C,   // 绿方/单人基地格 (PvE 在底部)
  baseR2:-1, baseC2:-1,         // 红方基地格 (仅 PvP: 顶部中央)
  poClock:0,         // PvP 道具刷新计时
  fwT:0,             // PvP 胜利烟花计时
  freezeT:0, shovelT:0,
  queue:[], spawnT:0, spawnIdx:0,
  spawnPoints:[],
};

let grid = null;
let P = null;                // 玩家(绿方, playerIndex 1)
let P2 = null;               // 红方 (PvP 专用, PvE 下为 null)
const E = [];                // 敌人
const B = [];                // 子弹
const PO = [];               // 道具
const FX = [];               // 爆炸特效

// ---------- 工具 ----------
function tile(r, c){
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
  return grid[r][c];
}
function tAt(r, c){ const t = tile(r, c); return t ? t.t : null; }
function solidForTank(r, c){
  const t = tAt(r, c);
  return t !== null && t !== T_EMPTY && t !== T_RUBBLE && t !== T_GRASS;
}
function solidForBullet(r, c){
  const t = tAt(r, c);
  return t === T_BRICK || t === T_STEEL || t === T_BASE;
}
function shade(hex, amt){
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) + amt, g = ((n >> 8) & 255) + amt, b = (n & 255) + amt;
  r = Math.max(0, Math.min(255, r));
  g = Math.max(0, Math.min(255, g));
  b = Math.max(0, Math.min(255, b));
  return `rgb(${r},${g},${b})`;
}
function rectsOverlap(ax, ay, bx, by, sa = PX, sb = sa){
  return ax < bx + sb && ax + sa > bx && ay < by + sb && ay + sa > by;
}
// 两辆 30×30 坦克的重叠深度(= X/Y 向重叠取小, 不相交为 0)
function tankPen(ax, ay, bx, by){
  const ox = Math.min(ax + PX, bx + PX) - Math.max(ax, bx);
  const oy = Math.min(ay + PX, by + PX) - Math.max(ay, by);
  if (ox <= 0 || oy <= 0) return 0;
  return Math.min(ox, oy);
}
// 4 角点撞墙检测(独立抽出, 行为与原判定完全一致)
function tankWallBlocked(x, y){
  const cs = [0, PX - 1];
  for (const ox of cs) for (const oy of cs)
    if (solidForTank(Math.floor((y + oy) / CELL), Math.floor((x + ox) / CELL))) return true;
  return false;
}
function tankBlocked(x, y, self){
  x = Math.max(0, Math.min(TW - PX, x));
  y = Math.max(0, Math.min(TH - PX, y));
  if (tankWallBlocked(x, y)) return true;
  // 与其他坦克相撞: "允许越走越分开" —— 先算当前位置重叠深度 nowOv, 再算新位置 newOv,
  // 只有 newOv >= nowOv(压入/擦着不动)才判阻挡, 避免已重叠时四向永久锁死; 墙的判定保持原样
  const boxes = [];
  if (P && P !== self && P.alive && P.spawnT <= 0) boxes.push(P);
  if (P2 && P2 !== self && P2.alive && P2.spawnT <= 0) boxes.push(P2);   // 红方同等不可穿透 (PvE 下 P2=null)
  for (const en of E) if (en !== self && en.spawnT <= 0) boxes.push(en);
  for (const b of boxes){
    if (self){
      const nowOv = tankPen(self.x, self.y, b.x, b.y);
      const newOv = tankPen(x, y, b.x, b.y);
      if (newOv === 0) continue;                  // 新位置不相交: 放行
      if (nowOv > 0 && newOv < nowOv) continue;    // 已重叠且越走越分开: 放行
      return true;                                 // 压入/擦着不动: 阻挡
    } else if (tankPen(x, y, b.x, b.y) > 0) return true;
  }
  return false;
}
function lineClear(e, tg){
  const ex = e.x + PX/2, ey = e.y + PX/2, tx = tg.x + PX/2, ty = tg.y + PX/2;
  if (Math.abs(ty - ey) < 6 && Math.abs(tx - ex) > 40){
    const step = tx > ex ? 1 : -1;
    for (let x = ex + step * 20; step > 0 ? x < tx : x > tx; x += step * 10)
      if (solidForBullet(Math.floor(x / CELL), Math.floor(ey / CELL))) return false;
    return true;
  }
  if (Math.abs(tx - ex) < 6 && Math.abs(ty - ey) > 40){
    const step = ty > ey ? 1 : -1;
    for (let y = ey + step * 20; step > 0 ? y < ty : y > ty; y += step * 10)
      if (solidForBullet(Math.floor(ex / CELL), Math.floor(y / CELL))) return false;
    return true;
  }
  return false;
}
function moveAxis(t, ax, d, dt){
  // ax: 'h'横向 'v'纵向 ; d: +1/-1 ; 返回是否受阻
  const s = t.speed * dt * d;
  // 2-B 网格对齐(FC 格子制): 算位移之前, 把非移动轴坐标缓慢吸附到最近的 32px 网格线:
  // 目标值 = Math.round(当前值/CELL)*CELL (夹到地图内), 每帧吸附量 ≤ speed*dt,
  // 吸附/位移每一步都过 tankBlocked(不会把车吸进墙里), 无瞬移、无抖动
  const co = ax === 'h' ? t.y : t.x;              // 非移动轴坐标
  const lim = ax === 'h' ? TH - PX : TW - PX;
  let snap = Math.max(0, Math.min(lim, Math.round(co / CELL) * CELL)) - co;
  if (Math.abs(snap) > t.speed * dt) snap = Math.sign(snap) * t.speed * dt;
  const cX = v => Math.max(0, Math.min(TW - PX, v));
  const cY = v => Math.max(0, Math.min(TH - PX, v));
  const moveX = ax === 'h' ? cX(t.x + s) : t.x;
  const moveY = ax === 'v' ? cY(t.y + s) : t.y;
  const snapX = ax === 'h' ? t.x : cX(t.x + snap);
  const snapY = ax === 'v' ? t.y : cY(t.y + snap);
  // 1) 移动 + 吸附同时进行
  if (!tankBlocked(ax === 'h' ? moveX : snapX, ax === 'v' ? moveY : snapY, t)){
    t.x = ax === 'h' ? moveX : snapX;
    t.y = ax === 'v' ? moveY : snapY;
    return false;
  }
  // 2) 只吸附(先滑到通道中心线, 下一步再继续移动)
  if (snap !== 0 && !tankBlocked(snapX, snapY, t)) { t.x = snapX; t.y = snapY; return false; }
  // 3) 只移动(本帧不吸附)
  if (!tankBlocked(moveX, moveY, t)) { t.x = moveX; t.y = moveY; return false; }
  return true;
}
function randDir(){ return Math.floor(Math.random() * 4); }

// ---------- 音频层: WebAudio 全程序化合成 (SFX/BGM 分轨 → 压缩器, 无任何音频文件) ----------
// 主链路: source → SFX(0.5)/BGM(0.25) 通道增益 → DynamicsCompressor → destination
// 所有音符: 5ms 线性 attack + 指数衰减 release, 无爆音/咔哒
let AC = null, sfxBus = null, bgmBus = null, bgmWarp = null, bgmVol = null, noiseBuf = null;
let bgmLP = null, bgmLP2 = null;  // bgmLP=4kHz固定低通(削波谐波); bgmLP2=战斗 13kHz 低通(能量平铺到 13k 才滚降, 保留激昂高频)
let WAVE_MEL = null, WAVE_HARM = null, WARP_LIN = null, WARP_BATTLE = null;
let musicOn = false;

function ac(){
  if (AC) { if (AC.state === 'suspended') AC.resume(); return AC; }
  const C = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
  if (!C) return null;
  try {
    AC = new C();
    const comp = AC.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 6;
    comp.attack.value = 0.005; comp.release.value = 0.15;
    comp.connect(AC.destination);
    sfxBus = AC.createGain(); sfxBus.gain.value = 0.5; sfxBus.connect(comp);
    bgmBus = AC.createGain(); bgmBus.gain.value = 0.18;  // 6: 声部抬升后总增益回调, BGM 留动态空间给枪声/爆炸
    bgmWarp = AC.createWaveShaper();
    bgmVol = AC.createGain(); bgmVol.gain.value = 1;
    bgmLP = AC.createBiquadFilter(); bgmLP.type = 'lowpass'; bgmLP.frequency.value = 4000; bgmLP.Q.value = 0.7;
    bgmLP2 = AC.createBiquadFilter(); bgmLP2.type = 'lowpass'; bgmLP2.frequency.value = 20000; bgmLP2.Q.value = 0.7;
    bgmBus.connect(bgmWarp); bgmWarp.connect(bgmVol); bgmVol.connect(bgmLP); bgmLP.connect(bgmLP2); bgmLP2.connect(comp); // 4kHz 固定 + 6kHz 战斗低通
    // 共享白噪声缓冲
    noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // 脉冲波 PeriodicWave (占空比 25% 旋律 / 12.5% 和声)
    WAVE_MEL = makePulse(0.25);
    WAVE_HARM = makePulse(0.125);
    // waveshaper 曲线: 常态线性(旁通) / 战斗软削波(斜率减半, 不凶)
    WARP_LIN = new Float32Array(257).fill(0).map((_, i) => (i / 128 - 1));
    const bc = new Float32Array(257);
    for (let i = 0; i < 257; i++){ const v = i / 128 - 1; bc[i] = (v * 1.75) / (1 + 2.5 * Math.abs(v)); }
    WARP_BATTLE = bc;
    startScheduler();
  } catch (e){ AC = null; }
  return AC;
}
function makePulse(duty){
  const N = 512, re = new Float32Array(N), im = new Float32Array(N);
  for (let n = 1; n < N; n++) im[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
  return AC.createPeriodicWave(re, im);
}
// 统一包络: 5ms attack + 指数衰减
function noteEnv(t, dur, vol, bus){
  const g = AC.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(bus);
  return g;
}
// 3: BGM 打击型包络 — 5ms 起音, 200ms 落至 10%(-20dB, 实测参考版中位 219ms), 再淡到音符末尾;
//    dur < 0.15s 的短音符直接线性落到 0, 不留尾巴
function strikeEnv(t, dur, vol, bus){
  const g = AC.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.005);
  if (dur < 0.15){
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
  } else {
    g.gain.exponentialRampToValueAtTime(vol * 0.1, t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  g.connect(bus);
  return g;
}
function oscNote(f, t, dur, opts){
  const o = AC.createOscillator();
  o.type = opts.type || 'sine';
  o.frequency.setValueAtTime(f, t);
  if (opts.fEnd) o.frequency.exponentialRampToValueAtTime(opts.fEnd, t + dur * 0.85);
  const bus = opts.bus || sfxBus;
  const g = noteEnv(t, dur, opts.vol, bus);
  o.connect(g);
  if (opts.vibrato){
    const lfo = AC.createOscillator(), lg = AC.createGain();
    lfo.frequency.value = 6; lg.gain.value = f * 0.03;
    lfo.connect(lg); lg.connect(o.frequency);
    lfo.start(t); lfo.stop(t + dur + 0.1);
  }
  o.start(t); o.stop(t + dur + 0.1);
}
function noiseHit(t, dur, opts){
  const s = AC.createBufferSource();
  s.buffer = noiseBuf;
  const bq = AC.createBiquadFilter();
  bq.type = opts.type || 'bandpass';
  bq.frequency.setValueAtTime(opts.f || 1000, t);
  if (opts.fEnd) bq.frequency.exponentialRampToValueAtTime(opts.fEnd, t + dur);
  bq.Q.value = opts.q || 1;
  const g = noteEnv(t, dur, opts.vol, opts.bus || sfxBus);
  s.connect(bq); bq.connect(g);
  s.start(t); s.stop(t + dur + 0.1);
}

// ---- SFX (全部程序化合成) ----
const SFX = {
  // 1. 开火: 方波 900→450 下滑 70ms + 5ms 噪声瞬态
  shoot(){
    if (!AC) return;
    const t = AC.currentTime + 0.001;
    oscNote(900, t, 0.075, { type: 'square', vol: 0.15, fEnd: 450 });
    noiseHit(t, 0.012, { type: 'highpass', f: 1800, vol: 0.22 });
  },
  // 2. 命中砖墙: 带通噪声 40ms + 低频 thud
  brick(){
    if (!AC) return;
    const t = AC.currentTime + 0.001;
    noiseHit(t, 0.04, { type: 'bandpass', f: 500, fEnd: 250, q: 1.2, vol: 0.32 });
    oscNote(120, t, 0.09, { type: 'sine', vol: 0.38, fEnd: 45 });
  },
  // 3. 命中钢墙: 2200/1600 双音金属感 50ms
  clink(){
    if (!AC) return;
    const t = AC.currentTime + 0.001;
    oscNote(2200, t, 0.05, { type: 'sine', vol: 0.16 });
    oscNote(1600, t, 0.05, { type: 'sine', vol: 0.1 });
    oscNote(2200, t, 0.025, { type: 'square', vol: 0.04 });
  },
  // 4. 坦克爆炸: 白噪声 + 锯齿 90Hz 下滑 300ms + 低通扫频 (压缩器兜底不削波)
  boom(){
    if (!AC) return;
    const t = AC.currentTime + 0.001;
    noiseHit(t, 0.45, { type: 'lowpass', f: 1000, fEnd: 110, vol: 0.5 });
    oscNote(90, t, 0.3, { type: 'sawtooth', vol: 0.32, fEnd: 28 });
    if (typeof G !== 'undefined' && G.score > audioLastScore && G.state === 'play')
      soloUntil = AC.currentTime + 2 * BAR_LEN; // 击杀 → half-time 两小节
    audioLastScore = typeof G !== 'undefined' ? G.score : 0;
  },
  // 6. 敌人出生: 三角波上行琶音
  spawn(){
    if (!AC) return;
    let t = AC.currentTime + 0.001;
    [392, 523, 659, 784, 1047].forEach(f => { oscNote(f, t, 0.14, { type: 'triangle', vol: 0.15 }); t += 0.05; });
  },
  // 7. 道具: 方波四连音
  power(){
    if (!AC) return;
    const t = AC.currentTime + 0.001;
    [523, 659, 784, 1047].forEach((f, i) => oscNote(f, t + i * 0.07, 0.14, { type: 'square', vol: 0.12 }));
  },
  // 8. 过关: 五音上行 + 延长和弦
  clear(){
    if (!AC) return;
    const t = AC.currentTime + 0.001;
    [523, 659, 784, 1047, 1319].forEach((f, i) => oscNote(f, t + i * 0.08, 0.16, { type: 'square', vol: 0.11 }));
    [523, 659, 784].forEach(f => oscNote(f, t + 0.45, 0.9, { type: 'triangle', vol: 0.09, vibrato: true }));
    soloUntil = AC.currentTime + 2 * BAR_LEN; // 过关 → half-time, 主旋律独奏
  },
  // 9. 游戏结束: 下行三角波 每个 250ms
  over(){
    if (!AC) return;
    const t = AC.currentTime + 0.001;
    [392, 349, 294, 220].forEach((f, i) => oscNote(f, t + i * 0.25, 0.25, { type: 'triangle', vol: 0.16 }));
    if (typeof grid !== 'undefined' && grid && tile(G.baseR, G.baseC) && tile(G.baseR, G.baseC).t === T_RUBBLE)
      SFX.baseDown(); // 10. 基地被毁
  },
  // 10. 基地被毁: 60Hz 低频轰鸣 + 长噪声尾 1.2s
  baseDown(){
    if (!AC) return;
    const t = AC.currentTime + 0.001;
    oscNote(60, t, 1.2, { type: 'sine', vol: 0.42 });
    oscNote(54, t, 1.2, { type: 'sine', vol: 0.24 });
    noiseHit(t, 1.2, { type: 'lowpass', f: 420, fEnd: 60, vol: 0.34 });
  },
};
let audioLastScore = 0;

// 砖墙命中轮询 (只读 grid, 不碰逻辑)
let brickSnap = null;
function pollBrick(){
  if (!grid) return;
  if (!brickSnap) brickSnap = new Int16Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++){
      const i = r * COLS + c, cell = grid[r][c];
      const cur = cell.t === T_BRICK ? cell.hp : -1;
      if (brickSnap[i] > 0 && cur < brickSnap[i] && cur >= -1){
        SFX.brick();
      }
      brickSnap[i] = cur;
    }
}
// 每帧驱动 (由 update() 顶部调用, 名称沿用旧接口)
function tickMusic(dt){
  if (!AC) return;
  pollBrick();
}

// ================= BGM: 《太阳照常升起》 8bit 改编 (128 BPM, 脉冲波/三角波/噪声鼓) =================
// 旋律为用户提供的真实曲谱 (MIDI 转录), A段 18 小节 + B段 20 小节双表; 步长全部由 BPM 推导, 不写死
const BPM = 120, SPB = 60 / BPM, STEP16 = SPB / 4;      // 4: 实测参考版 120BPM (低频冲击点间隔 0.50s)
const BATTLE_BPM = 120;                                  // B段同一参考曲, 同步 120
const BAR_LEN = 4 * SPB;                                    // 一小节时长 (SFX half-time 用)
const TOTAL_BARS = 18, TOTAL_STEPS = TOTAL_BARS * 16;      // A段 18 小节 (第18小节空拍=乐句呼吸)
let stepIdx = 0, battleStepIdx = 0, nextTime = 0, schedTimer = null;
let soloUntil = 0, lastBgmMode = '', halfVol = false, activeBattle = false; // activeBattle: 当前排程处于 B 段家族(battle/halftime)
let curStep16 = STEP16;                                    // 当前 16 分时值, 随模式同步
function step16For(mode){ return mode === 'battle' ? 60 / BATTLE_BPM / 4 : 60 / BPM / 4; }
const mf = m => 440 * Math.pow(2, (m - 69) / 12);

// ============================================================================
// ♪ 旋律数据表 —— 《太阳照常升起》真实曲谱 (用户提供的 MIDI 转录, 共 26 小节)
//
// 格式: 每小节一个数组, 元素为 [offset, midi, dur]
//   offset : 小节内第几个 16 分音符(0-15, 每 4 个 = 一拍)
//   midi   : MIDI 音高 (62=D4 64=E4 65=F4 67=G4 69=A4 70=Bb4 72=C5 74=D5)
//   dur    : 持续多少个 16 分音符 (精确时值, 直接换算, 不做网格换算; 4=四分 8=二分 12=附点半 16=全)
// 结构: 26 小节单段无缝循环: MELODY_MAIN[bar % 26]
// ============================================================================
// A段: 真实曲谱 (普通/标题), 18 小节, 第 18 小节空拍=乐句呼吸
const MELODY_MAIN = [
  [[0,62,4],[4,69,4],[8,69,4],[12,69,3],[15,70,1]],
  [[0,69,10],[10,69,2],[12,70,2],[14,72,2]],
  [[0,74,6],[6,74,2],[8,72,4],[12,72,4]],
  [[0,69,12]],
  [[0,62,4],[4,67,4],[8,67,4],[12,67,3],[15,69,1]],
  [[0,67,8],[8,69,8]],
  [[0,72,3],[3,69,1],[4,72,8],[12,64,3],[15,65,1]],
  [[0,62,16]],
  [[4,62,4],[8,65,4],[12,69,4]],
  [[0,74,3],[3,72,1],[4,74,8],[12,74,3],[15,72,1]],
  [[0,74,3],[3,72,1],[4,74,8],[12,72,3],[15,72,1]],
  [[0,69,16]],
  [[4,67,4],[8,74,4],[12,72,4]],
  [[0,69,3],[3,67,1],[4,69,12]],
  [[4,67,4],[8,74,4],[12,70,4]],
  [[0,69,3],[3,67,1],[4,69,4],[8,72,4],[12,64,4]],
  [[0,62,16]],
  [],
];
// B段: 真实曲谱 (战斗), 20 小节, 第 9 小节起为十六分快速交替, 音域高一个八度(D5~D6)
const MELODY_BATTLE = [
  [[4,74,4],[8,81,4],[12,81,4]],
  [[0,81,3],[3,82,1],[4,81,10],[14,81,2]],
  [[0,82,2],[2,84,2],[4,86,6],[10,86,2],[12,84,4]],
  [[0,84,4],[4,81,12]],
  [[4,74,4],[8,79,4],[12,79,4]],
  [[0,79,3],[3,81,1],[4,79,8],[12,81,4]],
  [[0,81,4],[4,84,3],[7,81,1],[8,84,8]],
  [[0,76,3],[3,77,1],[4,74,12]],
  [[0,74,4],[4,74,1],[6,81,1],[8,74,1],[10,81,1],[12,74,1],[14,81,1]],
  [[0,74,1],[2,81,1],[4,79,1],[6,72,1],[8,79,1],[10,82,1],[12,79,1],[14,72,1]],
  [[0,79,1],[2,82,1],[4,79,1],[6,72,1],[8,79,1],[10,82,1],[12,79,1],[14,72,1]],
  [[0,79,1],[2,82,1],[4,77,1],[6,74,1],[8,77,1],[10,81,1],[12,77,1],[14,74,1]],
  [[0,77,1],[2,81,1],[4,67,1],[6,62,1],[8,67,1],[10,72,1],[12,67,1],[14,62,1]],
  [[0,67,1],[2,72,1],[4,69,1],[6,64,1],[8,69,1],[10,72,1],[12,77,1],[14,72,1]],
  [[0,77,1],[2,79,1],[4,81,1],[6,72,1],[8,67,1],[10,72,1],[12,74,1],[14,70,1]],
  [[0,74,1],[2,77,1],[4,81,1],[6,72,1],[8,79,1],[10,81,1],[12,84,1],[14,72,1]],
  [[0,76,1],[2,77,1],[4,74,1],[6,79,1],[8,74,1],[10,79,1],[12,74,1],[14,82,1]],
  [[0,74,1],[2,82,1],[4,74,1],[6,82,1],[8,81,1],[10,82,1],[12,82,1],[14,82,1]],
  [[0,81,1],[2,82,1],[4,72,1],[6,79,1],[8,74,1],[10,79,1],[12,72,1],[14,79,1]],
  [[0,74,1],[2,79,1],[4,72,1],[6,79,1],[8,74,1],[10,79,1],[12,76,1],[14,79,1]],
];
const BATTLE_TOTAL_STEPS = MELODY_BATTLE.length * 16;      // B段 20 小节 (必须定义在 MELODY_BATTLE 之后)
// 5: 两表整体降八度 (-12 半音, 实测参考版旋律主体 220-500Hz); 若太闷改 -5, 二选一不凭感觉
for (const _m of MELODY_MAIN) for (const _n of _m) _n[1] -= 12;
for (const _m of MELODY_BATTLE) for (const _n of _m) _n[1] -= 12;
// 和声: 4 小节循环 D–G–bB–A [根音(八分律动), 五音(八分律动), 强拍和声]
const C_D = [50, 45, 57], C_G = [43, 50, 50], C_Bb = [46, 41, 53], C_A = [45, 40, 48];   // 2: 实测改根音 D 38→50(A段D和弦), A 33→45; G/Bb 已在 90-130Hz 保留; 根音均≥ 70Hz
const CHORDS = [C_D, C_G, C_Bb, C_A];

// --- 声部合成 ---
function melVoice(midi, t, dur, pitch, vol, unison){
  const V = vol === undefined ? 0.55 : vol;    // 6: 旋律目标音量 0.55
  const f = mf(midi) * pitch;
  // 3: 打击型包络 (旧长音保持/颤音已删, 音符 200ms 落完)
  const g = strikeEnv(t, dur, V, bgmBus);
  const o = AC.createOscillator();
  o.setPeriodicWave(WAVE_MEL);
  o.frequency.value = f;
  o.connect(g);
  // 1: 纯齐奏双声部 —— 失谐归零, 第二声部音量上限 0.15, 同样打击包络
  let o2 = null;
  if (unison !== false){
    o2 = AC.createOscillator();
    o2.setPeriodicWave(WAVE_MEL);
    o2.frequency.value = f;
    const g2 = strikeEnv(t, dur, Math.min(0.15, V * 0.75), bgmBus);
    o2.connect(g2);
  }
  o.start(t); o.stop(t + dur + 0.1);
  if (o2){ o2.start(t); o2.stop(t + dur + 0.1); }
}
function harmVoice(midi, t, dur, pitch){
  // 12.5% 占空比脉冲波; 3: 打击包络; 6: 音量 0.25, 只在每两小节第一拍轻点
  const o = AC.createOscillator();
  o.setPeriodicWave(WAVE_HARM);
  o.frequency.value = mf(midi) * pitch;
  const g = strikeEnv(t, dur, 0.25, bgmBus);
  o.connect(g); o.start(t); o.stop(t + dur + 0.1);
}
function bassVoice(midi, t, pitch, dur, vol){
  // 3: 打击包络; 6: 音量默认 0.90 (低频抬高); 每拍一个四分音, 时值 0.6 拍留空隙
  const o = AC.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(mf(midi) * pitch, t);
  const g = strikeEnv(t, dur === undefined ? STEP16 * 2.4 : dur, vol === undefined ? 0.9 : vol, bgmBus);
  o.connect(g); o.start(t); o.stop(t + dur + 0.1);
}
function drumKick(t, vol){
  const o = AC.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(40, t + 0.09);
  const g = noteEnv(t, 0.15, vol, bgmBus);
  o.connect(g); o.start(t); o.stop(t + 0.2);
}
function drumSnare(t, vol){
  noiseHit(t, 0.12, { type: 'bandpass', f: 1800, q: 0.8, vol, bus: bgmBus });
  oscNote(180, t, 0.06, { type: 'triangle', vol: vol * 0.5, bus: bgmBus });
}
function drumHat(t, vol){
  noiseHit(t, 0.03, { type: 'highpass', f: 6800, vol, bus: bgmBus });
}

// --- 情绪模式 ---
function musicModeNow(){
  if (typeof document !== 'undefined' && document.hidden) return 'paused';
  if (AC && soloUntil > AC.currentTime) return 'halftime';
  if (G.state === 'play' && (E.length || B.length)) return 'battle';
  return 'normal';
}
function applyMode(mode, t){
  if (USE_REAL_BGM){ lastBgmMode = mode; return; }
  if (mode === lastBgmMode) return;
  const wasBattle = activeBattle;
  lastBgmMode = mode;
  activeBattle = (mode === 'battle' || mode === 'halftime');
  bgmWarp.curve = mode === 'battle' ? WARP_BATTLE : WARP_LIN; // 战斗: 软削波(斜率减半 + 4kHz 低通)
  // 1: B 段能量平铺 — 战斗家族 13kHz 低通(参考版砖墙位置), 其余旁通(20kHz)
  if (bgmLP2) bgmLP2.frequency.setTargetAtTime(activeBattle ? 13000 : 20000, t, 0.05);
  const wantHalf = mode === 'halftime';
  const targetVol = wantHalf ? 0.7 : 1;
  const famSwitch = activeBattle !== wasBattle;
  if (famSwitch){
    // f: 0.12s 交叉淡出: 切前淡到 0, 切完淡回目标, 避免"半拍断在中间"的割裂感
    bgmVol.gain.cancelScheduledValues(t);
    bgmVol.gain.setTargetAtTime(0, t, 0.04);
    bgmVol.gain.setTargetAtTime(targetVol, t + 0.12, 0.04);
  } else if (wantHalf !== halfVol){
    bgmVol.gain.setTargetAtTime(targetVol, t, 0.1); // half-time 音量 -30%
  }
  halfVol = wantHalf;
  // 切模式时同步步长 (战斗/非战斗均 120, B 段十六分密度更高)
  curStep16 = step16For(mode);
  // 2: 两段切换时各自 sync 到第 1 小节, 不半路切入 (halftime 属 B 段家族, 不重置)
  if (activeBattle && !wasBattle) battleStepIdx = 0;
  if (!activeBattle && wasBattle) stepIdx = 0;
}

// --- lookahead 调度器: 25ms 定时器 + 100ms 提前量, 按 currentTime 排程 ---
function scheduleStep(st, t){
  // 2: 按当前段 (A/B) 选谱表; bar 跟着各表自己的小节数, 切模式时 applyMode 已把对应 idx sync 到 0
  const tbl = activeBattle ? MELODY_BATTLE : MELODY_MAIN;
  const bars = tbl.length;
  const bar = Math.floor(st / 16) % bars;
  const s = st % 16;
  const mel = tbl[bar];                          // 第 18 小节(A段)空拍=乐句呼吸, mel=[] 自然不发音
  const chord = CHORDS[bar % 4];                // 4 小节 D–G–bB–A 循环
  const mode = musicModeNow();
  applyMode(mode, t);                            // 同步 curStep16 / activeBattle / 6kHz 低通
  const S16 = curStep16;                         // 本步的 16 分音符时值
  const pitch = mode === 'battle' ? 0.95 : 1;   // 战斗: 整体 -5%
  const isBattle = mode === 'battle';
  const melVol = 0.55;   // 6: 旋律目标 0.55 (A/B 段一致, 13kHz 低通下不再单独衰减 B 段)

  // 主旋律 (暂停模式静音; half-time 独奏)
  if (mode !== 'paused'){
    for (let i = 0; i < mel.length; i++){
      const n = mel[i];
      if (n[0] === s){
        melVoice(n[1], t, n[2] * S16, pitch, melVol);
      }
    }
  }
  // c: 和声 = 旋律下方八度, 每两小节第一拍轻轻点一下 (音量 0.07)
  if (mode !== 'paused' && mode !== 'halftime' && st % 32 === 0){
    for (let i = 0; i < mel.length; i++){
      const n = mel[i];
      if (n[0] === 0 && n[2] >= 4)
        harmVoice(n[1] - 12, t, n[2] * S16 * 0.9, pitch);
    }
  }
  // d: 贝斯回到四分音符: 每拍一个音, 音量 0.34, 时值 0.6 拍(2.4 个 16 分)留空隙
  if (s % 4 === 0 && mode !== 'halftime'){
    bassVoice(chord[0], t, pitch, S16 * 2.4, 0.90);   // 6: 贝斯 0.90 (抬低频)
  }
  // e: 鼓只做骨架: 底鼓 1/3 拍, 军鼓 2/4 拍; 踩镲仅战斗八分, 非战斗无
  if (mode === 'paused'){
    if (s % 2 === 0) drumHat(t, 0.15);
  } else if (mode !== 'halftime'){
    if (s === 0 || s === 8) drumKick(t, 0.60);   // 6: 底鼓 0.60
    if (s === 4 || s === 12) drumSnare(t, 0.28);
    if (isBattle && s % 2 === 0) drumHat(t, 0.15);   // 6: 踩镲 0.15 (八分)
  }
}
function schedulerTick(){
  if (!AC || !musicOn) return;
  const now = AC.currentTime;
  // ① 丢弃积压: nextTime 落后(切页/卡帧)时直接快进跳过, 不补放过去时间戳的音
  //   (两段同速 128BPM, 跳步数对两个 idx 一致)
  if (nextTime < now - 0.02){
    const skip = Math.ceil((now - nextTime) / curStep16);
    nextTime += skip * curStep16;
    stepIdx = (stepIdx + skip) % TOTAL_STEPS;
    battleStepIdx = (battleStepIdx + skip) % BATTLE_TOTAL_STEPS;
    if (nextTime < now) nextTime = now; // 保证补排的音都不在过去
  }
  // ② 有上限的补排循环(单 tick 最多 8 步), 步长跟随当前段; A/B 各用各的步序
  for (let guard = 0; guard < 8 && nextTime < now + 0.1; guard++){
    const st = activeBattle ? battleStepIdx : stepIdx;
    scheduleStep(st, nextTime);
    nextTime += curStep16;
    if (activeBattle) battleStepIdx = (battleStepIdx + 1) % BATTLE_TOTAL_STEPS;
    else stepIdx = (stepIdx + 1) % TOTAL_STEPS;
  }
}
function startScheduler(){
  if (USE_REAL_BGM) return;
  if (schedTimer || !AC) return;
  nextTime = AC.currentTime + 0.05;
  schedTimer = setInterval(schedulerTick, 25); // 25ms 定时器
}
// ===== 真实 BGM 接管（单曲循环，不区分战斗/平时）=====
// 历史上按战斗态切段会让 BGM 反复回到 0 秒（子弹、敌人清空都会抖动判定），
// 干脆只保留一条循环轨，从根上消除重播路径。
const USE_REAL_BGM = true;   // 设 false 则原样回到合成器
const BGM_MAX_VOL = 0.40;    // 整体音量上限, 参考素材 RMS 偏高, 别超过 0.45

const bgmTrack = new Audio('assets/bgm_loop.mp3');   // 32 秒整段循环, 不再按战斗态切段
bgmTrack.loop = true;
bgmTrack.volume = 0;

let bgmOn = false;           // 音轨是否已被授权播放
const _fadeTimers = new Map();

function fadeVol(el, target, ms){
  const old = _fadeTimers.get(el);
  if (old) clearInterval(old);
  if (ms <= 0 || !isFinite(ms)){ el.volume = target; return; }
  const t0 = performance.now(), from = el.volume;
  const iv = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    el.volume = Math.max(0, Math.min(1, from + (target - from) * k));
    if (k >= 1){ clearInterval(iv); _fadeTimers.delete(el); }
  }, 20);
  _fadeTimers.set(el, iv);
}

function bgmStart(){
  if (!USE_REAL_BGM) return;
  bgmOn = true;
  if (_bgmPauseT){ clearTimeout(_bgmPauseT); _bgmPauseT = 0; }
  bgmTrack.play().catch(() => {});
  fadeVol(bgmTrack, BGM_MAX_VOL, 300);
}

function bgmStop(){
  if (!USE_REAL_BGM) return;
  bgmOn = false;
  fadeVol(bgmTrack, 0, 250);
  // 淡出结束后真正暂停, 不只是把音量压到 0
  if (_bgmPauseT) clearTimeout(_bgmPauseT);
  _bgmPauseT = setTimeout(() => { _bgmPauseT = 0; if (!bgmOn) bgmTrack.pause(); }, 320);
}
let _bgmPauseT = 0;

// 自动播放被拦截时, 一有交互就补上; 只补一次, 不会触发重播
setInterval(() => {
  if (!USE_REAL_BGM || !bgmOn) return;
  if (bgmTrack.paused) bgmTrack.play().catch(() => {});
}, 1000);

// M 键: 0.3s 淡入淡出
function audioToggle(){
  ac();
  musicOn = !musicOn;
  if (USE_REAL_BGM){
    if (AC) bgmBus.gain.setTargetAtTime(0, AC.currentTime, 0.05);  // 合成器总线永久静音
    if (musicOn) bgmStart(); else bgmStop();
    return;
  }
  // ---- 以下为原合成器逻辑, 原样保留 ----
  if (AC){
    bgmBus.gain.setTargetAtTime(musicOn ? 0.18 : 0, AC.currentTime, 0.1);
    if (musicOn){
      startScheduler();
      nextTime = AC.currentTime + 0.05;
    }
  }
}

// ---------- 关卡 ----------
// 解析地图字符串 → 网格 (startStage / startPvp 共用)
function buildGrid(map){
  const g = [];
  const spawnPoints = [];
  let pSpawn = null, basePos = null;
  for (let r = 0; r < ROWS; r++){
    g.push([]);
    const row = map[r];
    for (let c = 0; c < COLS; c++){
      const ch = row[c] || '.';
      let t = T_EMPTY;
      if (ch === 'B') t = T_BRICK;
      else if (ch === 'S') t = T_STEEL;
      else if (ch === 'W') t = T_WATER;
      else if (ch === 'G') t = T_GRASS;
      else if (ch === 'E') spawnPoints.push({ r, c });
      else if (ch === 'P') pSpawn = { r, c };
      else if (ch === 'X'){ t = T_BASE; basePos = { r, c }; }
      // 墙的耐久: 砖墙 2 点 / 铁墙(钢) 5 点 / 其它 1 点
      // 普通子弹每发 1 点 → 砖 2 下、铁 5 下; 破甲弹每发 3 点 → 砖 1 下、铁 2 下
      g[r].push({ t, hp: t === T_BRICK ? 2 : t === T_STEEL ? 5 : 1 });
    }
  }
  return { grid: g, spawnPoints, pSpawn, basePos };
}
function startStage(stageNo){
  G.mode = 'pve';            // 单人模式: PvP 状态全部复位
  P2 = null; G.lives2 = 0; G.winner = 0; G.poClock = 0;
  const mi = (stageNo - 1) % MAPS.length;
  G.stage = stageNo;
  const map = MAPS[mi];
  const built = buildGrid(map);
  grid = built.grid;
  G.spawnPoints = built.spawnPoints;
  const pSpawn = built.pSpawn;
  const basePos = built.basePos;
  G.baseR = basePos ? basePos.r : BASE_R;
  G.baseC = basePos ? basePos.c : BASE_C;
  G.baseR2 = -1; G.baseC2 = -1;              // 单人模式没有红方基地
  P2 = null;                                  // 回到单人模式时清掉红方, 避免残留对象参与碰撞
  // 防线检查(开发期断言): 基地正上方两层 + 左右一格不得为空地, 否则子弹可从正上方直射
  if (basePos){
    const gaps = [];
    const chk = (rr, cc, label) => {
      if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) return;
      if (map[rr][cc] === '.') gaps.push(label);
    };
    chk(basePos.r - 1, basePos.c, '上方(r-1)');
    chk(basePos.r - 2, basePos.c, '上方(r-2)');
    chk(basePos.r, basePos.c - 1, '左(c-1)');
    chk(basePos.r, basePos.c + 1, '右(c+1)');
    if (gaps.length)
      console.warn('[TANK BATTLE] 第' + stageNo + '关基地防护有缺口: ' + gaps.join('、') + ' (r' + basePos.r + ',c' + basePos.c + '), 子弹可直射基地');
  }
  P = {
    x: (pSpawn ? pSpawn.c : 4) * CELL + 1, y: (pSpawn ? pSpawn.r : 12) * CELL + 1,
    dir: 0, speed: 88, alive: true, spawnT: 1.2, invuln: 2.5,
    fireT: 0, power: false, shield: 0, color: '#57c020', isPlayer: true, playerIndex: 1,
  };
  E.length = 0; B.length = 0; PO.length = 0; FX.length = 0;
  G.freezeT = 0; G.shovelT = 0; G.shovelSaved = null;
  G.spawnT = 0.5; G.spawnIdx = 0;
  // 敌人队列(轮插排列)
  const comp = COMPS[mi];
  const groups = comp.map(([t, n]) => Array(n).fill(t));
  G.queue = [];
  while (groups.some(g => g.length))
    for (const g of groups) if (g.length) G.queue.push(g.shift());
  G.state = 'intro'; G.stateT = 0;
}
function nextStage(){ startStage(G.stage + 1); }

// ---------- PvP 模式 (规格 §5) ----------
function startPvp(stageNo){
  G.mode = 'pvp';
  G.stage = stageNo;
  G.winner = 0;
  const built = buildGrid(MAPS[0]);        // 复用第 1 关地图
  grid = built.grid;
  G.spawnPoints = built.spawnPoints;

  // 1) 绿方基地: 保留下方原基地 (地图 'X'), 不清空
  G.baseR = built.basePos ? built.basePos.r : BASE_R;
  G.baseC = built.basePos ? built.basePos.c : BASE_C;

  // 2) 红方基地: 顶部中央 [0][6], 周围 5 格砖墙 (越界跳过)
  G.baseR2 = 0; G.baseC2 = 6;
  grid[0][6].t = T_BASE; grid[0][6].hp = 1;
  for (const [br, bc] of [[0,5],[0,7],[1,5],[1,6],[1,7]]){
    if (br >= 0 && br < ROWS && bc >= 0 && bc < COLS){
      grid[br][bc].t = T_BRICK; grid[br][bc].hp = 2;
    }
  }

  // 3) 出生点: 绿方守底部基地(12,6) → 底部左侧(4,12); 红方守顶部基地(0,6) → 顶部右侧(9,0)
  //    必须各守自己那头的基地, 否则一方出生就在对面基地炮口下, 一炮定胜负
  P = {
    x: 4 * CELL + 1, y: 12 * CELL + 1, dir: 0, speed: 88, alive: true, spawnT: 1.2, invuln: 2.5,
    fireT: 0, power: false, shield: 0, color: '#57c020', isPlayer: true, playerIndex: 1,
  };
  P2 = {
    x: 9 * CELL + 1, y: 1, dir: 2, speed: 88, alive: true, spawnT: 1.2, invuln: 2.5,
    fireT: 0, power: false, shield: 0, color: '#c03828', isPlayer: true, playerIndex: 2,
  };
  // 4) 清场 + 不刷 NPC
  E.length = 0; B.length = 0; PO.length = 0; FX.length = 0; G.queue = [];
  G.lives = 3; G.lives2 = 3;
  G.freezeT = 0; G.shovelT = 0; G.shovelSaved = null;
  G.poClock = 5; G.fwT = 0;
  G.score = 0;
  G.state = 'intro'; G.stateT = 0; G.pvpEnter = false;
}

// ---------- 道具 ----------
function dropPowerup(e){
  if (Math.random() > 0.25) return;
  const types = ['star', 'shovel', 'clock', 'grenade', 'helmet', 'life'];
  PO.push({
    x: e.x + PX/2, y: e.y + PX/2,
    type: types[Math.floor(Math.random() * types.length)],
    t: 0,
  });
}
function applyPowerup(p, t){
  SFX.power();
  if (t === undefined) t = P;
  if (p.type === 'star'){ t.power = true; t.speed = 100; }
  else if (p.type === 'clock'){ G.freezeT = 4; }
  else if (p.type === 'shovel'){
    if (G.shovelT > 0){ G.shovelT = 8; return; } // 激活期间重复拾取只续时,不覆盖还原数据
    G.shovelT = 8;
    G.shovelSaved = [];
    // 铲子加固"拾取方自己那个基地": 红方守顶部, 绿方守底部
    const br = (t.playerIndex === 2) ? G.baseR2 : G.baseR;
    const bc = (t.playerIndex === 2) ? G.baseC2 : G.baseC;
    for (const [r, c] of [[br, bc - 1], [br, bc + 1], [br - 1, bc]]){
      const tl = tile(r, c);
      if (!tl) continue;
      G.shovelSaved.push({ r, c, orig: tl.t, hp: tl.hp });
      tl.t = T_STEEL; tl.hp = 1;
    }
  }
  else if (p.type === 'grenade'){              // 手雷: 场上敌人全部引爆 (PvP 道具池无此项)
    for (let i = E.length - 1; i >= 0; i--) killEnemy(E[i], i);
    SFX.boom();
  }
  else if (p.type === 'helmet'){               // 头盔: 一次性护盾, 能挡掉下一发子弹
    t.shield = 1;
  }
  else if (p.type === 'life'){                 // 加命 (按拾取方计数)
    if (t.playerIndex === 2) G.lives2++; else G.lives++;
  }
}
// PvP 专用刷新 (规格 §7): 随机空地格子生成, 池去掉 grenade/clock, 只留 star/shovel/helmet/life
function spawnRandomPowerup(){
  const types = ['star', 'shovel', 'helmet', 'life'];
  for (let k = 0; k < 200; k++){
    const r = (Math.random() * ROWS) | 0, c = (Math.random() * COLS) | 0;
    const t = tile(r, c);
    if (!t || t.t !== T_EMPTY) continue;
    const x = c * CELL + 16, y = r * CELL + 16;
    const free = !PO.some(p => rectsOverlap(p.x - PX/2, p.y - PX/2, x - PX/2, y - PX/2))
      && !(P && P.spawnT <= 0 && rectsOverlap(P.x, P.y, x - PX/2, y - PX/2, PX, PX))
      && !(P2 && P2.spawnT <= 0 && rectsOverlap(P2.x, P2.y, x - PX/2, y - PX/2, PX, PX));
    if (!free) continue;
    PO.push({ x, y, type: types[(Math.random() * types.length) | 0], t: 0 });
    return;
  }
}
function expireShovel(){
  if (!G.shovelSaved) return;
  for (const s of G.shovelSaved){ const t = tile(s.r, s.c); t.t = s.orig; t.hp = s.hp; }
  G.shovelSaved = null;
}

// ---------- 爆炸特效 ----------
function addExplosion(x, y, size = 26, dur = 0.3){ FX.push({ x, y, age: 0, dur, size }); }
function smallSparks(x, y){ FX.push({ x, y, age: 0, dur: 0.15, size: 10, small: true }); }

// ---------- 开火 ----------
function muzzle(t){
  const h = PX/2;
  const m = [ [t.x + h, t.y - 4], [t.x + PX + 4, t.y + h], [t.x + h, t.y + PX + 4], [t.x - 4, t.y + h] ];
  return m[t.dir]; // dir: 0上 1右 2下 3左
}
function fire(t, isPlayer){
  if (t.fireT > 0) return false;
  if (B.some(b => b.who === t)) return false; // 每辆坦克限1轮
  const [mx, my] = muzzle(t);
  const v = isPlayer ? 340 : 240;
  const info = TYPE_INFO[t.type] || {};
  const twin = !isPlayer && !!info.twin;          // 橙色: 双主炮齐射
  const offs = twin ? [-5, 5] : [0];
  const vertical = t.dir % 2 === 0;               // 朝上下时往左右分叉, 朝左右时往上下分叉
  for (const off of offs){
    B.push({
      x: mx + (vertical ? off : 0),
      y: my + (vertical ? 0 : off),
      vx: [0, v, 0, -v][t.dir], vy: [ -v, 0, v, 0][t.dir],
      who: t, pierce: isPlayer ? t.power : false,   // 穿甲看发射者自身 star 状态 (PvE 下只有 P 发射, 行为不变)
    });
  }
  t.fireT = isPlayer ? 0.45 : (info.fire || 1);
  FX.push({ x: mx, y: my, age: 0, dur: 0.06, mz: true });   // 枪口闪光 60ms
  SFX.shoot();
  return true;
}

// ---------- 玩家 ----------
const keys = {};
function tankKey(e){
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
  keys[e.key] = true;
  if (!AC) ac(); // 首次用户交互后创建/resume AudioContext
  if ((e.key === 'm' || e.key === 'M') && G.state !== 'confirm') audioToggle(); // 0.3s 淡入淡出
  if (G.state === 'title'){
    // 标题菜单: 上下方向键 / W S 切换, 回车确认
    if (e.key === 'Escape'){ ARCADE.back(); return; }
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') G.menuIdx = (G.menuIdx + 2) % 3;
    else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') G.menuIdx = (G.menuIdx + 1) % 3;
    else if (e.key === 'Enter'){
      for (const k in keys) keys[k] = false;      // 别把菜单里按住的键带进对局
      if (G.menuIdx === 2){ G.state = 'net'; NET.open(); return; }
      G.score = 0; G.lives = 3;
      if (G.menuIdx === 1) startPvp(1); else startStage(1);
      if (!musicOn) audioToggle();
    }
    return;
  }
  if (G.state === 'net'){ NET.key(e); return; }
  // ESC: 对局中先弹二次确认, 确认后才回主菜单
  if (e.key === 'Escape'){
    if (G.state === 'confirm'){
      G.state = G.prevState || 'title';            // 取消: 回到按 ESC 前的状态
      G.stateT = 0;
      if (!musicOn) audioToggle();                 // 取消暂停: BGM 接着放
    } else {
      G.prevState = G.state;
      G.state = 'confirm'; G.stateT = 0;
      if (musicOn) audioToggle();                  // 暂停: BGM 停
    }
    return;
  }
  if (G.state === 'confirm'){
    if (e.key === 'Enter'){
      G.state = 'title'; G.stateT = 0;
      if (musicOn) audioToggle();                  // 退回标题: 别让音乐跟着跑
      for (const k in keys) keys[k] = false;
    }
    return;
  }
  // PvP 胜利菜单: 再来一局 / 回主菜单
  if (G.state === 'pvpwin'){
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') G.winIdx = 0;
    else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') G.winIdx = 1;
    else if (e.key === 'Enter'){
      for (const k in keys) keys[k] = false;
      if (G.winIdx === 0) startPvp(1);           // REMATCH: 直接重开一局
      else { G.state = 'title'; G.stateT = 0; if (musicOn) audioToggle(); }
    }
    return;
  }
  if (e.key === 'Enter'){
    if (G.state === 'over2'){ G.state = 'title'; G.stateT = 0; if (musicOn) audioToggle(); }
  }
}
function tankKeyUp(e){ keys[e.key] = false; if (typeof G !== 'undefined' && G.state === 'net') NET.keyup(e); }

function updatePlayer(dt, t, scheme){
  if (t === undefined) t = P;
  if (scheme === undefined) scheme = 'both';
  if (!t.alive) return;
  if (t.spawnT > 0){ t.spawnT -= dt; return; }
  if (t.invuln > 0) t.invuln -= dt;
  t.fireT -= dt;
  // 方向键映射 (绿方 WASD / 红方方向键 / both 两套均可)
  const K = {
    wasd:   { up:['w','W'], down:['s','S'], left:['a','A'], right:['d','D'] },
    arrows: { up:'ArrowUp', down:'ArrowDown', left:'ArrowLeft', right:'ArrowRight' },
    both:   { up:['w','W','ArrowUp'], down:['s','S','ArrowDown'], left:['a','A','ArrowLeft'], right:['d','D','ArrowRight'] },
  }[scheme] || { up:'w', down:'s', left:'a', right:'d' };
  const down = k => Array.isArray(k) ? k.some(x => keys[x]) : !!keys[k];
  // 取当前按下的方向; 无按键完全不动 (t.dir 保留最后朝向, 开火方向正确)
  let dir = -1;
  if (down(K.left)) dir = 3;
  else if (down(K.right)) dir = 1;
  else if (down(K.up)) dir = 0;
  else if (down(K.down)) dir = 2;
  if (dir >= 0){
    t.dir = dir;
    if (dir === 0 || dir === 2) moveAxis(t, 'v', dir === 2 ? 1 : -1, dt);
    else moveAxis(t, 'h', dir === 1 ? 1 : -1, dt);
  }
  // 开火: both=空格/J (原行为), wasd=空格, arrows=0/Numpad0
  const fireKey = scheme === 'arrows' ? ['0', 'Numpad0']
    : scheme === 'wasd' ? [' ']
    : [' ', 'j', 'J'];
  if (fireKey.some(k => keys[k])) fire(t, true);
}
// ---------- 敌人 ----------
function spawnEnemy(){
  const tp = G.queue[0];
  if (!tp) return false;
  const sp = G.spawnPoints[G.spawnIdx % G.spawnPoints.length];
  G.spawnIdx++;
  const sx = sp.c * CELL + 1, sy = sp.r * CELL + 1;
  // 出生点被坦克占用则跳过, 下次尝试换下一个出生点
  if (tankBlocked(sx, sy, null)){ G.spawnT = 1; return false; }
  G.queue.shift();
  const info = TYPE_INFO[tp];
  E.push({
    x: sx, y: sy,
    dir: 2, speed: info.speed, type: tp, color: info.color, hp: info.hp,
    aiT: 0, fireT: 0.8 + Math.random(), spawnT: 1.2, invuln: 0.6, stuckT: 0, turnCd: 0,
    wantBase: false, isPlayer: false,
  });
  return true;
}

function updateEnemy(e, dt){
  if (e.spawnT > 0){ e.spawnT -= dt; return; }
  if (e.invuln > 0) e.invuln -= dt;
  if (G.freezeT > 0) return;   // 冻住
  if (e.stuckT > 0){ e.stuckT -= dt; if (e.stuckT < 0) e.stuckT = 0; }
  if (e.turnCd > 0) e.turnCd -= dt;
  e.fireT -= dt;
  e.aiT -= dt;

  // ---- 徘徊检测: 每 1.4 秒结算一次净位移 ----
  // 敌人被关在一两格宽的兜里时, 每帧都能走一点(所以 blocked 一直为假), 但 1.4 秒后几乎回到原处.
  // 光看"这一帧有没有被挡"永远发现不了, 必须看一段时间内的净位移.
  e.probeT = (e.probeT || 0) + dt;
  if (e.probeT >= 1.4){
    e.probeT = 0;
    const netMove = Math.hypot(e.x - (e.px0 === undefined ? e.x : e.px0),
                              e.y - (e.py0 === undefined ? e.y : e.py0));
    e.loiter = netMove < CELL * 1.3;
    e.px0 = e.x; e.py0 = e.y;
  }

  // 按方向号走一帧: 0上 1右 2下 3左
  const stepOf = (nd) => [nd % 2 === 0 ? 'v' : 'h', (nd === 1 || nd === 2) ? 1 : -1];
  const go = (nd, obj) => { const [ax, d] = stepOf(nd); return moveAxis(obj || e, ax, d, dt); };
  // 该方向正前方半格之后是不是砖 (砖能打穿, 钢和水不能)
  const brickAhead = (nd) => {
    const [ax, d] = stepOf(nd);
    const px = e.x + PX / 2 + (ax === 'h' ? d * (PX / 2 + CELL * 0.5) : 0);
    const py = e.y + PX / 2 + (ax === 'v' ? d * (PX / 2 + CELL * 0.5) : 0);
    return tAt(Math.floor(py / CELL), Math.floor(px / CELL)) === T_BRICK;
  };
  // 试探某方向能否真的走出去 (用副本, 不改本体位置)
  // 关键: 不能只看"能不能挪 0.5px" —— 坦克 30px 挤在 32px 格子里, 四个方向通常都能蹭动一点点,
  // 于是敌人会在格子里每 0.2s 换一次向来回抖。要求必须连续前进 >= 6px 才算通路。
  const canGo = (nd) => {
    const [ax, d] = stepOf(nd);
    const probe = { x: e.x, y: e.y, speed: e.speed };
    // 真的往前模拟一小段, 只统计"移动轴"上的净前进量.
    // 之所以不再用"正前方一整格站不站得住": 坦克 30px 塞在 32px 格子里, 只要没压准格线就跨两行,
    // 那一格里必然含自身所在行的墙, tankBlocked 于是永远返回 true → 每 0.22s 换一次向 → 原地抽搐.
    let adv = 0;
    for (let i = 0; i < 15; i++){
      const before = ax === 'h' ? probe.x : probe.y;
      moveAxis(probe, ax, d, 1 / 60);
      const step = Math.abs((ax === 'h' ? probe.x : probe.y) - before);
      if (step < 0.001) break;
      adv += step;
    }
    return adv >= 6;      // 能连着走出去 6px 才算通路, 蹭一下就停的死路不算
  };

  // ---- 徘徊: 朝能打穿的砖墙开火, 自己开一条路出去 ----
  // 只在"四面都没路"时才需要, 这里不判断有没有路, 因为 loiter 本身就说明已经在原地磨了
  if (e.loiter && e.fireT <= 0){
    const dirs = [0, 1, 2, 3].filter(nd => brickAhead(nd));
    if (dirs.length){
      const oldDir = e.dir;
      e.dir = dirs[(Math.random() * dirs.length) | 0];
      // fire 可能因为"场上还有自己那颗子弹"直接 return. 没真打出去就把朝向还回去,
      // 否则每帧改一次朝向 = 换向次数爆炸 = 肉眼看到的抽搐
      if (!fire(e, false)) e.dir = oldDir;
    }
  }

  // 只有"整格走得通"才迈步 —— 否则坦克会在格子里一路蹭到贴墙再掉头, 看起来就是在墙角来回磨
  let blocked = true;
  if (canGo(e.dir)){
    const [ax0, d0] = stepOf(e.dir);
    const base0 = ax0 === 'h' ? e.x : e.y;
    moveAxis(e, ax0, d0, dt);
    const moved = ax0 === 'h' ? Math.abs(e.x - base0) : Math.abs(e.y - base0);
    // 阈值必须跟帧率无关: 高刷屏 dt 只有 7ms, 34px/s 一帧才 0.24px, 用固定 0.4px 会永远判撞墙
    blocked = moved < e.speed * dt * 0.5;
  }

  // ---- 撞墙: 进冷却 (0.22s 内不再换向), 只从"真的走得动"的方向里挑 ----
  // 原来 blocked 每帧都直接 randDir(), 随机又可能选中刚撞死的那面, 于是原地左右抽搐
  if (blocked){
    e.blockT = (e.blockT || 0) + dt;
    if (e.stuckT <= 0){
      e.stuckT = 0.4;
      const cand = [0, 1, 2, 3].filter(nd => nd !== e.dir && canGo(nd));
      if (cand.length){
        e.dir = cand[(Math.random() * cand.length) | 0];
        go(e.dir);
      } else {
        e.dir = (e.dir + 2) % 4;    // 四面全堵: 掉头, 拉长冷却, 别再抖
        e.stuckT = 0.5;
      }
      e.aiT = Math.max(e.aiT, 0.45);
    }
    // 一直撞墙超过 1 秒 = 被关在死口袋里 (地图里两格宽的死胡同, 四面都是砖/钢/水).
    // 原作敌方 AI 就是靠"打砖开路"脱困的, 这里补上: 朝能打穿的那面砖墙开火, 打通再走出去
    if (e.blockT > 1.0){
      e.blockT = 0;
      const dirs = [0, 1, 2, 3].filter(nd => brickAhead(nd));
      if (dirs.length && e.fireT <= 0){
        e.dir = dirs[(Math.random() * dirs.length) | 0];
        fire(e, false);
      }
    }
    if (e.fireT <= 0 && Math.random() < dt * 0.5) fire(e, false);
    return;   // 撞墙帧不做追击判定, 否则下一帧又被拧回撞墙方向
  }
  e.blockT = 0;

  // ---- 空闲时随机换向 (换向目标也必须可走) ----
  if (e.aiT <= 0){
    const nd = Math.random() < 0.55 ? e.dir : randDir();
    if (nd !== e.dir && canGo(nd)){
      e.dir = nd;
      go(nd);
      e.wantBase = Math.random() < 0.35;
    }
    e.aiT = 0.7 + Math.random() * 1.6;
  }

  // ---- 追击: 目标方向可走才转, 且 0.45s 内最多改一次向 ----
  // 不加冷却的话, |dx| 和 |dy| 的大小关系在格子边界附近会逐帧翻转, 敌人就会原地左右横跳
  const target = (e.wantBase || !P.alive)
    ? { x: G.baseC * CELL + 1, y: G.baseR * CELL + 1 }
    : P;
  const dx = (target.x + PX/2) - (e.x + PX/2);
  const dy = (target.y + PX/2) - (e.y + PX/2);
  if (Math.abs(dx) > 12 && Math.abs(dy) > 12){
    let nd;
    if (Math.abs(dx) > Math.abs(dy)) nd = dx > 0 ? 1 : 3;
    else nd = dy > 0 ? 2 : 0;
    if (e.turnCd <= 0 && nd !== e.dir){
      if (canGo(nd)){
        e.dir = nd;
        go(nd);
        e.turnCd = 0.45;
        e.aiT = Math.max(e.aiT, 0.45);
      } else {
        e.stuckT = Math.max(e.stuckT, 0.22);
      }
    }
    if (lineClear(e, target) && e.fireT <= 0 && Math.random() < dt * 2.2) fire(e, false);
  } else if (e.fireT <= 0 && Math.random() < dt * 0.8) fire(e, false);
}

// ---------- 子弹 ----------
function killEnemy(e, idx, byPlayer = true){
  addExplosion(e.x + PX / 2, e.y + PX / 2, 30, 0.3);
  SFX.boom();
  // 敌人误伤打死队友时不算玩家的战果: 不加分、不掉道具
  if (byPlayer){
    G.score += TYPE_INFO[e.type].score * G.stageBonus();
    dropPowerup(e);
  }
  E.splice(idx, 1);
}
// 分数倍率: 按关卡递增(1-3关×1, 4-6关×2, 7-9关×3 ...)
G.stageBonus = () => Math.ceil(G.stage / 3);

// PvP: 双方子弹互撞 (who 不同即抵消)
function pvpBulletCollide(b, i){
  for (let j = B.length - 1; j >= 0; j--){
    const o = B[j];
    if (j !== i && o.who !== b.who && o !== b &&
        rectsOverlap(b.x - 2, b.y - 2, o.x - 2, o.y - 2, 4, 4)){
      smallSparks(b.x, b.y);
      const hi = Math.max(i, j), lo = Math.min(i, j);
      B.splice(hi, 1); B.splice(lo, 1);
      return true;
    }
  }
  return false;
}
function hitPlayer(t){
  if (t === undefined) t = P;                  // PvE 无参调用保持原行为
  if (t.shield > 0){                           // 护盾: 吃掉这一发, 不掉命、不炸车
    t.shield = 0;
    smallSparks(t.x + PX/2, t.y + PX/2);
    SFX.clink();
    return;
  }
  addExplosion(t.x + PX/2, t.y + PX/2, 34, 0.3);
  SFX.boom();
  if (t.playerIndex === 2){
    G.lives2--;
    if (G.lives2 <= 0){
      P2.alive = false;
      G.state = 'pvpwin'; G.winner = 1; G.stateT = 0; G.fwT = 0; G.pvpEnter = false;
      SFX.over();
      return;
    }
    P2.x = 9 * CELL + 1; P2.y = 1;
    P2.dir = 2; P2.power = false; P2.shield = 0; P2.speed = 88;
    P2.spawnT = 1.2; P2.invuln = 2.5; P2.fireT = 0;
    return;
  }
  G.lives--;
  if (G.lives <= 0){
    if (G.mode === 'pvp'){
      P.alive = false;
      G.state = 'pvpwin'; G.winner = 2; G.stateT = 0; G.fwT = 0; G.pvpEnter = false;
      SFX.over();
      return;
    }
    P.alive = false;
    G.overReason = 'player';
    G.state = 'over1'; G.stateT = 0;
    SFX.over();
  } else {
    P.x = 4 * CELL + 1; P.y = 12 * CELL + 1;
    P.dir = 0; P.power = false; P.shield = 0; P.speed = 88;
    P.spawnT = 1.2; P.invuln = 2.5; P.fireT = 0;
  }
}
function destroyBase(b, hr, hc){
  // 必须用当前基地格, 写死 BASE_R/BASE_C 会把爆炸和废墟放到错误位置
  const br = (hr === undefined) ? G.baseR : hr;
  const bc = (hc === undefined) ? G.baseC : hc;
  const bt = tile(br, bc);
  if (bt){ bt.t = T_RUBBLE; bt.hp = 1; }
  addExplosion(bc * CELL + 16, br * CELL + 16, 40, 0.4);
  SFX.boom();
  if (G.mode === 'pvp'){
    // 双方各有一个基地: 顶部那格属于红方, 底部那格属于绿方.
    // 打掉谁的基地, 谁就输 —— 所以击中顶部基地是绿方赢, 击中底部基地是红方赢.
    const hitTop = (br === G.baseR2 && bc === G.baseC2);
    G.state = 'pvpwin';
    G.winner = hitTop ? 1 : 2;
    G.stateT = 0; G.fwT = 0; G.pvpEnter = false;
    SFX.over();
    return;
  }
  G.state = 'over1'; G.stateT = 0;
  SFX.over();
}

function updateBullets(dt){
  for (let i = B.length - 1; i >= 0; i--){
    const b = B[i];
    b.x += b.vx * dt; b.y += b.vy * dt;
    let dead = false;
    // 边界
    if (b.x < -8 || b.x > TW + 8 || b.y < -8 || b.y > TH + 8){ dead = true; }
    // 墙体
    if (!dead){
      wallHit:
      for (const ox of [-4, 4]) for (const oy of [-4, 4]){
        const c = Math.floor((b.x + ox) / CELL), r = Math.floor((b.y + oy) / CELL);
        const t = tile(r, c);
        if (t && solidForBullet(r, c)){
          // 伤害: 普通弹 1 点 / 破甲弹 3 点。砖墙 2 血 → 2下 / 1下; 铁墙 5 血 → 5下 / 2下
          const dmg = b.pierce ? 3 : 1;
          if (t.t === T_BRICK){
            t.hp -= dmg;
            if (t.hp <= 0){ t.t = T_EMPTY; smallSparks(b.x, b.y); }
            dead = true;
          } else if (t.t === T_STEEL){
            // 铲子加固出来的"金墙"是死墙, 任何子弹(含破甲)都啃不动
            const isGold = (G.shovelSaved || []).some(s => s.r === r && s.c === c);
            if (isGold){ SFX.clink(); smallSparks(b.x, b.y); dead = true; }
            else {
              t.hp -= dmg;
              if (t.hp <= 0){ t.t = T_EMPTY; SFX.clink(); smallSparks(b.x, b.y); }
              else { SFX.clink(); smallSparks(b.x, b.y); }
              dead = true;
            }
          } else if (t.t === T_BASE){
            dead = true;
            destroyBase(b, r, c);   // 传入实际命中的格子, PvP 据此判断是哪个基地
          }
          break wallHit;   // 一颗子弹只结算一格, 否则四个检测点会把砖的 2 点血一炮打光
        }
      }
    }
    if (dead){ B.splice(i, 1); continue; }

    const isP = b.who === P;
    const isP2 = b.who === P2;
    const isAnyP = G.mode === 'pvp' ? (isP || isP2) : isP;
    if (G.mode === 'pvp'){
      // PvP: 双方玩家子弹互撞, 任意两颗 who 不同的子弹抵消 (移除后剩余索引已错位, 直接跳出本帧, 与 PvE 路径同策)
      if (pvpBulletCollide(b, i)){ i = -1; continue; }
      // 玩家子弹只打对方玩家, 不打自己
      const target = b.who === P ? P2 : P;
      if (target && target.alive && target.spawnT <= 0 && target.invuln <= 0 &&
          rectsOverlap(b.x - 2, b.y - 2, target.x, target.y, 4, PX)){
        B.splice(i, 1);
        hitPlayer(target);
        continue;
      }
      // 敌方子弹 (理论上 PvP 不刷 NPC, 兜底): 打最近的可命中玩家
      if (!isAnyP){
        for (const tg of [P, P2]){
          if (tg && tg.alive && tg.spawnT <= 0 && tg.invuln <= 0 &&
              rectsOverlap(b.x - 2, b.y - 2, tg.x, tg.y, 4, PX)){
            B.splice(i, 1);
            hitPlayer(tg);
            break;
          }
        }
      }
    } else {
      // PvE 原逻辑完全不动
      // 子弹互撞(公共检测: 玩家子弹/敌方子弹双方都会触发)
      for (let j = B.length - 1; j >= 0; j--){
        const o = B[j];
        if (j !== i && ((b.who === P) !== (o.who === P)) && rectsOverlap(b.x - 2, b.y - 2, o.x - 2, o.y - 2, 4, 4)){
          smallSparks(b.x, b.y);
          const hi = Math.max(i, j), lo = Math.min(i, j);
          B.splice(hi, 1); B.splice(lo, 1);
          i = -1; break;
        }
      }
      if (i < 0) continue;
      // 命中坦克
      if (isP){
        for (let j = E.length - 1; j >= 0; j--){
          const e = E[j];
          if (e.invuln > 0 || e.spawnT > 0) continue;
          if (rectsOverlap(b.x - 2, b.y - 2, e.x, e.y, 4, PX)){
            B.splice(i, 1);
            e.hp -= (b.pierce ? 3 : 1);   // 穿甲弹: 一炮打穿重甲型(armor)的三层甲
            if (e.hp <= 0) killEnemy(e, j);
            else { smallSparks(b.x, b.y); SFX.clink(); }
            break;
          }
        }
      } else {
        // 敌方子弹: 先判玩家, 没中玩家就继续飞, 也会误伤挡在弹道上的其他敌人
        // (AI 本身不会瞄准队友, 这里只是让"友军误伤"在物理层生效)
        if (P.alive && P.spawnT <= 0 && P.invuln <= 0 &&
            rectsOverlap(b.x - 2, b.y - 2, P.x, P.y, 4, PX)){
          B.splice(i, 1);
          hitPlayer();
          continue;
        }
        for (let j = E.length - 1; j >= 0; j--){
          const e = E[j];
          if (e === b.who) continue;                 // 不打发射者自己
          if (e.invuln > 0 || e.spawnT > 0) continue;
          if (rectsOverlap(b.x - 2, b.y - 2, e.x, e.y, 4, PX)){
            B.splice(i, 1);
            e.hp -= 1;
            if (e.hp <= 0) killEnemy(e, j, false);
            else { smallSparks(b.x, b.y); SFX.clink(); }
            break;
          }
        }
      }
    }
  }
}

// ---------- 主更新 ----------
function update(dt){
  G.stateT += dt;
  tickMusic(dt);

  if (G.state === 'net'){ NET.update(dt); return; }
  if (G.state === 'title') return;
  if (G.state === 'confirm') return;      // 二次确认框: 暂停一切推进
  if (G.state === 'intro'){
    if (G.stateT > 2.5) G.state = 'play';
    return;
  }
  if (G.state === 'over1'){
    if (G.stateT > 2.2){ G.state = 'over2'; G.stateT = 0; }
    return;
  }
  if (G.state === 'over2') return;
  if (G.state === 'clear'){
    if (G.stateT > 2.8) nextStage();
    return;
  }
  if (G.state === 'pvpwin'){
    // 胜利动画: 只更新烟花特效计时, 按 Enter 回标题
    G.fwT -= dt;
    if (G.fwT <= 0){
      G.fwT = 0.4;   // 每 0.4s 一个烟花爆点
      FX.push({ x: OX * Math.random(), y: OY * Math.random(), age: 0, dur: 0.3 });
    }
    for (let i = FX.length - 1; i >= 0; i--){
      FX[i].age += dt;
      if (FX[i].age >= FX[i].dur) FX.splice(i, 1);
    }
    // 回主菜单 / 再来一局改由 keydown 直接处理, 这里只跑烟花
    return;
  }

  // ---- play ----
  updatePlayer(dt, P, G.mode === 'pvp' ? 'wasd' : 'both');
  if (G.mode === 'pvp' && P2) updatePlayer(dt, P2, 'arrows');
  for (let i = E.length - 1; i >= 0; i--) updateEnemy(E[i], dt);
  updateBullets(dt);
  if (G.state !== 'play') return; // 子弹导致基地被毁/玩家阵亡时, 跳过出怪/过关/道具等后续逻辑

  // 敌人出怪 (PvP 不刷 NPC)
  if (G.mode === 'pve' && G.queue.length){
    if (E.length < 3){
      G.spawnT -= dt;
      if (G.spawnT <= 0){ if (spawnEnemy()){ G.spawnT = 4; SFX.spawn(); } }
    }
  } else if (G.mode === 'pve' && E.length === 0 && B.length === 0 && G.queue.length === 0){
    // 过关 (PvE 专有)
    const bonus = G.lives * 100;
    G.score += bonus;
    G.bonus = bonus;
    G.state = 'clear'; G.stateT = 0;
    SFX.clear();
    return;
  }

  // PvP 道具刷新: 每 5s 刷一个, 场上最多 3 个
  if (G.mode === 'pvp'){
    G.poClock -= dt;
    if (G.poClock <= 0 && PO.length < 3){
      G.poClock = 5;
      spawnRandomPowerup();
    }
  }

  // 道具
  for (let i = PO.length - 1; i >= 0; i--){
    const p = PO[i];
    p.t += dt;
    let taken = false;
    if (P.alive && P.spawnT <= 0 &&
        Math.abs(p.x - (P.x + PX/2)) < PX && Math.abs(p.y - (P.y + PX/2)) < PX){
      applyPowerup(p, P);
      taken = true;
    }
    if (!taken && G.mode === 'pvp' && P2 && P2.alive && P2.spawnT <= 0 &&
        Math.abs(p.x - (P2.x + PX/2)) < PX && Math.abs(p.y - (P2.y + PX/2)) < PX){
      applyPowerup(p, P2);
      taken = true;
    }
    if (taken) PO.splice(i, 1);
  }
  if (G.freezeT > 0){ G.freezeT -= dt; if (G.freezeT <= 0){} }
  if (G.shovelT > 0){ G.shovelT -= dt; if (G.shovelT <= 0) expireShovel(); }

  // 爆炸
  for (let i = FX.length - 1; i >= 0; i--){
    FX[i].age += dt;
    if (FX[i].age >= FX[i].dur) FX.splice(i, 1);
  }
}

// ---------- 渲染层: 16色NES调色板 · 半分辨率离屏 · 2x最近邻整数放大 · CRT后期 ----------

// ---- 像素画(char map → 调色板索引) → 精灵 canvas ----
function spriteFromRows(rows, cmap, label){
  const w = rows[0].length, h = rows.length;
  for (let r = 0; r < h; r++)
    if (rows[r].length !== w) throw new Error('sprite art bad row: ' + label + ' row ' + r + ' "' + rows[r] + '"');
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++){
      const idx = cmap[rows[y][x]];
      if (idx !== undefined){
        const hex = PAL[idx], p = (y * w + x) * 4;
        img.data[p] = parseInt(hex.slice(1, 3), 16);
        img.data[p + 1] = parseInt(hex.slice(3, 5), 16);
        img.data[p + 2] = parseInt(hex.slice(5, 7), 16);
        img.data[p + 3] = 255;
      }
    }
  g.putImageData(img, 0, 0);
  return c;
}
function rot90(rows){ // 顺时针 90°(方形, 像素级无损)
  const n = rows.length, out = [];
  for (let r = 0; r < n; r++){
    let s = '';
    for (let c = 0; c < n; c++) s += rows[n - 1 - c][r];
    out.push(s);
  }
  return out;
}

// ---- 坦克 32x32: 圆柱履带(3层) + 分层车体(高光/主装甲/阴影/铆钉) + 八角炮塔 + 舱盖 + 加强环炮管 ----
// 字符: T/t 履带亮/暗, H/B/S 车体高光/本色/阴影, U/O/o 炮塔高光/本色/暗影, F 炮管, G 加强环, X 类型侧带, Y 中心细节
function tankArt(frame, kind){
  const W = 32, H = 32;
  const rows = [];
  for (let i = 0; i < H; i++) rows.push('.'.repeat(W));
  const put = (x, y, ch) => { if (x >= 0 && x < W && y >= 0 && y < H) rows[y] = rows[y].slice(0, x) + ch + rows[y].slice(x + 1); };
  const rect = (x, y, w, h, ch) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, ch); };

  // 1) 履带: 左右各 6 列, 外/内沿 1px 暗形成圆柱感; 链节 3 亮 1 缝, 帧1 错 2px
  const cyc = (y) => ((frame === 0 ? y + 6 : y + 4) % 4) < 3 ? 'T' : 't';
  for (let y = 6; y <= 29; y++){
    const ch = cyc(y);
    for (const bx of [1, 25]){
      put(bx, y, 't');
      for (let i = 1; i <= 4; i++) put(bx + i, y, ch);
      put(bx + 5, y, 't');
    }
  }
  // 端部导轮 (压平链节, 让车头和车尾收口)
  rect(1, 6, 6, 1, 'T'); rect(1, 29, 6, 1, 'T');
  rect(25, 6, 6, 1, 'T'); rect(25, 29, 6, 1, 'T');
  put(3, 7, 't'); put(27, 7, 't');
  put(3, 28, 't'); put(27, 28, 't');

  // 2) 车体 x7..24, y6..29: 1px 上沿高光 → 主装甲 → 底/右阴影
  rect(7, 6, 18, 1, 'H');
  rect(7, 7, 18, 20, 'B');
  rect(7, 27, 18, 3, 'S');
  rect(22, 7, 3, 20, 'S');
  for (let x = 8; x <= 21; x += 4){ put(x, 10, 'H'); put(x, 25, 'S'); }   // 铆钉排
  rect(7, 14, 2, 10, 'X');                                                // 类型侧带
  put(10, 7, 'U'); put(21, 7, 'U');                                       // 车灯

  // 3) 八角炮塔 x10..21, y12..23 (两侧各留 3px 车体, 炮塔轮廓才立得住)
  rect(11, 12, 10, 1, 'U');         // 肩顶高光
  rect(10, 13, 12, 1, 'O');         // 肩部主体
  rect(10, 14, 12, 8, 'O');
  rect(10, 14, 12, 1, 'U');         // 顶环 (只留横边, 不要整列左侧高光, 否则成亮框)
  rect(20, 15, 2, 7, 'o');          // 右侧暗面
  rect(11, 22, 10, 1, 'o');
  rect(12, 23, 8, 1, 'o');
  rect(15, 17, 3, 3, 'Y');          // 舱盖
  put(16, 18, 'U');

  // 4) 炮管: fast(橙) 双主炮齐射, 其余单管
  if (kind === 'fast'){
    // 双主炮: 两根 4px 管, 中间 2px 缝; 整组 x11..20, 中心 15.5 与车身/炮塔严丝合缝
    rect(11, 0, 4, 14, 'F');
    rect(17, 0, 4, 14, 'F');
    rect(11, 0, 1, 14, 'R');
    rect(15, 0, 2, 14, 'R');
    rect(20, 0, 1, 14, 'R');
    put(12, 0, 'G'); put(13, 0, 'G');   // 左炮口内孔 (左右对称)
    put(18, 0, 'G'); put(19, 0, 'G');   // 右炮口内孔
    rect(11, 7, 10, 1, 'R');            // 卡箍横梁 (暗灰, 不抢炮口金色)
  } else {
    rect(14, 0, 4, 14, 'F');
    rect(17, 0, 1, 14, 'R');
    put(15, 0, 'G'); put(16, 0, 'G');
    rect(13, 7, 6, 2, 'G');
  }

  return rows;
}
const TANKMAP = {
  // 统一层次: H/U 亮 > B/O 主 > S/o 暗; 履带 t 用深灰不用纯黑(否则成空洞)
  // f(副炮管) 只在 power 上有映射, 其余类型留空 → 单管坦克不会被撑粗
  // R = 炮管右缘暗线, 必须比 F 暗一档, 炮管轮廓才出得来
  player: { T:1, t:0, B:13, H:11, S:12, U:11, O:13, o:12, F:2,  R:12, G:3,  X:12, Y:10 },
  basic:  { T:1,  t:0, B:2,  H:3,  S:1,  U:3,  O:2,  o:1,  F:3,  R:1,  G:4,  X:2,  Y:3 },
  fast:   { T:2,  t:1, B:9,  H:10, S:8,  U:10, O:9,  o:8,  F:2,  R:1,  G:11, X:4,  Y:4 },
  power:  { T:2,  t:1, B:14, H:15, S:1,  U:4,  O:15, o:14, F:3,  R:1,  G:4,  X:14, Y:4 },
  armor:  { T:2,  t:1, B:3,  H:4,  S:2,  U:4,  O:2,  o:1,  F:3,  R:2,  G:4,  X:1,  Y:1 },
  p2: { T:1, t:0, B:8, H:9, S:5, U:11, O:8, o:5, F:3, R:1, G:4, X:8, Y:10 },   // 红方坦克 (PvP)
};
// 面板 NEXT 7x7 迷你坦克
const MINI_UP = [
  "..GGG..",
  "..GGG..",
  "TTTTTTT",
  "TBBBBBT",
  "TBBBBBT",
  "TTTTTTT",
  "TTTTTTT",
];
// 8x8(4x4离屏) 敌方计数小坦克
function eyIcon(body, label){
  return spriteFromRows(
    ['.GG.', 'BBBB', 'BBBB', 'BBBB'],
    { G: 4, B: body }, label);
}

// ---- 砖墙 32x32: 8x4 砖(2:1) 4列×8行 交错错缝; 灰浆缝深色(J) / 砖面本色(M) / 砖顶 1px 高光(L) / 砖底 1px 阴影(S)
// 4 种破损变体: v0 完整 / v1 缺一角 / v2 中间裂纹 / v3 半边掉渣
function brickRows(v){
  const rows = [];
  for (let y = 0; y < 32; y++){
    const band = Math.floor(y / 4);
    const joints = band % 2 === 0 ? [0, 8, 16, 24] : [4, 12, 20, 28];   // 不含 31: 右边界由下一块的 x=0 承接, 拼接才连续
    let s = '';
    for (let x = 0; x < 32; x++){
      const jx = joints.includes(x);
      let ch = 'M';
      if (jx) ch = 'J';                                  // 竖直砖缝(深色灰浆)
      if (y % 4 === 0 && !jx) ch = 'L';                  // 砖顶 1px 高光
      if (y % 4 === 3 && !jx) ch = 'S';                   // 砖底 1px 阴影
      s += ch;
    }
    rows.push(s);
  }
  const put = (yy, xx, ch) => { if (yy >= 0 && yy < 32 && xx >= 0 && xx < 32) rows[yy] = rows[yy].slice(0, xx) + ch + rows[yy].slice(xx + 1); };
  switch (v){
    case 1:   // 缺一角 (右上角斜咬) + 零星崩点
      for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a + b < 4) put(2 + a, 26 + b, 'X');
      put(5, 25, 'X'); put(6, 29, 'X'); put(6, 30, 'X'); put(7, 28, 'X');
      put(20, 3, 'X'); put(21, 4, 'X');
      break;
    case 2:   // 中间裂纹 (竖向 1px 锯齿裂缝 + 两侧崩点)
      let cx = 15;
      for (let y = 4; y < 29; y += 2){
        put(y, cx, 'J');
        if ((y / 2) % 3 === 0){ put(y, cx + 1, 'J'); cx = cx + 2 > 18 ? 14 : cx + 2; } else cx = cx === 15 ? 16 : 15;
      }
      put(9, 13, 'X'); put(9, 18, 'X'); put(15, 12, 'X'); put(21, 19, 'X');
      break;
    case 3:   // 半边掉渣 (下半左半边大面积崩落 + 边缘残砖)
      for (let y = 18; y < 30; y += 3)
        for (let x = 1; x < 15; x += 4){ put(y, x, 'X'); put(y + 1, x + 1, 'X'); }
      put(16, 5, 'X'); put(16, 6, 'X'); put(17, 9, 'X'); put(17, 10, 'X');
      for (let y = 24; y < 30; y += 2) for (let x = 19; x < 31; x += 5) put(y, x, 'X');
      break;
  }
  return rows;
}
// ---- 钢墙 32x32: 8px 明暗交替拉丝(跨格连续) + 四角 2x2 螺栓 + 无边界描边 ----
function steelRows(gold){
  const rows = [];
  for (let y = 0; y < 32; y++){
    const band = Math.floor(y / 4) % 2 === 0 ? 'A' : 'B';   // 8px 周期, 32 可整除 → 上下拼接不出断带
    let s = '';
    for (let x = 0; x < 32; x++){
      let ch = band;
      // 四角 2x2 螺栓: (3,3)(27,3)(3,27)(27,27) 起, 中心(右下像素) 1px 暗点
      const boltx = x === 3 || x === 4 || x === 27 || x === 28;
      const bolty = y === 3 || y === 4 || y === 27 || y === 28;
      if (boltx && bolty){
        ch = (x === 4 || x === 28) && (y === 4 || y === 28) ? 'd' : 'b';
      }
      s += ch;
    }
    rows.push(s);
  }
  return rows;
}
// ---- 水 32x32 x4帧: 波纹每帧错开 8px 形成流动 + 3~5 个 1x2 亮白高光随帧移动 (本色14/波纹15/高光4) ----
function waterRows(f){
  const rows = [];
  for (let y = 0; y < 32; y++){
    let s = '';
    for (let x = 0; x < 32; x++){
      const p1 = (x + f * 8) % 32;
      const p2 = (x - f * 8 + 32) % 32;
      const w1 = y % 8 === 2 && p1 < 14;
      const w2 = y % 8 === 6 && p2 >= 6;
      s += (w1 || w2) ? 'W' : 'B';
    }
    rows.push(s);
  }
  // 3~5 个 1x2 亮白高光 (随帧右移 8px)
  const HL = [[3, 5], [11, 18], [19, 26], [27, 9], [7, 29]];
  for (const [yy, xx0] of HL.slice(0, 3 + (f % 2))){
    const xx = (xx0 + f * 8) % 32;
    rows[yy] = rows[yy].slice(0, xx) + 'H' + rows[yy].slice(xx + 1);
    rows[yy + 1] = rows[yy + 1].slice(0, xx) + 'H' + rows[yy + 1].slice(xx + 1);
  }
  return rows;
}
// ---- 草 32x32 三层: 底层暗绿随机铺满(留隙透地) / 中层草簇 / 顶层 1px 草尖(随机倾斜) (暗绿12/绿13/草尖13+米黄11) ----
function grassRows(){
  let sd = 99;
  const rnd = () => { sd |= 0; sd = sd + 0x6D2B79F5 | 0; let t = Math.imul(sd ^ sd >>> 15, 1 | sd); sd = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const M32 = Array.from({ length: 32 }, () => Array(32).fill(0));
  const put = (x, y, v) => { if (x >= 0 && x < 32 && y >= 0 && y < 32) M32[y][x] = v; };
  // L1 底色: 深绿实心铺满 —— 草丛是成片的灌木, 底不能透出地面碎点
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++)
      put(x, y, 1);
  // L2 草叶: 38 根 1~2px 短叶, 随机位置 + 随机左右分叉 (不用规则网格, 否则成花纹布)
  for (let i = 0; i < 38; i++){
    const x = (rnd() * 32) | 0, y = 1 + ((rnd() * 30) | 0);
    put(x, y, 2);
    if (rnd() < 0.55) put(x, y + 1, 2);
    if (rnd() < 0.35) put(x + (rnd() < 0.5 ? -1 : 1), y, 2);
  }
  // L3 几处更深的一簇 (聚拢感, 让草丛有疏密)
  for (let i = 0; i < 8; i++){
    const cx = 2 + ((rnd() * 27) | 0), cy = 2 + ((rnd() * 27) | 0);
    put(cx, cy, 2); put(cx + 1, cy, 2); put(cx, cy + 1, 2);
    put(cx + 2, cy + 1, 2); put(cx + 1, cy + 2, 2);
  }
  return M32.map(r => r.map(v => 'LMTu.'[v]).join(''));
}
// ---- 基地老鹰 32x32 (程序化生成, 翅膀三层羽毛 3/2/1, 尾羽渐宽) ----
function eagleRows(){
  const rows = [];
  for (let y = 0; y < 32; y++){
    let s = '.'.repeat(32);
    const put = (x0, x1, ch) => { for (let x = x0; x <= x1; x++) s = s.slice(0, x) + ch + s.slice(x + 1); };
    if (y === 1) put(15, 16, '3');
    if (y === 2) put(14, 17, '3');
    if (y === 3){ put(14, 17, '3'); put(15, 16, 'y'); }
    if (y === 4){ put(14, 17, '3'); put(15, 16, 'y'); }
    if (y === 5) put(15, 16, '3');
    if (y >= 6 && y <= 19){                    // 翅膀: 内 3(亮) / 中 2 / 外 1(羽尖交错)
      put(10, 12, '3'); put(19, 21, '3');
      put(6, 9, '2'); put(22, 25, '2');
      if (y % 2 === 0){ put(2, 5, '1'); put(26, 29, '1'); }
      else { put(3, 5, '1'); put(26, 28, '1'); }
    }
    if (y === 9){ put(6, 10, '1'); put(21, 25, '1'); }   // 翅膀羽毛: 每侧 3 道 1px 斜线
    if (y === 13){ put(5, 9, '1'); put(22, 26, '1'); }
    if (y === 17){ put(4, 8, '1'); put(23, 27, '1'); }
    if (y >= 6 && y <= 23){                     // 躯干
      put(13, 18, '2');
      if (y <= 8) put(13, 18, '3');
      if (y >= 20) put(13, 18, '1');
    }
    if (y >= 24 && y <= 27){                    // 尾羽渐宽
      const w = 2 + ((y - 24) >> 1);
      put(15 - w, 16 + w, '1');
    }
    if (y === 28) put(10, 21, '3');             // 1px 亮边
    if (y === 29 || y === 30) put(8, 23, '1');  // 2px 深色基座
    rows.push(s);
  }
  return rows;
}
const EAGLE = eagleRows();
// ---- 废墟 16x16 ----
const RUBBLE = [
  "................",
  "................",
  "................",
  "................",
  ".....11.........",
  "....111.11......",
  "....212.11......",
  ".....11111......",
  "......121.22....",
  ".....212212.....",
  "......2112......",
  ".......11.......",
  "................",
  "................",
  "................",
  "................",
];
// ---- 爆炸 32x32 x6帧 (50ms/帧, 总 300ms): 白核→黄核+橙环→橙核+火星→红橙破裂+烟→暗红碎片→灰余烟 ----
function boomRows(f){
  const rows = Array.from({ length: 32 }, () => '.'.repeat(32));
  const put = (xx, yy, ch) => { if (xx >= 0 && xx < 32 && yy >= 0 && yy < 32) rows[yy] = rows[yy].slice(0, xx) + ch + rows[yy].slice(xx + 1); };
  const disc = (cx, cy, r, ch) => {          // 圆形实心 (欧氏距离)
    const r2 = r * r + r * 0.7;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++)
        if (dx * dx + dy * dy <= r2) put(cx + dx, cy + dy, ch);
  };
  const ring = (cx, cy, r, ch) => {          // 圆形环
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++){
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > r - 1.3 && d <= r + 0.5) put(cx + dx, cy + dy, ch);
      }
  };
  switch (f){
    case 0: disc(16, 16, 4, 'W'); break;                                        // 白核
    case 1: disc(16, 16, 7, 'Y'); ring(16, 16, 9, 'O'); break;                // 黄核 + 橙环
    case 2: disc(16, 16, 11, 'O'); disc(16, 16, 7, 'Y');                      // 橙核 + 火星 4 点
      put(3, 6, 'W'); put(28, 6, 'Y'); put(4, 26, 'Y'); put(28, 26, 'W'); break;
    case 3: disc(16, 16, 13, 'O'); disc(16, 16, 9, 'R');                      // 红橙破裂 + 烟 6 点
      put(2, 4, 'G'); put(29, 8, 'G'); put(3, 27, 'G'); put(28, 25, 'G'); put(16, 30, 'G'); put(15, 2, 'G'); break;
    case 4: {                                                                  // 暗红碎片扩散
      for (const [px, py] of [[7, 9], [24, 8], [5, 22], [26, 23], [13, 5], [19, 26], [11, 15], [21, 17]]) disc(px, py, 2, 'R');
      disc(16, 16, 2, 'W');
      break;
    }
    case 5: disc(16, 16, 7, 'G'); disc(16, 16, 3, 'g'); break;                // 灰余烟淡出
  }
  return rows;
}
// ---- 小火花 8x8 (命中墙面 0.15s) ----
function sparkRows(){
  const rows = [];
  for (let y = 0; y < 8; y++){
    let s = '';
    for (let x = 0; x < 8; x++){
      const dx = Math.abs(x - 3.5), dy = Math.abs(y - 3.5);
      const d = Math.sqrt(dx * dx + dy * dy);
      s += d <= 1.2 ? 'W' : d <= 2.4 ? 'Y' : '.';
    }
    rows.push(s);
  }
  return rows;
}
// ---- 出怪旋星 16x16 ×4帧 ----
function starRows(f){
  const [col, len, th] = [[4, 5, 1], [10, 6, 1.6], [4, 7.5, 2], [9, 8, 2.4]][f];
  const L = { 4: 'w', 10: 'y', 9: 'o' }[col];
  const rows = [];
  for (let y = 0; y < 16; y++){
    let s = '';
    for (let x = 0; x < 16; x++){
      const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5);
      s += ((dx <= th && dy <= len) || (dy <= th && dx <= len)) ? L : '.';
    }
    rows.push(s);
  }
  return rows;
}
// ---- 道具 20x20 (外框1px + 内阴影1px + 12x12 图标, 图标自带左上高光/右下投影) ----
const GLYPHS = {
  star: [
    ".....YY.....",
    ".....YY.....",
    "....YYYY....",
    "....YYYY....",
    "YYYYYYYYYYYY",
    ".YYYYYYYYYY.",
    "..YYYYYYYY..",
    "..YYYYYYYY..",
    ".YYYY..YYYY.",
    ".YYY....YYY.",
    "............",
    "............",
  ],
  C: [
    "..YYYYYYYY..",
    ".Y........Y.",
    "Y....YY....Y",
    "Y....YY....Y",
    "Y....YY....Y",
    "Y....YYY...Y",
    "Y..........Y",
    "Y..........Y",
    ".Y........Y.",
    "..YYYYYYYY..",
    "............",
    "............",
  ],
  S: [
    ".....YY.....",
    ".....YY.....",
    ".....YY.....",
    ".....YY.....",
    ".....YY.....",
    "....YYYY....",
    "...YYYYYY...",
    "..YYYYYYYY..",
    "..YYYYYYYY..",
    "...YYYYYY...",
    "....YYYY....",
    "............",
  ],
  G: [
    ".....YY.....",
    "....Y..Y....",
    ".....YY.....",
    "....YYYY....",
    "..YYYYYYYY..",
    ".YYYYYYYYYY.",
    ".YYYYYYYYYY.",
    ".YYYYYYYYYY.",
    ".YYYYYYYYYY.",
    "..YYYYYYYY..",
    "...YYYYYY...",
    "............",
  ],
  H: [
    "............",
    "....YYYY....",
    "..YYYYYYYY..",
    ".YYYYYYYYYY.",
    "YYYYYYYYYYYY",
    "YYYYYYYYYYYY",
    "YYYYYYYYYYYY",
    "YYYYYYYYYYYY",
    "YYYYYYYYYYYY",
    "............",
    ".....YY.....",
    "............",
  ],
  L: [
    "............",
    "....YYYY....",
    "..YYYYYYYY..",
    ".YYYYYYYYYY.",
    ".Y.YYYYYY.Y.",
    ".YYYYYYYYYY.",
    ".Y.Y..Y.Y.Y.",
    ".YYYYYYYYYY.",
    "..YYYYYYYY..",
    "...YYYYYY...",
    "............",
    "............",
  ],
};
function powerRows(kind, frame){
  const g = GLYPHS[kind], S = 20, off = 4;
  const rows = [];
  for (let y = 0; y < S; y++){
    let s = '';
    for (let x = 0; x < S; x++){
      const edge  = x === 0 || x === S - 1 || y === 0 || y === S - 1;
      const inner = x === 1 || x === S - 2 || y === 1 || y === S - 2;
      s += edge ? (frame ? 'Y' : 'W') : inner ? 'D' : 'I';   // 外框两帧在 白/金 之间跳
    }
    rows.push(s);
  }
  const at = (y, x) => (y >= 0 && y < S && x >= 0 && x < S) ? rows[y][x] : '.';
  const put = (y, x, ch) => { rows[y] = rows[y].slice(0, x) + ch + rows[y].slice(x + 1); };
  // 图标先实心填入
  for (let r = 0; r < g.length; r++)
    for (let c = 0; c < g[r].length; c++)
      if (g[r][c] === 'Y') put(off + r, off + c, 'Y');
  // 再沿图标轮廓补 1px 高光(上)与投影(下), 做出厚度
  const hi = [], lo = [];
  for (let r = 0; r < g.length; r++)
    for (let c = 0; c < g[r].length; c++){
      if (g[r][c] !== 'Y') continue;
      if (at(off + r - 1, off + c) === 'I') hi.push([off + r - 1, off + c]);
      if (at(off + r + 1, off + c) === 'I') lo.push([off + r + 1, off + c]);
    }
  for (const [y, x] of hi) put(y, x, 'W');
  for (const [y, x] of lo) put(y, x, 'D');
  return rows;
}
// ---- 扩散白色冲击环 16/24/32 ----
function ringCanvas(size, r){
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const m = (size - 1) / 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++){
      const d = Math.sqrt((x - m) * (x - m) + (y - m) * (y - m));
      if (d >= r - 1.5 && d <= r + 0.9){
        const p = (y * size + x) * 4;
        img.data[p] = 0xf8; img.data[p + 1] = 0xf8; img.data[p + 2] = 0xf8; img.data[p + 3] = 255;
      }
    }
  g.putImageData(img, 0, 0);
  return c;
}
// ---- 战场地表层 416x416: 底色 + 8x8 明度抖动 + 200 暗点(沙土) + 40 亮点(碎石反光) + 四边 24px 暗角 + 32px 格线 (固定种子) ----
function buildGround(){
  const c = document.createElement('canvas');
  c.width = TW; c.height = TH;   // 416x416
  const g = c.getContext('2d');
  const img = g.createImageData(TW, TH);
  const d = img.data;
  let sd = 1337;
  const rnd = () => { sd |= 0; sd = sd + 0x6D2B79F5 | 0; let t = Math.imul(sd ^ sd >>> 15, 1 | sd); sd = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const base = 0x4a;                                    // PAL[1] = #4a4a4a
  const fill = (x, y, v) => { const i = (y * TW + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; };
  // 底色 + 每 8x8 小块 ±2 明度抖动 (细微颗粒感)
  for (let by = 0; by < TH; by += 8)
    for (let bx = 0; bx < TW; bx += 8){
      const dv = [0, -2, 2][Math.floor(rnd() * 3)];
      for (let y = by; y < by + 8; y++)
        for (let x = bx; x < bx + 8; x++) fill(x, y, base + dv);
    }
  // 200 个 1px 暗点 (比底色暗一级, 沙土)
  for (let i = 0; i < 200; i++) fill((rnd() * TW) | 0, (rnd() * TH) | 0, base - 18);
  // 40 个 2x2 亮点 (比底色亮一级, 碎石反光)
  for (let i = 0; i < 40; i++){
    const x = (rnd() * (TW - 2)) | 0, y = (rnd() * (TH - 2)) | 0;
    fill(x, y, base + 18); fill(x + 1, y, base + 18);
    fill(x, y + 1, base + 18); fill(x + 1, y + 1, base + 18);
  }
  g.putImageData(img, 0, 0);
  // 四边 24px 线性暗角 (边缘比中心暗 ~2 级)
  for (let i = 0; i < 24; i++){
    g.globalAlpha = 0.5 * (1 - i / 24);
    g.fillStyle = '#000';
    g.fillRect(i, 0, 1, TH); g.fillRect(TW - 1 - i, 0, 1, TH);
    g.fillRect(0, i, TW, 1); g.fillRect(0, TH - 1 - i, TW, 1);
  }
  g.globalAlpha = 1;
  // 沿每格 32px 边界 1px 极淡分割线 (8% 透明度, 保留格子秩序感)
  g.fillStyle = 'rgba(255,255,255,0.08)';
  for (let x = 32; x < TW; x += 32) g.fillRect(x, 0, 1, TH);
  for (let y = 32; y < TH; y += 32) g.fillRect(0, y, TW, 1);
  return c;
}
// ---- 全局方向光 (左上打光): 左/上边缘提亮 1 级, 右/下边缘调暗 1 级, 内部像素原样 ----
const _palIdx = {};
PAL.forEach((h, i) => { _palIdx[h] = i; });
// PAL 是按 NES 色板排的, 不是明度顺序: 直接 ±1 会让绿(13)变蓝(14)、橙(9)变黄(10)。
// 这里给每个索引指定同色系内的亮/暗一档。
const PAL_LIGHT = [0, 2, 3, 4, 4, 6, 7, 7, 9, 10, 11, 11, 13, 13, 15, 15];
const PAL_DARK  = [0, 0, 1, 2, 3, 5, 5, 6, 8,  8,  9, 10, 12, 12, 14, 14];
function applyBevel(c){
  try{
    const g = c.getContext('2d');
    const img = g.getImageData(0, 0, c.width, c.height);
    const d = img.data, w = c.width, h = c.height;
    const hexOf = i => '#' + (((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]) >>> 0).toString(16).padStart(6, '0');
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++){
        const i = (y * w + x) * 4;
        if (!d[i + 3]) continue;
        const idx = _palIdx[hexOf(i)];
        if (idx === undefined) continue;                 // 非调色板色(无), 保持原样
        const light = (x === 0 || !d[i - 4 + 3]) || (y === 0 || !d[i - w * 4 + 3]);
        const dark = (x === w - 1 || !d[i + 4 + 3]) || (y === h - 1 || !d[i + w * 4 + 3]);
        let ni = idx;
        if (light) ni = PAL_LIGHT[idx];                   // 同色系提亮一档
        else if (dark) ni = PAL_DARK[idx];                // 同色系调暗一档
        if (ni === idx) continue;
        const hh = PAL[ni];
        d[i] = parseInt(hh.slice(1, 3), 16);
        d[i + 1] = parseInt(hh.slice(3, 5), 16);
        d[i + 2] = parseInt(hh.slice(5, 7), 16);
      }
    g.putImageData(img, 0, 0);
  } catch (e){ /* node 测试桩无像素数据时静默跳过 */ }
  return c;
}
// ---- 投影 (逐行 fillRect 椭圆近似, 保持像素感, 不用 arc) ----
function drawShadow(x, y, w, h){
  const prof = h === 6 ? [0.54, 0.83, 1, 1, 0.83, 0.54] : [0.6, 0.9, 1, 0.9, 0.6];
  oc.fillStyle = 'rgba(0,0,0,0.28)';
  for (let i = 0; i < h; i++){
    const hw = Math.round(w * prof[i]);
    oc.fillRect(x + Math.round((w - hw) / 2), y + i, hw, 1);
  }
}
// ---- 街机侧栏底纹 (深灰 + 16px 网格线) ----
function buildPanelBg(){
  const c = document.createElement('canvas');
  c.width = 94; c.height = OY;
  const g = c.getContext('2d');
  g.fillStyle = PAL[1]; g.fillRect(0, 0, 94, OY);
  g.globalAlpha = 0.2;
  g.fillStyle = PAL[2];
  for (let y = 16; y < OY; y += 16) g.fillRect(0, y, 94, 2);
  for (let x = 16; x < 94; x += 16) g.fillRect(x, 0, 2, OY);
  g.globalAlpha = 1;
  g.fillStyle = PAL[0];
  g.fillRect(0, 0, 94, 2);
  g.fillRect(92, 0, 2, OY);
  g.fillRect(0, OY - 2, 94, 2);
  return c;
}
// ---- 组装全部精灵 ----
const SPR = {};
(function buildSprites(){
  SPR.tank = {};
  for (const name of ['player', 'basic', 'fast', 'power', 'armor', 'p2']){
    SPR.tank[name] = [0, 1].map(f => {
      const rows = [tankArt(f, name), rot90(tankArt(f, name)), rot90(rot90(tankArt(f, name))), rot90(rot90(rot90(tankArt(f, name))))];
      return rows.map(r => applyBevel(spriteFromRows(r, TANKMAP[name], 'tank:' + name + ':' + f)));
    }); // [帧][4方向] (方向光 bevel)
  }
  SPR.mini = {};
  for (const t of ['basic', 'fast', 'power', 'armor', 'p2'])
    SPR.mini[t] = spriteFromRows(MINI_UP, { G: TANKMAP[t].G, T: TANKMAP[t].T, B: TANKMAP[t].B }, 'mini:' + t);
  SPR.eyIcon = {
    basic: eyIcon(2, 'eyi'), fast: eyIcon(9, 'eyi'), power: eyIcon(14, 'eyi'), armor: eyIcon(3, 'eyi'),
  };
  // 砖 4 破损变体: 纹理自带跨格连续明暗, 不套 applyBevel(否则每块都会多出一圈内框)
  SPR.brick = [0, 1, 2, 3].map(v => spriteFromRows(brickRows(v), { L:7, M:6, S:5, J:1, X:0 }, 'brick' + v));
  SPR.steel = spriteFromRows(steelRows(false), { h:3, A:2, B:1, s:0, b:3, d:0 }, 'steel');
  SPR.steelG = spriteFromRows(steelRows(true), { h:11, A:10, B:9, s:8, b:11, d:8 }, 'steelG');
  SPR.water = [0, 1, 2, 3].map(f => spriteFromRows(waterRows(f), { B:14, W:15, H:4 }, 'water' + f));
  SPR.grass = spriteFromRows(grassRows(), { L:12, M:12, T:13, u:13 }, 'grass');   // 收成两种绿, 去掉米黄反光, 跟冷灰场景统一
  SPR.base = applyBevel(spriteFromRows(EAGLE, { '1':1, '2':2, '3':3, y:10 }, 'eagle'));
  // PvP 红方基地: 同形不同色 (暗红/红/橙), 免得双方分不清哪只鹰是自己的
  SPR.baseRed = applyBevel(spriteFromRows(EAGLE, { '1':5, '2':8, '3':9, y:11 }, 'eagleR'));
  SPR.rubble = spriteFromRows(RUBBLE, { '1':1, '2':2 }, 'rubble');
  SPR.boom = [0, 1, 2, 3, 4, 5].map(f => spriteFromRows(boomRows(f), { W:4, Y:10, O:9, R:8, G:2, g:1 }, 'boom' + f));
  SPR.spark = spriteFromRows(sparkRows(), { W:4, Y:10 }, 'spark');
  SPR.star = [0, 1, 2, 3].map(f => spriteFromRows(starRows(f), { w:4, y:10, o:9 }, 'star' + f));
  SPR.ring = [ringCanvas(32, 10), ringCanvas(48, 18), ringCanvas(64, 28)];
  SPR.ground = buildGround();
  SPR.panelBg = buildPanelBg();
  SPR.power = {};
  for (const k of ['star', 'S', 'C', 'G', 'H', 'L']){
    SPR.power[k] = [powerRows(k, 0), powerRows(k, 1)].map((r, i) =>
      spriteFromRows(r, { W:4, Y:10, I: i === 0 ? 14 : 8, D:1 }, 'power' + k));
  }
})();

// ---- 6x10 点阵字体 (信息栏专用: 0-9 + 所需字母, 字距 1px, 高位=左列) ----
const FONT6X10 = {
  '0':[30,33,36,39,38,38,38,38,33,30],
  '1':[8,24,8,8,8,8,8,8,28,63],
  '2':[30,33,33,3,6,12,24,48,63,63],
  '3':[28,34,33,2,12,2,33,34,33,28],
  '4':[4,12,28,20,63,4,4,4,4,4],
  '5':[63,32,32,60,6,33,33,34,33,28],
  '6':[24,36,40,44,63,33,33,34,33,28],
  '7':[63,63,2,4,4,8,8,16,16,16],
  '8':[28,34,33,34,28,34,33,34,33,28],
  '9':[28,34,33,34,30,2,33,34,33,30],
  'A':[12,30,33,33,63,33,33,33,33,33],
  'C':[28,36,32,32,32,32,32,32,36,28],
  'E':[63,32,32,60,32,32,32,32,32,63],
  'G':[28,36,32,32,46,34,34,33,34,28],
  'I':[63,8,8,8,8,8,8,8,8,63],
  'L':[32,32,32,32,32,32,32,32,32,63],
  'M':[33,51,59,46,42,42,33,33,33,33],
  'N':[33,49,57,45,42,37,34,33,33,33],
  'O':[28,34,33,33,33,33,33,33,34,28],
  'P':[60,34,33,34,60,32,32,32,32,32],
  'R':[60,34,33,34,60,40,36,34,33,33],
  'S':[30,33,32,44,6,2,33,34,33,30],
  'T':[63,8,8,8,8,8,8,8,8,8],
  'U':[33,33,33,33,33,33,33,33,34,28],
  'V':[33,33,33,33,33,20,20,8,8,8],
  'Y':[33,20,20,8,8,8,8,8,8,8],
  ' ':[0,0,0,0,0,0,0,0,0,0],
};
// 6x10 点阵文字 (x 绝对离屏坐标, sc 整数倍, 4邻域 1px 深色描边)
function drawText610(ctx, str, x, y, sc, col, outCol = 0){
  const chars = String(str).toUpperCase();
  _tpx.length = 0;
  for (let i = 0; i < chars.length; i++){
    const gl = FONT6X10[chars[i]] || FONT6X10[' '];
    for (let r = 0; r < 10; r++)
      for (let c = 0; c < 6; c++)
        if (gl[r] & (32 >> c)) _tpx.push(x + i * 7 * sc + c * sc, y + r * sc);
  }
  ctx.fillStyle = PAL[outCol];
  for (let i = 0; i < _tpx.length; i += 2){
    const a = _tpx[i], b = _tpx[i + 1];
    ctx.fillRect(a - 1, b, sc, sc);
    ctx.fillRect(a + sc, b, sc, sc);
    ctx.fillRect(a, b - 1, sc, sc);
    ctx.fillRect(a, b + sc, sc, sc);
  }
  ctx.fillStyle = PAL[col];
  for (let i = 0; i < _tpx.length; i += 2) ctx.fillRect(_tpx[i], _tpx[i + 1], sc, sc);
}
// ---- 粒子池(上限300, 对象复用, 热路径零 new) ----
const PMAX = 300;
const pool = new Array(PMAX);
for (let i = 0; i < PMAX; i++) pool[i] = { on:false, x:0, y:0, vx:0, vy:0, age:0, life:1, c:4, w:2, h:1, g:0 };
let poolCur = 0;
function spawnPart(x, y, vx, vy, life, c, w, h, g){
  const p = pool[poolCur];
  poolCur = (poolCur + 1) % PMAX;
  p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.age = 0; p.life = life; p.c = c; p.w = w; p.h = h; p.g = g;
}
function spawnBoomParts(wx, wy){
  for (let i = 0; i < 12; i++){ // 碎片
    const a = i / 12 * Math.PI * 2, sp = 40 + Math.random() * 130;
    spawnPart(wx, wy, Math.cos(a) * sp, Math.sin(a) * sp - 30, 0.3 + Math.random() * 0.25, [4,10,9][i % 3], 2, 1, 170);
  }
  for (let i = 0; i < 8; i++){ // 火花
    const a = i / 8 * Math.PI * 2, sp = 90 + Math.random() * 170;
    spawnPart(wx, wy, Math.cos(a) * sp, Math.sin(a) * sp, 0.18 + Math.random() * 0.1, i % 2 ? 4 : 10, 1, 1, 0);
  }
}
function updateParts(dt){
  for (let i = 0; i < PMAX; i++){
    const p = pool[i];
    if (!p.on) continue;
    p.age += dt;
    if (p.age >= p.life){ p.on = false; continue; }
    p.vy += p.g * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
}
// 粒子重置(换关卡时)
function resetParts(){ for (let i = 0; i < PMAX; i++) pool[i].on = false; }
let shakeT = 0, lastNow = 0, lastDtR = 0;
const fxSeen = new Set();
function detectNewFX(){
  for (const f of FX){
    if (!fxSeen.has(f)){
      fxSeen.add(f);
      if (!f.small && !f.mz){ spawnBoomParts(f.x, f.y); shakeT = 0.08; } // 大爆炸 → 80ms 震动 (枪口闪光不触发)
    }
  }
  if (fxSeen.size > 100){ fxSeen.clear(); for (const f of FX) fxSeen.add(f); }
}
// 履带印层 (战场局部坐标, 416x416)
const trackCv = document.createElement('canvas');
trackCv.width = TW; trackCv.height = TH;
const tctx = trackCv.getContext('2d');
// 移动坦克列表(模块级复用, 同屏最多 3 敌 + 1 玩家)
const _mvTank = new Array(8), _mvFlag = new Array(8);
let _mvCount = 0;
function stampTracks(){
  for (let i = 0; i < _mvCount; i++){
    if (!_mvFlag[i]) continue;
    const t = _mvTank[i];
    const X = Math.round(t.x), Y = Math.round(t.y);
    tctx.fillStyle = 'rgba(0,0,0,0.16)';
    tctx.fillRect(X, Y + 6, 4, 18);
    tctx.fillRect(X + 26, Y + 6, 4, 18);
    tctx.fillRect(X + 6, Y, 18, 4);
    tctx.fillRect(X + 6, Y + 26, 18, 4);
  }
}
const treadMap = new Map();
function treadFrameOf(t, dt){
  let s = treadMap.get(t);
  if (!s){ s = { px:t.x, py:t.y, clock:0, f:0 }; treadMap.set(t, s); }
  const moved = t.x !== s.px || t.y !== s.py;
  if (moved){ s.clock += dt; s.f = Math.floor(s.clock * 9) % 2; s.px = t.x; s.py = t.y; }
  return { f: s.f, moved };
}
let introStage = -1;

// ---- 战场绘制 (离屏全分辨率: 世界 1:1, 棋盘原点 BX,BY=16,16, 格 32px) ----
function drawGrid(now){
  const wf = Math.floor(now / 1000 * 4) % 4;    // 水 4 帧流动
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++){
      const cell = grid[r][c];
      const x = c * 32, y = r * 32;
      if (cell.t === T_BRICK){
        // 完整墙体统一用 v=0 纹理, 砖缝才能跨格连续; 只有受损格才开裂/崩角
        const vi = cell.hp <= 1 ? ((r + c) % 2 === 0 ? 2 : 3) : 0;
        oc.drawImage(SPR.brick[vi], x, y, 32, 32);
      }
      else if (cell.t === T_STEEL){
        const isGold = (G.shovelSaved || []).some(s => s.r === r && s.c === c);
        oc.drawImage(isGold ? SPR.steelG : SPR.steel, x, y, 32, 32);
        // 铁墙 5 点耐久, 得让玩家看得出"打了几下": 每掉一点多一道暗色裂纹
        if (!isGold && cell.hp < 5){
          oc.fillStyle = PAL[0];
          if (cell.hp <= 4){ oc.fillRect(x + 9, y + 6, 2, 6); oc.fillRect(x + 11, y + 11, 2, 5); }
          if (cell.hp <= 3){ oc.fillRect(x + 20, y + 17, 2, 7); oc.fillRect(x + 22, y + 23, 2, 4); }
          if (cell.hp <= 2){ oc.fillRect(x + 5, y + 21, 6, 2); oc.fillRect(x + 11, y + 23, 5, 2); }
          if (cell.hp <= 1){ oc.fillRect(x + 15, y + 3, 2, 8); oc.fillRect(x + 17, y + 9, 4, 2); oc.fillRect(x + 25, y + 25, 3, 2); }
        }
      }
      else if (cell.t === T_WATER) oc.drawImage(SPR.water[wf], x, y, 32, 32);
      else if (cell.t === T_BASE){
        drawShadow(x + 1, y + 27, 30, 5);        // 基地投影 (比坦克更宽)
        const isRedBase = G.mode === 'pvp' && r === G.baseR2 && c === G.baseC2;
        oc.drawImage(isRedBase ? SPR.baseRed : SPR.base, x, y, 32, 32);
      }
      else if (cell.t === T_RUBBLE) oc.drawImage(SPR.rubble, x, y, 32, 32);
      // 草丛在坦克之上再画(遮挡下半身)
    }
  drawWallEdges();
}
// 整片墙的外沿描边: 只在与非同类墙相邻处画 1px 高光/阴影, 同族相邻则无缝
function isSameWall(r, c, kind){
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return false;
  return grid[r][c].t === kind;
}
function drawWallEdges(){
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++){
      const kind = grid[r][c].t;
      if (kind !== T_BRICK && kind !== T_STEEL && kind !== T_BASE) continue;
      const x = c * 32, y = r * 32;
      if (!isSameWall(r - 1, c, kind)){ oc.fillStyle = 'rgba(255,255,255,.20)'; oc.fillRect(x, y, 32, 1); }
      if (!isSameWall(r, c - 1, kind)){ oc.fillStyle = 'rgba(255,255,255,.13)'; oc.fillRect(x, y, 1, 32); }
      if (!isSameWall(r + 1, c, kind)){ oc.fillStyle = 'rgba(0,0,0,.34)';       oc.fillRect(x, y + 31, 32, 1); }
      if (!isSameWall(r, c + 1, kind)){ oc.fillStyle = 'rgba(0,0,0,.26)';       oc.fillRect(x + 31, y, 1, 32); }
    }
}
function drawGrass(){
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      if (grid[r][c].t === T_GRASS) oc.drawImage(SPR.grass, c * 32, r * 32, 32, 32);
}
function drawPowerup(p){
  const x = Math.round(p.x) - 10, y = Math.round(p.y) - 10;
  const KEY = { star:'star', shovel:'S', clock:'C', grenade:'G', helmet:'H', life:'L' };
  const sp = SPR.power[KEY[p.type] || 'star'][Math.floor(p.t * 6) % 2 === 0 ? 0 : 1];
  oc.drawImage(sp, x, y, sp.width, sp.height);
}
function drawEntities(now){
  const stf = Math.floor(now / 1000 * 10) % 4;
  _mvCount = 0;
  for (const e of E){
    const X = Math.round(e.x), Y = Math.round(e.y);
    const tf = treadFrameOf(e, lastDtR);
    _mvTank[_mvCount] = e; _mvFlag[_mvCount] = tf.moved; _mvCount++;
    if (e.spawnT > 0){ oc.drawImage(SPR.star[stf], X, Y, 32, 32); continue; }
    drawShadow(X + 2, Y + 26, 26, 6);             // 坦克投影 (26x6, 偏右下)
    oc.drawImage(SPR.tank[e.type][tf.f][e.dir], X, Y, 32, 32);
    if (G.freezeT > 0){ oc.globalAlpha = 0.5; oc.fillStyle = PAL[14]; oc.fillRect(X, Y, 30, 30); oc.globalAlpha = 1; }
    if (e.invuln > 0 && Math.floor(now / 100) % 2 === 0){ oc.globalAlpha = 0.6; oc.fillStyle = PAL[4]; oc.fillRect(X, Y, 30, 30); oc.globalAlpha = 1; }
    if (e.type === 'armor' && e.hp > 1){ oc.fillStyle = PAL[4]; oc.fillRect(X + 12, Y + 12, 6, 6); }
  }
  let pMoved = false;
  if (P.alive){
    const X = Math.round(P.x), Y = Math.round(P.y);
    const tf = treadFrameOf(P, lastDtR);
    pMoved = tf.moved;
    _mvTank[_mvCount] = P; _mvFlag[_mvCount] = pMoved; _mvCount++;
    if (P.spawnT > 0) oc.drawImage(SPR.star[stf], X, Y, 32, 32);
    else {
      drawShadow(X + 2, Y + 26, 26, 6);           // 玩家坦克投影
      oc.drawImage(SPR.tank.player[tf.f][P.dir], X, Y, 32, 32);
      // 破甲标记: 金色十字准星, 锚定车体正中心 (X+14,Y+14), 四向旋转都不会漂
      if (P.power){
        oc.fillStyle = PAL[9];  oc.fillRect(X + 12, Y + 12, 6, 6);   // 暗黄底
        oc.fillStyle = PAL[10]; oc.fillRect(X + 14, Y + 12, 2, 6);   // 竖臂
        oc.fillRect(X + 12, Y + 14, 6, 2);                           // 横臂
        oc.fillStyle = PAL[4];  oc.fillRect(X + 14, Y + 14, 2, 2);   // 中心亮点
      }
      // 一次性护盾: 环绕车体的亮青框 (呼吸), 不用半透明覆盖, 免得和出生无敌的白闪混在一起
      if (P.shield > 0){
        oc.fillStyle = (Math.floor(now / 220) % 2) ? PAL[15] : PAL[11];
        oc.fillRect(X - 3, Y - 1, 36, 2);
        oc.fillRect(X - 3, Y + 29, 36, 2);
        oc.fillRect(X - 3, Y + 1, 2, 28);
        oc.fillRect(X + 31, Y + 1, 2, 28);
      }
      if (P.invuln > 0 && Math.floor(now / 100) % 2 === 0){ oc.globalAlpha = 0.6; oc.fillStyle = PAL[4]; oc.fillRect(X, Y, 30, 30); oc.globalAlpha = 1; }
      if (P.invuln > 1.5){
        oc.fillStyle = PAL[15];
        oc.fillRect(X - 2, Y - 2, 34, 2);
        oc.fillRect(X - 2, Y + 30, 34, 2);
        oc.fillRect(X, Y - 2, 2, 32);
        oc.fillRect(X + 30, Y, 2, 32);
      }
    }
  }
  // 红方坦克 (仅 PvP): 另一半玩家, 之前只画了绿方和敌人, 这里补上
  if ((G.mode === 'pvp' || G.mode === 'net') && P2 && P2.alive){
    const X2 = Math.round(P2.x), Y2 = Math.round(P2.y);
    const tf2 = treadFrameOf(P2, lastDtR);
    _mvTank[_mvCount] = P2; _mvFlag[_mvCount] = tf2.moved; _mvCount++;
    if (P2.spawnT > 0) oc.drawImage(SPR.star[stf], X2, Y2, 32, 32);
    else {
      drawShadow(X2 + 2, Y2 + 26, 26, 6);
      oc.drawImage(SPR.tank.p2[tf2.f][P2.dir], X2, Y2, 32, 32);
      if (P2.power){
        oc.fillStyle = PAL[9];  oc.fillRect(X2 + 12, Y2 + 12, 6, 6);
        oc.fillStyle = PAL[10]; oc.fillRect(X2 + 14, Y2 + 12, 2, 6);
        oc.fillRect(X2 + 12, Y2 + 14, 6, 2);
        oc.fillStyle = PAL[4];  oc.fillRect(X2 + 14, Y2 + 14, 2, 2);
      }
      if (P2.shield > 0){
        oc.fillStyle = (Math.floor(now / 220) % 2) ? PAL[15] : PAL[11];
        oc.fillRect(X2 - 3, Y2 - 1, 36, 2);
        oc.fillRect(X2 - 3, Y2 + 29, 36, 2);
        oc.fillRect(X2 - 3, Y2 + 1, 2, 28);
        oc.fillRect(X2 + 31, Y2 + 1, 2, 28);
      }
      if (P2.invuln > 0 && Math.floor(now / 100) % 2 === 0){ oc.globalAlpha = 0.6; oc.fillStyle = PAL[4]; oc.fillRect(X2, Y2, 30, 30); oc.globalAlpha = 1; }
      if (P2.invuln > 1.5){
        oc.fillStyle = PAL[15];
        oc.fillRect(X2 - 2, Y2 - 2, 34, 2);
        oc.fillRect(X2 - 2, Y2 + 30, 34, 2);
        oc.fillRect(X2, Y2 - 2, 2, 32);
        oc.fillRect(X2 + 30, Y2, 2, 32);
      }
    }
  }
  stampTracks();
  drawGrass();
  for (const b of B){
    const x = Math.round(b.x), y = Math.round(b.y);
    // 弹尾 2px 拖尾 (0.35 透明度)
    const tx = Math.round(x - b.vx * 0.03), ty = Math.round(y - b.vy * 0.03);
    oc.globalAlpha = 0.35;
    oc.fillStyle = b.who === P ? PAL[10] : b.who === P2 ? (P2.power ? PAL[10] : PAL[8]) : PAL[3];
    oc.fillRect(tx, ty, 2, 2);
    oc.fillRect(((tx + x) >> 1) - 1, ((ty + y) >> 1) - 1, 2, 2);
    oc.globalAlpha = 1;
    oc.fillStyle = b.who === P ? (P.power ? PAL[10] : PAL[4]) : b.who === P2 ? (P2.power ? PAL[10] : PAL[8]) : PAL[2];
    oc.fillRect(x - 4, y - 4, 8, 8);
    oc.fillStyle = PAL[1];
    oc.fillRect(x - 2, y - 2, 4, 4);
  }
  for (const f of FX){
    const X = Math.round(f.x), Y = Math.round(f.y);
    if (f.mz){                                     // 枪口闪光 (60ms, 2 帧)
      if (f.age < 0.03){                           // 帧 0: 6x6 黄白块
        oc.fillStyle = PAL[10]; oc.fillRect(X - 3, Y - 3, 6, 6);
        oc.fillStyle = PAL[4]; oc.fillRect(X - 1, Y - 1, 2, 2);
      } else {                                     // 帧 1: 10x10 橙黄块, 透明度 0.6
        oc.globalAlpha = 0.6;
        oc.fillStyle = PAL[9]; oc.fillRect(X - 5, Y - 5, 10, 10);
        oc.globalAlpha = 1;
      }
      // 24x24 橙色光晕: lighter + 3 层同心 fillRect 模拟衰减 (不用渐变)
      oc.globalCompositeOperation = 'lighter';
      oc.fillStyle = 'rgba(255,140,30,0.10)'; oc.fillRect(X - 12, Y - 12, 24, 24);
      oc.fillStyle = 'rgba(255,170,50,0.16)'; oc.fillRect(X - 8, Y - 8, 16, 16);
      oc.fillStyle = 'rgba(255,210,110,0.22)'; oc.fillRect(X - 4, Y - 4, 8, 8);
      oc.globalCompositeOperation = 'source-over';
      continue;
    }
    if (f.small){
      oc.drawImage(SPR.spark, X - 8, Y - 8, 16, 16);
    } else {
      // 爆炸 6 帧 (50ms/帧, 300ms 总时长, 超出后停在最后一帧直到移除)
      const rf = Math.min(5, Math.floor(f.age / 0.05));
      oc.drawImage(SPR.boom[rf], X - 16, Y - 16, 32, 32);
      if (rf === 4) oc.globalAlpha = 0.9;                       // 碎片帧微淡
      if (rf === 5) oc.globalAlpha = Math.max(0, 1 - (f.age - 0.25) / 0.05);  // 余烟淡出
      // 爆炸照亮: lighter 橙色方块 (内 32x32 / 外 64x64), 持续到动画结束, 附近砖块被染橙
      oc.globalCompositeOperation = 'lighter';
      oc.fillStyle = 'rgba(255,180,60,0.35)'; oc.fillRect(X - 16, Y - 16, 32, 32);
      oc.fillStyle = 'rgba(255,120,20,0.15)'; oc.fillRect(X - 32, Y - 32, 64, 64);
      oc.globalCompositeOperation = 'source-over';
      oc.globalAlpha = 1;
    }
  }
  for (const p of pool){
    if (!p.on) continue;
    oc.globalAlpha = Math.max(0, 1 - p.age / p.life);
    oc.fillStyle = PAL[p.c];
    oc.fillRect(Math.round(p.x), Math.round(p.y), p.w * 2, p.h * 2);
  }
  oc.globalAlpha = 1;
}
// 剩余敌坦类型缓存(模块级复用)
const _remainTypes = new Array(20);
function drawPanel(){
  const x0 = 436;                                  // 面板本地 94 宽 (436..530)
  oc.drawImage(SPR.panelBg, x0, 0);
  // 统一左轴 x0+13, 内容 48..392 在 440 高内上下各留 48 (原 24..368 重心偏上 24px)
  const px = x0 + 13;
  if (G.mode === 'pvp' || G.mode === 'net'){
    // PvP 分支: P1/P2 双方命数, 不画 ENEMY 区
    drawText610(oc, 'P1', px, 48, 2, 4);
    oc.drawImage(SPR.mini.basic, px, 76, 14, 14);
    drawText610(oc, String(Math.max(G.lives, 0)), px, 108, 4, 13);
    drawText610(oc, 'P2', px, 176, 2, 8);
    oc.drawImage(SPR.mini.p2, px, 204, 14, 14);
    drawText610(oc, String(Math.max(G.lives2, 0)), px, 236, 4, 8);
    return;
  }
  // --- 命数区: P1 标签 + 迷你坦克 + 大数字 ---
  drawText610(oc, 'P1', px, 48, 2, 4);
  oc.drawImage(SPR.mini.basic, px, 76, 14, 14);
  drawText610(oc, String(Math.max(G.lives, 0)), px, 108, 4, 13);
  // --- 关卡区: STAGE 标签 + 大数字 ---
  drawText610(oc, 'STAGE', px, 176, 2, 4);
  drawText610(oc, String(G.stage).padStart(2, '0'), px, 204, 4, 10);
  // --- 敌人区: ENEMY 标签 + 数字 + 剩余图标 4列x5行 ---
  drawText610(oc, 'ENEMY', px, 264, 2, 4);
  const remain = G.queue.length + E.length;
  drawText610(oc, String(remain).padStart(2, '0'), px, 288, 2, 10);
  for (let i = 0; i < G.queue.length; i++) _remainTypes[i] = G.queue[i];
  for (let i = 0; i < E.length; i++) _remainTypes[G.queue.length + i] = E[i].type;
  for (let i = 0; i < Math.min(remain, 20); i++){
    const r2 = Math.floor(i / 4), c2 = i % 4;
    oc.drawImage(SPR.eyIcon[_remainTypes[i]], px + c2 * 16, 320 + r2 * 16, 8, 8);
  }
}
function drawTitle(){
  drawText(oc, 'TANK', 0, 88, 4, 10, 'center');
  drawText(oc, 'BATTLE', 0, 132, 4, 4, 'center');
  drawText(oc, 'FC STYLE 1990', 0, 180, 2, 2, 'center');
  oc.drawImage(SPR.tank.player[0][1], 116, 198, 32, 32);
  oc.drawImage(SPR.tank.basic[0][3], 384, 198, 32, 32);
  oc.fillStyle = PAL[10]; oc.fillRect(226, 206, 8, 8); oc.fillRect(234, 214, 8, 8);
  oc.fillStyle = PAL[2];  oc.fillRect(274, 206, 8, 8); oc.fillRect(266, 214, 8, 8);

  // 菜单: 上下方向键 / W S 切换, 回车确认
  const sel = G.menuIdx || 0;
  const yItems = [244, 282, 320];
  const labels = ['1P GAME', '2P BATTLE', 'ONLINE 1V1'];
  const blink = Math.floor(G.stateT * 3) % 2 === 0;
  for (let i = 0; i < labels.length; i++){
    const on = sel === i;
    if (on && blink) drawText(oc, '>', 172, yItems[i], 3, 10, 'left');
    drawText(oc, labels[i], 0, yItems[i], 3, on ? 10 : 2, 'center');
  }
  drawText(oc, 'UP/DOWN OR W/S TO SELECT', 0, 358, 2, 2, 'center');
  drawText(oc, 'ENTER TO START', 0, 382, 2, 4, 'center');
  drawText(oc, 'M - MUSIC ' + (musicOn ? 'ON' : 'OFF') + '   ESC - LIST', 0, 406, 2, 2, 'center');
}

function draw(){
  if (G.state === 'net'){ NET.draw(); return; }
  const now = performance.now();
  lastDtR = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0;
  lastNow = now;
  if (shakeT > 0) shakeT -= lastDtR;
  if (G.state === 'intro' && introStage !== G.stage){
    introStage = G.stage;
    tctx.clearRect(0, 0, trackCv.width, trackCv.height);
    treadMap.clear();
    resetParts();
  }
  detectNewFX();
  updateParts(lastDtR);

  oc.fillStyle = PAL[0];
  oc.fillRect(0, 0, OX, OY);

  if (G.state === 'title'){ drawTitle(); blit(); return; }

  // 战场边框
  oc.fillStyle = PAL[0]; oc.fillRect(0, 0, 432, 432);
  oc.fillStyle = PAL[1]; oc.fillRect(4, 4, 424, 424);

  if (grid){
    // 履带印层: 缓慢消退 + 本帧印新
    tctx.globalCompositeOperation = 'destination-out';
    tctx.fillStyle = 'rgba(0,0,0,0.05)';
    tctx.fillRect(0, 0, trackCv.width, trackCv.height);
    tctx.globalCompositeOperation = 'source-over';
    let sx = 0, sy = 0;
    if (shakeT > 0){
      const m = Math.ceil(4 * shakeT / 0.08);
      sx = Math.round((Math.random() * 2 - 1) * m);
      sy = Math.round((Math.random() * 2 - 1) * m);
    }
    oc.save();
    oc.translate(BX + sx, BY + sy);
    oc.drawImage(SPR.ground, 0, 0);              // 地表层 (颗粒 + 暗角 + 格线), 在履带印之下
    oc.drawImage(trackCv, 0, 0);
    drawGrid(now);
    for (const p of PO) drawPowerup(p);
    drawEntities(now);
    oc.restore();
  }
  if (G.state !== 'title') drawPanel();

  if (G.state === 'intro'){
    oc.fillStyle = PAL[0]; oc.fillRect(0, 0, OX, OY);
    drawText(oc, 'STAGE ' + G.stage, 0, 152, 4, 10, 'center');
    drawText(oc, 'REMAINING TANKS: ' + G.lives, 0, 212, 2, 4, 'center');
  }
  if (G.state === 'clear'){
    oc.globalAlpha = 0.85; oc.fillStyle = PAL[0]; oc.fillRect(0, 0, OX, OY); oc.globalAlpha = 1;
    drawText(oc, 'STAGE CLEAR', 0, 140, 4, 10, 'center');
    drawText(oc, 'BONUS +' + (G.bonus || 0), 0, 196, 2, 4, 'center');
    drawText(oc, 'SCORE ' + String(G.score).padStart(6, '0'), 0, 220, 2, 13, 'center');
  }
  if (G.state === 'over1'){
    oc.globalAlpha = Math.floor(G.stateT * 8) % 2 === 0 ? 0.85 : 0.3;
    oc.fillStyle = PAL[4];
    oc.fillRect(0, 0, OX, OY);
    oc.globalAlpha = 1;
  }
  if (G.state === 'over2'){
    oc.fillStyle = PAL[0]; oc.fillRect(0, 0, OX, OY);
    drawText(oc, 'GAME OVER', 0, 156, 4, 8, 'center');
    drawText(oc, 'SCORE ' + String(G.score).padStart(6, '0'), 0, 216, 2, 4, 'center');
    if (Math.floor(G.stateT * 2) % 2 === 0)
      drawText(oc, 'PRESS ENTER', 0, 248, 2, 2, 'center');
  }
  if (G.state === 'pvpwin'){
    // 胜利动画: 背景全屏闪烁 (复用 over1: 0.85 / 0.3 白交替)
    oc.globalAlpha = Math.floor(G.stateT * 8) % 2 === 0 ? 0.85 : 0.3;
    oc.fillStyle = PAL[4];
    oc.fillRect(0, 0, OX, OY);
    oc.globalAlpha = 1;
    // 胜利方坦克大号精灵 (64x64), 标题下方慢慢上下浮动
    const wSpr = G.winner === 2 ? SPR.tank.p2[0][0] : SPR.tank.player[0][0];
    const float = 160 + Math.sin(G.stateT * 1.5) * 10;
    oc.drawImage(wSpr, OX / 2 - 32, float, 64, 64);
    drawText(oc, G.winner === 2 ? 'P2 WIN' : 'P1 WIN', 0, 260, 4, 10, 'center');
    // 胜利菜单: 再来一局 / 回主菜单
    const opts = ['REMATCH', 'MAIN MENU'];
    const y0 = 322;
    for (let i = 0; i < opts.length; i++){
      const on = (G.winIdx || 0) === i;
      if (on && Math.floor(G.stateT * 3) % 2 === 0) drawText(oc, '>', 158, y0 + i * 26, 2, 10, 'left');
      drawText(oc, opts[i], 0, y0 + i * 26, 2, on ? 10 : 2, 'center');
    }
    drawText(oc, 'UP/DOWN + ENTER', 0, 396, 2, 2, 'center');
  }
  if (G.state === 'confirm'){
    oc.globalAlpha = 0.78; oc.fillStyle = PAL[0]; oc.fillRect(0, 0, OX, OY); oc.globalAlpha = 1;
    drawText(oc, 'QUIT TO MENU?', 0, 168, 4, 10, 'center');
    drawText(oc, 'ENTER = YES', 0, 232, 2, 4, 'center');
    drawText(oc, 'ESC = NO', 0, 258, 2, 2, 'center');
  }
  blit();
}

// ---------- 注册到街机 ----------
ARCADE.register({
  id: 'tank',
  name: 'TANK BATTLE',
  tag: 'ACTION',
  enter(){ G.state = 'title'; G.stateT = 0; G.menuIdx = 0; },
  leave(){ if (musicOn) audioToggle(); },        // 回街机主菜单: 停 BGM
  update, draw,
  key: tankKey, keyup: tankKeyUp,
});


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
  };

  const opt = ['CREATE ROOM', 'JOIN ROOM'];
  const HUD = /(?:^|[?&])hud=1/.test(location.search);
  let _lx = 0, _mj = 0;
  const MENU_Y = 268, MENU_GAP = 34;

  function wsURL() {
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/';
  }

  function send(o) {
    if (U.ws && U.ws.readyState === 1) U.ws.send(JSON.stringify(o));
  }

  function closeWs() {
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
    U.delay = 110;
    U.lat.length = 0;
    U.gap.length = 0;
    U.lastAt = 0;
    U.keys = {};
    U.order = {};
    U.lastD = -9;
    U.lastF = null;
    U.sig = '';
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
        if (U.st !== 'play') { U.st = 'play'; U.keys = {}; }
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
            const want = Math.max(60, Math.min(260, 45 + dev * 1.4));
            // 缓冲涨得快、落得慢: 一旦链路抖起来先把余量加上, 稳定了再慢慢收回来
            U.delay += (want - U.delay) * (want > U.delay ? 0.25 : 0.02);
          }
        }
        U.lastAt = at;
        if (!U.simT) U.simT = st - U.delay;
        U.buf.push({ t: st, s: m });
        if (U.buf.length > 90) U.buf.shift();
        predSync(m);
        if (m.over) { U.over = true; U.winner = m.w; }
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
      if (e.k === 'boom') addExplosion(e.x, e.y, 34, 0.36);
      else if (e.k === 'spark') smallSparks(e.x, e.y);
      else if (e.k === 'base') addExplosion(e.x, e.y, 64, 0.6);
    }
  }

  function initEntities() {
    G.mode = 'net';
    E.length = 0;
    PO.length = 0;
    FX.length = 0;
    B.length = 0;
    P = { x: 193, y: 353, dir: 0, alive: true, spawnT: 0, power: false, shield: 0, invuln: 0, playerIndex: 1, color: '#57c020', isPlayer: true };
    P2 = { x: 193, y: 33, dir: 2, alive: true, spawnT: 0, power: false, shield: 0, invuln: 0, playerIndex: 2, color: '#c03828', isPlayer: true };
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
  const P_SPEED = 62, P_TANK = 30, P_CELL = 32, P_W = 416, P_H = 416;
  const PDIRX = [0, 1, 0, -1], PDIRY = [-1, 0, 1, 0];

  function pSolid(r, c) {
    if (r < 0 || c < 0 || r >= ROWS || c >= COLS) return true;
    if (!grid) return false;
    const g = grid[r][c];
    if (!g) return false;
    const t = g.t;
    return t === T_BRICK || t === T_STEEL || t === T_WATER || t === T_BASE;
  }

  function pBlocked(x, y) {
    if (x < 0 || y < 0 || x + P_TANK > P_W || y + P_TANK > P_H) return true;
    const c0 = Math.floor(x / P_CELL), c1 = Math.floor((x + P_TANK - 1) / P_CELL);
    const r0 = Math.floor(y / P_CELL), r1 = Math.floor((y + P_TANK - 1) / P_CELL);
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
    if (dir === 1) o.x = cl(Math.floor((o.x + P_TANK) / P_CELL) * P_CELL - P_TANK, 0, P_W - P_TANK);
    else if (dir === 3) o.x = cl(Math.floor(o.x / P_CELL) * P_CELL, 0, P_W - P_TANK);
    else if (dir === 2) o.y = cl(Math.floor((o.y + P_TANK) / P_CELL) * P_CELL - P_TANK, 0, P_H - P_TANK);
    else o.y = cl(Math.floor(o.y / P_CELL) * P_CELL, 0, P_H - P_TANK);
  }

  function predSync(m) {
    const o = U.pred;
    const me = m.p && m.p[U.side];
    if (!me) return;
    if (!me[4]) { o.on = false; return; }
    o.frozen = me[7] > 0;
    o.boost = me[6] > 0;
    o.sx = me[0]; o.sy = me[1];   // 服务器权威坐标, 诊断用
    if (!o.on) { o.on = true; o.x = me[0]; o.y = me[1]; o.dir = me[2]; o.ex = 0; o.ey = 0; o.fx = 0; o.fy = 0; return; }
    const ex = me[0] - o.x, ey = me[1] - o.y;
    const ad = Math.abs(ex) + Math.abs(ey);
    if (ad > 60) {
      // 真跑偏了(重生/被冻/被墙顶住) → 硬对齐
      o.x = me[0]; o.y = me[1]; o.ex = 0; o.ey = 0;
      return;
    }
    // 关键: 移动时本地预测必然领先服务器"一个单程延迟"的距离(62px/s × 0.2s ≈ 12px), 这是对的。
    // 以前按误差往回拉, 每个快照都把车拽回几像素, 下一个快照又被推出去 → 移动中原地抽搐, 静止时不抖。
    // 所以给小误差设死区, 只有明显跑偏才轻推回来。
    if (ad > 26) { o.x += ex * 0.15; o.y += ey * 0.15; }
    o.ex = 0; o.ey = 0;
  }

  function predStep(dt) {
    const o = U.pred;
    if (!o.on || U.st !== 'play') return;
    const k = Math.pow(0.05, dt);       // 误差平滑收敛, 不做瞬移
    o.ex *= k; o.ey *= k;
    // 转向吸附的视觉补偿: 吸附是瞬时跳一格的, 直接画出来就是"闪现"; 用几十毫秒滑过去
    const kf = Math.pow(0.004, dt);
    o.fx *= kf; o.fy *= kf;
    if (Math.abs(o.fx) < 0.15) o.fx = 0;
    if (Math.abs(o.fy) < 0.15) o.fy = 0;
    if (o.frozen) return;
    const d = readDir();
    if (d < 0) return;
    if (d !== o.dir) {
      o.dir = d;
      const px = o.x, py = o.y;
      pAlign(o, d);
      o.fx += px - o.x; o.fy += py - o.y;   // 记下跳变量, 画面慢慢补
    }
    let rem = P_SPEED * (o.boost ? 1.55 : 1) * dt;
    const dx = PDIRX[d], dy = PDIRY[d];
    let guard = 0;
    while (rem > 0.0001 && guard++ < 32) {
      const s = Math.min(1, rem);
      rem -= s;
      const nx = o.x + dx * s, ny = o.y + dy * s;
      if (!pBlocked(nx, ny)) { o.x = nx; o.y = ny; }
      else { pSnap(o, d); break; }
    }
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
    B.length = 0;
    for (const bl of s.b) {
      const who = bl[3] === 1 ? P : P2;
      const dv = [[0, -1], [1, 0], [0, 1], [-1, 0]][bl[2]] || [0, 0];
      B.push({ x: bl[0], y: bl[1], vx: dv[0] * 8, vy: dv[1] * 8, who, dir: bl[2] });
    }
    // 道具
    PO.length = 0;
    if (s.i) for (const it of s.i) PO.push({ x: it[0], y: it[1], kind: ['speed', 'shield', 'freeze'][it[2]] || 'speed', age: 0 });
  }

  function readDir() {
    const k = U.keys;
    const cands = [[0, ['ArrowUp', 'w', 'W']], [1, ['ArrowRight', 'd', 'D']], [2, ['ArrowDown', 's', 'S']], [3, ['ArrowLeft', 'a', 'A']]];
    let best = -1, bestOrd = -1;
    for (const c of cands) {
      for (const key of c[1]) {
        if (k[key]) {
          const o = U.order[key] || 0;
          if (o > bestOrd) { bestOrd = o; best = c[0]; }
        }
      }
    }
    return best;   // 多个方向同时按住时, 最后一次按下的生效
  }

  function readFire() {
    const k = U.keys;
    return !!(k[' '] || k['j'] || k['J']);
  }

  function sendInput() {
    if (U.st !== 'play' || !U.ws || U.ws.readyState !== 1) return;
    const ds = readDir();
    const d = ds < 0 ? -1 : ds;
    const f = readFire();
    if (d === U.lastD && f === U.lastF) return;
    U.lastD = d; U.lastF = f;
    send({ k: 'i', d, f });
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

  function drawPlay(now) {
    const s = pickSnap();
    if (s) applySnap(s);
    // 只有"我这台坦克"才吃本地预测：房主是 P(绿), 加入者是 P2(红)
    if (s && U.pred.on) {
      const me = (U.side === 2) ? P2 : P;
      if (me && me.alive) {
        me.x = U.pred.x + U.pred.fx;
        me.y = U.pred.y + U.pred.fy;
        me.dir = U.pred.dir;
      }
    }
    if (s) {
      const dx = Math.abs(P.x - _lx);
      if (_lx && dx < 80) _mj = Math.max(_mj, dx);
      _lx = P.x; _mj *= 0.997;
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
      for (const p of PO) drawPowerup(p);
      drawEntities(now);
      oc.restore();
    }

    drawPanel();

    // 我方标识
    drawText610(oc, U.side === 1 ? 'P1' : 'P2', 448, 400, 2, U.side === 1 ? 2 : 8);
    if (HUD) {
      const myT = (U.side === 2 && P2) ? P2 : P;
      drawText(oc, 'X' + Math.round(myT.x) + ' Y' + Math.round(myT.y) + ' S' + U.side, 8, 394, 1, 10, 'left');
      drawText(oc, 'D' + Math.round(U.delay) + ' E' + Math.round((U.newestT - U.delay) - U.simT) + ' N' + U.buf.length, 8, 404, 1, 11, 'left');
      drawText(oc, 'J' + _mj.toFixed(2) + ' F' + Math.round(U.fps) + ' T' + Math.round(U.simT % 10000), 8, 414, 1, 8, 'left');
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
      U.delay = Math.min(260, U.delay + 400 * dt);
    }
    predStep(dt);
    // 联机模式下特效没人推进, 必须在这里老化, 否则爆炸/火花会永远留在原地
    for (let i = FX.length - 1; i >= 0; i--) {
      FX[i].age += dt;
      if (FX[i].age >= FX[i].dur) FX.splice(i, 1);
    }
    // 键盘持续状态 -> 输入发送
    sendInput();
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

  return { open, close, update, draw, key, keyup };
})();
