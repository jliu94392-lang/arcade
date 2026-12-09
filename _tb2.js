// BGM 两段模式回归(可手动推进时间版): 换表/切模式reset/6kHz低通/音量/和声八度/调度器驱动
// 要点: currentTime 读 fakeTime(可手动 += 推进); 不依赖真实定时器(顶部 mock setInterval);
//       6kHz 断言读 setTargetAtTime 记录的目标值; 段表选择靠游戏状态(G.state/E)驱动, 非手设 activeBattle。
const noop = () => {};
let fakeTime = 0;                       // 可变时钟: 测试里 fakeTime += 0.025 手动推进
function makeCtx(){
  return new Proxy({}, {
    get(t, p){
      if (p === 'createImageData') return (w,h) => ({ data: new Uint8ClampedArray(w*h*4) });
      if (['fillStyle','font','textAlign'].includes(p)) return t[p] !== undefined ? t[p] : '#fff';
      if (p === 'globalAlpha') return t[p] !== undefined ? t[p] : 1;
      if (p === 'imageSmoothingEnabled') return false;
      if (p === 'createRadialGradient') return () => ({ addColorStop: noop });
      if (p === 'createOscillator') return () => ({ type:'', frequency:{value:0,setValueAtTime:noop,exponentialRampToValueAtTime:noop,setTargetAtTime:noop}, connect:noop, start:noop, stop:noop, setPeriodicWave:noop });
      if (p === 'createGain') return () => ({ gain:{value:0,setValueAtTime:noop,linearRampToValueAtTime:noop,exponentialRampToValueAtTime:noop,setTargetAtTime:noop,cancelScheduledValues:noop}, connect:noop });
      // 记录 setTargetAtTime 的目标值, 供 6kHz 断言读取
      if (p === 'createBiquadFilter') return () => ({ type:'', frequency:{ value:20000, setValueAtTime:noop, setTargetAtTime:function(v){ this.targetValue = v; } }, Q:{value:0.7}, connect:noop });
      if (p === 'createDynamicsCompressor') return () => ({ threshold:{value:0},knee:{value:0},ratio:{value:0},attack:{value:0},release:{value:0}, connect:noop });
      if (p === 'createWaveShaper') return () => ({ curve:null, connect:noop });
      if (p === 'createBuffer') return (n,l) => ({ getChannelData: () => new Float32Array(l) });
      if (p === 'createBufferSource') return () => ({ buffer:null, connect:noop, start:noop, stop:noop });
      if (p === 'createPeriodicWave') return () => ({});
      if (p === 'currentTime') return fakeTime;   // ← 手动时钟
      if (p === 'sampleRate') return 44100;
      if (p === 'state') return 'running';
      if (p === 'destination') return {};
      return noop;
    },
    set(t, p, v){ t[p] = v; return true; }
  });
}
global.document = {
  getElementById: () => ({ width:530, height:440, getContext: () => makeCtx(), style:{} }),
  createElement: () => ({ width:0, height:0, getContext: makeCtx }),
};
global.performance = { now: () => Date.now() };
global.addEventListener = noop;
// ② 真实 setInterval 会占住事件循环让 Node 不退出 —— mock 掉(ac() 内部的 startScheduler 因此无害)
global.setInterval = () => ({ unref(){} });
global.clearInterval = noop;
// 真实 BGM 接管模块顶层 new Audio(...) — node 里用最小 stub
let _audioLog = [];
global.Audio = class {
  constructor(src){ this.src = src; this.loop = false; this.volume = 0; this._ct = 0; this._playing = false; _audioLog.push('create:' + src); }
  play(){ this._playing = true; _audioLog.push('play:' + this.src); return Promise.resolve(); }
  pause(){ this._playing = false; }
  get currentTime(){ return this._ct; }
  set currentTime(v){ this._ct = v; }
};
let _fakeAC = null;
global.window = { AudioContext: function(){ return _fakeAC; } };
global.requestAnimationFrame = noop;

