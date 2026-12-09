// 阶段一尺寸骨架冒烟: 全状态跑帧 + 离屏绘制越界检查 (离屏 530x440)
const noop = () => {};
let REC = null;                        // 离屏系 ctx(oc/trackCv/panelBg/crt) 的 fillRect+drawImage 记录
function makeCtx(record){
  return new Proxy({}, {
    get(t, p){
      if (p === 'createImageData') return (w,h) => ({ data: new Uint8ClampedArray(w*h*4) });
      if (p === 'createRadialGradient') return () => ({ addColorStop: noop });
      if (p === 'createOscillator') return () => ({ type:'', frequency:{value:0,setValueAtTime:noop,exponentialRampToValueAtTime:noop,setTargetAtTime:noop}, connect:noop, start:noop, stop:noop, setPeriodicWave:noop });
      if (p === 'createGain') return () => ({ gain:{value:0,setValueAtTime:noop,linearRampToValueAtTime:noop,exponentialRampToValueAtTime:noop,setTargetAtTime:noop}, connect:noop });
      if (p === 'createBiquadFilter') return () => ({ type:'', frequency:{value:20000,setValueAtTime:noop,setTargetAtTime:noop}, Q:{value:0.7}, connect:noop });
      if (p === 'createDynamicsCompressor') return () => ({ threshold:{value:0},knee:{value:0},ratio:{value:0},attack:{value:0},release:{value:0}, connect:noop });
      if (p === 'createWaveShaper') return () => ({ curve:null, connect:noop });
      if (p === 'createBuffer') return (n,l) => ({ getChannelData: () => new Float32Array(l) });
      if (p === 'createBufferSource') return () => ({ buffer:null, connect:noop, start:noop, stop:noop });
      if (p === 'createPeriodicWave') return () => ({});
      if (p === 'currentTime') return 1;
      if (p === 'sampleRate') return 44100;
      if (p === 'state') return 'running';
      if (p === 'destination') return {};
      if (['fillStyle','font','textAlign'].includes(p)) return t[p] !== undefined ? t[p] : '#fff';
      if (p === 'globalAlpha') return t[p] !== undefined ? t[p] : 1;
      if (p === 'imageSmoothingEnabled') return false;
      if (record && p === 'fillRect') return (x,y,w,h) => { if (REC) REC.push([x,y,w,h]); };
      if (record && p === 'drawImage') return (src, ...a) => {
        if (REC){
          const w = a.length >= 4 ? a[2] : (src && src.width);
          const h = a.length >= 4 ? a[3] : (src && src.height);
          REC.push([a[0], a[1], w, h]);
        }
      };
      return noop;
    },
    set(t, p, v){ t[p] = v; return true; }
  });
}
global.document = {
  getElementById: () => ({ width:1060, height:880, getContext: () => makeCtx(false), style:{} }),
  createElement: () => ({ width:0, height:0, getContext: () => makeCtx(true) }),
};
global.performance = { now: () => Date.now() };
global.addEventListener = noop;
global.window = {};
global.requestAnimationFrame = noop;
global.setInterval = () => ({ unref(){} });
global.clearInterval = noop;
// 真实 BGM 接管模块顶层 new Audio(...) — node 里用最小 stub
global.Audio = class {
  constructor(src){ this.src = src; this.loop = false; this.volume = 0; this._ct = 0; this._playing = false; }
  play(){ this._playing = true; return Promise.resolve(); }
  pause(){ this._playing = false; }
  get currentTime(){ return this._ct; }
  set currentTime(v){ this._ct = v; }
};

let src = require('fs').readFileSync('game.js','utf8').replace('requestAnimationFrame(loop);','');
src += `
;(function smoke(){
  const out = [];
  const ok = (n,c,x) => out.push((c?'PASS':'FAIL') + ' - ' + n + (x?(' ('+x+')'):''));

  // 尺寸骨架
  ok('cv 1060x880', cv.width === 1060 && cv.height === 880, cv.width+'x'+cv.height);
  ok('离屏 OX,OY = 530,440', OX === 530 && OY === 440, OX+'x'+OY);
  ok('BX,BY = 16,16', BX === 16 && BY === 16, BX+'/'+BY);
  ok('panelBg 94 宽', SPR.panelBg.width === 94, SPR.panelBg.width);
  ok('ring 32/48/64', SPR.ring[0].width === 32 && SPR.ring[1].width === 48 && SPR.ring[2].width === 64);
  ok('trackCv 416x416', trackCv.width === 416 && trackCv.height === 416);
  ok('crt 1060x880', SPR.crt.width === 1060 && SPR.crt.height === 880);

  // 全状态跑帧
  startStage(1); G.state = 'play'; P.alive = true;
  for (let i = 0; i < 120; i++) update(1/60);
  G.state = 'intro'; G.stateT = 0.1; for (let i = 0; i < 10; i++) draw();
  G.state = 'clear'; G.bonus = 300; for (let i = 0; i < 10; i++) draw();
  G.state = 'over1'; for (let i = 0; i < 10; i++) draw();
  G.state = 'over2'; for (let i = 0; i < 10; i++) draw();
  G.state = 'title'; for (let i = 0; i < 10; i++) draw();
  ok('六状态 x10 帧跑通无异常', true);

  // 爆炸 3 帧 (开 REC 只抓这一轮)
  G.state = 'play';
  addExplosion(200, 200, 0.5, 1);
  const fx = FX[FX.length - 1];
  REC = [];
  fx.age = 0.01; draw(); fx.age = 0.2; draw(); fx.age = 0.49; draw();
  fx.age = 0; // 清掉
  ok('大爆炸 3 帧 + 冲击环绘制无异常', true);

  // 越界检查 (全画布清除/叠层 w>=530 或 h>=440 的忽略; 其余要求 右<=530 下<=440 左>=-40 上>=-40)
  let maxR = 0, maxB = 0, minL = 1e9, minT = 1e9, oob = 0, sample = '';
  for (const [x, y, w, h] of REC){
    if (!isFinite(x) || !isFinite(y) || w === undefined || h === undefined) continue;
    if (w >= 530 || h >= 440) continue;      // 全离屏清除 / 全 canvas 叠层
    maxR = Math.max(maxR, x + w); maxB = Math.max(maxB, y + h);
    minL = Math.min(minL, x); minT = Math.min(minT, y);
    if (x + w > 530.5 || y + h > 440.5 || x < -40.5 || y < -40.5){ oob++; if (!sample) sample = x+','+y+','+w+','+h; }
  }
  ok('离屏无越界绘制 (右<=530 下<=440 左/上>=-40)', oob === 0,
     '越界' + oob + ' | 最右' + maxR + ' 最下' + maxB + ' 最左' + minL + ' 最上' + minT + (oob ? ' 例[' + sample + ']' : ''));

  console.log(out.join(String.fromCharCode(10)));
  console.log('SMOKE1: ' + (out.every(r => r.indexOf('PASS') === 0) ? 'ALL PASS' : 'HAS FAIL'));
})()`;
eval(src);
process.exit(0);