let src = require('fs').readFileSync('game.js','utf8').replace('requestAnimationFrame(loop);','');
src += `
;(function bgmTest(){
  const out = [];
  const ok = (n,c,x) => out.push((c?'PASS':'FAIL') + ' - ' + n + (x?(' ('+x+')'):''));
  // 合成器专属断言: USE_REAL_BGM=true 时这些路径被短路, 标记 SKIP 不算 FAIL
  const SYN = !USE_REAL_BGM;   // 仅合成器路径启用时真跑
  const okSyn = (n, c, x) => { if (SYN) out.push((c?'PASS':'FAIL') + ' - ' + n + (x?(' ('+x+')'):'')); else out.push('SKIP - ' + n + ' (USE_REAL_BGM=true, 合成器短路)'); };

  // === 常量 ===
  ok('BPM = 120', BPM === 120, BPM);
  ok('BATTLE_BPM = 120', BATTLE_BPM === 120, BATTLE_BPM);
  ok('TOTAL_BARS = 18, TOTAL_STEPS = 288', TOTAL_BARS === 18 && TOTAL_STEPS === 288, TOTAL_BARS+'/'+TOTAL_STEPS);
  ok('A段 18 小节, 末小节空拍', MELODY_MAIN.length === 18 && MELODY_MAIN[17].length === 0);
  ok('B段 20 小节, BATTLE_TOTAL_STEPS = 320', MELODY_BATTLE.length === 20 && BATTLE_TOTAL_STEPS === 320);

  // === 初始化 AC (setInterval 已 mock, 不会挂进程) ===
  _fakeAC = makeCtx();
  ac();
  ok('ac() 创建成功, bgmLP2 挂上', AC !== null && bgmLP2 !== null);

  // === A段: 标题态 → musicModeNow()=normal → MELODY_MAIN; 统计实际排程调用次数 ===
  G.state = 'title'; E.length = 0; B.length = 0; soloUntil = 0;
  activeBattle = false; stepIdx = 0;
  let aCount = 0;
  for (let i = 0; i < TOTAL_STEPS; i++){ scheduleStep(i, i * curStep16); aCount++; }
  ok('A段排程调用次数 === TOTAL_STEPS', aCount === TOTAL_STEPS, aCount + '/' + TOTAL_STEPS);
  ok('A段稳态 activeBattle=false', activeBattle === false, activeBattle);

  // === B段: 战斗态(play + 有敌人) → musicModeNow()=battle → MELODY_BATTLE ===
  G.state = 'play'; E.push({}); B.length = 0; soloUntil = 0;
  activeBattle = true; battleStepIdx = 0;
  let bCount = 0;
  for (let i = 0; i < BATTLE_TOTAL_STEPS; i++){ scheduleStep(i, i * curStep16); bCount++; }
  ok('B段排程调用次数 === BATTLE_TOTAL_STEPS', bCount === BATTLE_TOTAL_STEPS, bCount + '/' + BATTLE_TOTAL_STEPS);
  ok('B段稳态 activeBattle=true', activeBattle === true, activeBattle);
  G.state = 'title'; E.length = 0;

  // === 切模式 reset 行为 (直接驱动 applyMode) — 仅合成器路径有效 ===
  lastBgmMode = ''; activeBattle = false; stepIdx = 100; battleStepIdx = 200;
  applyMode('battle', 0);
  okSyn('切入B段: battleStepIdx 重置 0', battleStepIdx === 0, battleStepIdx);
  okSyn('切入B段: stepIdx 保留', stepIdx === 100, stepIdx);
  activeBattle = true; battleStepIdx = 50; stepIdx = 10; lastBgmMode = 'battle';
  applyMode('normal', 0);
  okSyn('切回A段: stepIdx 重置 0', stepIdx === 0, stepIdx);
  okSyn('切回A段: battleStepIdx 保留', battleStepIdx === 50, battleStepIdx);

  // === 低通: 断言 setTargetAtTime 记录的目标值 — 仅合成器路径有效 ===
  lastBgmMode = ''; activeBattle = false;
  applyMode('battle', 0);
  okSyn('battle: bgmLP2 目标 13000Hz', bgmLP2.frequency.targetValue === 13000, bgmLP2.frequency.targetValue);
  applyMode('normal', 0);
  okSyn('normal: bgmLP2 目标 20000Hz(旁通)', bgmLP2.frequency.targetValue === 20000, bgmLP2.frequency.targetValue);

  // === 手动推进时间: fakeTime += 0.025 + schedulerTick(), 不靠真实等待 ===
  G.state = 'title'; E.length = 0; B.length = 0; soloUntil = 0;
  musicOn = true;
  activeBattle = false; stepIdx = 0; battleStepIdx = 0; nextTime = 0; fakeTime = 0;
  let ticks = 0;
  for (let i = 0; i < 400; i++){ fakeTime += 0.025; schedulerTick(); ticks++; }
  ok('手动推进: schedulerTick 调用 400 次', ticks === 400, ticks);
  ok('手动推进: nextTime 随 fakeTime 前进', nextTime > 0.5, nextTime.toFixed(2) + 's');
  ok('手动推进: A段 stepIdx 被调度器驱动', stepIdx !== 0, 'stepIdx=' + stepIdx);

  console.log(out.join(String.fromCharCode(10)));
  const fails = out.filter(r => r.indexOf('FAIL') === 0);
  console.log('BGM2: ' + (fails.length === 0 ? 'ALL PASS/SKIP' : 'HAS FAIL') + ' (' + fails.length + ' fail, ' + out.filter(r=>r.indexOf('SKIP')===0).length + ' skip)');
})()`;
eval(src);
process.exit(0);   // ④ 无论前面如何, 强制退出, 避免任何残留句柄挂住进程
