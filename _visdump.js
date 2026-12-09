// 画面大改验收 dump: 像素仿真 canvas (fillRect/drawImage/putImageData/getImageData/lighter 全真实像素) → BMP
// 输出: _d1.bmp 战场(砖4变体/钢/水/草/基地/坦克投影) _d2.bmp 枪口闪光+弹尾 _d3.bmp 爆炸照亮砖块 _d4.bmp 地表放大裁剪
const noop = () => {};
function parseColor(fs){
  if (typeof fs !== 'string') return [255, 0, 255, 255];
  if (fs[0] === '#'){
    let h = fs.slice(1);
    if (h.length === 3) h = h[0]+h[0] + h[1]+h[1] + h[2]+h[2];   // 3 位 hex 展开
    return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16), 255];
  }
  const m = fs.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 255 : Math.round(+m[4]*255)];
  return [0, 0, 0, 255];
}
function makeCanvas(){
  const c = { _d: null, _w: 0, _h: 0 };
  function alloc(w, h){ c._d = new Uint8ClampedArray(Math.max(1, w * h * 4)); c._w = w; c._h = h; }
  const st = { alpha: 1, tx: 0, ty: 0, stack: [], composite: 'source-over' };
  const ctx = new Proxy({}, {
    get(t, p){
      switch (p){
        case 'imageSmoothingEnabled': return false;
        case 'globalAlpha': return st.alpha;
        case 'globalCompositeOperation': return st.composite;
        case 'fillStyle': return t._fs || '#fff';
        case 'save': return () => st.stack.push({ ...st });
        case 'restore': return () => { const s = st.stack.pop(); if (s) Object.assign(st, s); };
        case 'translate': return (x, y) => { st.tx += x; st.ty += y; };
        case 'createImageData': return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), w, h });
        case 'putImageData': return (img, dx, dy) => {
          if (!c._d) return;
          const rows = img.data.length / 4 / (img.w || 1);
          for (let y = 0; y < rows; y++)
            for (let x = 0; x < (img.w || 1); x++){
              const sx = dx + x, sy = dy + y;
              if (sx < 0 || sy < 0 || sx >= c._w || sy >= c._h) continue;
              const si = (y * (img.w || 1) + x) * 4, di = (sy * c._w + sx) * 4;
              c._d[di] = img.data[si]; c._d[di+1] = img.data[si+1]; c._d[di+2] = img.data[si+2]; c._d[di+3] = img.data[si+3];
            }
        };
        case 'getImageData': return (sx, sy, sw, sh) => {
          const out = new Uint8ClampedArray(sw * sh * 4);
          if (!c._d) return { data: out, w: sw, h: sh };
          for (let y = 0; y < sh; y++)
            for (let x = 0; x < sw; x++){
              const xx = sx + x, yy = sy + y;
              const o = (y * sw + x) * 4;
              if (xx >= 0 && yy >= 0 && xx < c._w && yy < c._h){
                const i = (yy * c._w + xx) * 4;
                out[o] = c._d[i]; out[o+1] = c._d[i+1]; out[o+2] = c._d[i+2]; out[o+3] = c._d[i+3];
              }
            }
          return { data: out, w: sw, h: sh };
        };
        case 'fillRect': return (x, y, w, h) => {
          if (!c._d) return;
          const [r, g, b, sa] = parseColor(t._fs);
          const a = Math.round(sa * st.alpha);
          if (a === 0) return;
          x = Math.round(x + st.tx); y = Math.round(y + st.ty);
          for (let yy = 0; yy < h; yy++)
            for (let xx = 0; xx < w; xx++){
              const X = x + xx, Y = y + yy;
              if (X < 0 || Y < 0 || X >= c._w || Y >= c._h) continue;
              const i = (Y * c._w + X) * 4;
              if (st.composite === 'lighter'){
                const A = a / 255;
                c._d[i]   = Math.min(255, c._d[i]   + r * A);
                c._d[i+1] = Math.min(255, c._d[i+1] + g * A);
                c._d[i+2] = Math.min(255, c._d[i+2] + b * A);
                c._d[i+3] = Math.min(255, c._d[i+3] + a);
              } else if (st.composite === 'destination-out'){
                c._d[i+3] = Math.round(c._d[i+3] * (255 - a) / 255);
              } else {
                const ia = c._d[i+3] / 255, oa = a / 255 + ia * (1 - a / 255);
                if (oa > 0){
                  c._d[i]   = Math.round((r * a/255 + c._d[i]   * ia * (1 - a/255)) / oa);
                  c._d[i+1] = Math.round((g * a/255 + c._d[i+1] * ia * (1 - a/255)) / oa);
                  c._d[i+2] = Math.round((b * a/255 + c._d[i+2] * ia * (1 - a/255)) / oa);
                  c._d[i+3] = Math.round(Math.min(1, oa) * 255);
                }
              }
            }
        };
        case 'drawImage': return (src, ...a) => {
          if (!src || !src._d || !c._d) return;
          let sx = 0, sy = 0, sw, sh, dx, dy, dw, dh;
          if (a.length === 2){ dx = a[0]; dy = a[1]; sw = src._w; sh = src._h; dw = sw; dh = sh; }
          else if (a.length === 4){ dx = a[0]; dy = a[1]; dw = a[2]; dh = a[3]; sw = src._w; sh = src._h; }
          else { sx = a[0]; sy = a[1]; sw = a[2]; sh = a[3]; dx = a[4]; dy = a[5]; dw = a[6]; dh = a[7]; }
          dx = Math.round(dx + st.tx); dy = Math.round(dy + st.ty);
          for (let yy = 0; yy < dh; yy++){
            const syy = sy + Math.floor(yy * sh / dh);
            if (syy >= sh) continue;
            for (let xx = 0; xx < dw; xx++){
              const sxx = sx + Math.floor(xx * sw / dw);
              if (sxx >= sw) continue;
              const si = (syy * src._w + sxx) * 4;
              const sa = src._d[si+3] * st.alpha;   // 0..255 单位 (与 fillRect 的 a 一致)
              if (sa === 0) continue;
              const X = dx + xx, Y = dy + yy;
              if (X < 0 || Y < 0 || X >= c._w || Y >= c._h) continue;
              const i = (Y * c._w + X) * 4;
              if (st.composite === 'lighter'){
                c._d[i]   = Math.min(255, c._d[i]   + src._d[si]   * sa / 255);
                c._d[i+1] = Math.min(255, c._d[i+1] + src._d[si+1] * sa / 255);
                c._d[i+2] = Math.min(255, c._d[i+2] + src._d[si+2] * sa / 255);
                c._d[i+3] = Math.min(255, c._d[i+3] + sa);
              } else {
                const A = sa, ia = c._d[i+3] / 255;
                const oa = A / 255 + ia * (1 - A / 255);
                if (oa > 0){
                  c._d[i]   = Math.round((src._d[si]   * A / 255 + c._d[i]   * ia * (1 - A/255)) / oa);
                  c._d[i+1] = Math.round((src._d[si+1] * A / 255 + c._d[i+1] * ia * (1 - A/255)) / oa);
                  c._d[i+2] = Math.round((src._d[si+2] * A / 255 + c._d[i+2] * ia * (1 - A/255)) / oa);
                  c._d[i+3] = Math.round(Math.min(1, oa) * 255);
                }
              }
            }
          }
        };
        case 'createRadialGradient': return () => ({ addColorStop: noop });
        default: return t[p];
      }
    },
    set(t, p, v){
      if (p === 'globalAlpha') st.alpha = v;
      else if (p === 'globalCompositeOperation') st.composite = v;
      else if (p === 'fillStyle') t._fs = v;
      else t[p] = v;
      return true;
    }
  });
  const proxy = new Proxy(c, {
    get(t, p){
      if (p === 'width') return t._w || 0;
      if (p === 'height') return t._h || 0;
      if (p === 'getContext') return () => ctx;
      if (p === '_d' || p === '_w' || p === '_h') return t[p];
      return t[p];
    },
    set(t, p, v){
      if (p === 'width'){ t._w = v; alloc(v, t._h || 0); return true; }
      if (p === 'height'){ t._h = v; alloc(t._w || 0, v); return true; }
      t[p] = v; return true;
    }
  });
  return proxy;
}
global.document = {
  getElementById: () => ({ width: 1060, height: 880, _c: null, getContext(){ if (!this._c) this._c = fastCtx(); return this._c; }, style: {} }),
  createElement: () => makeCanvas(),
};
function fastCtx(){
  // 主 canvas 不需要像素仿真
  const st = {};
  return new Proxy(st, {
    get(t, p){
      if (p === 'createRadialGradient') return () => ({ addColorStop: noop });
      if (p === 'createImageData') return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
      if (['fillStyle', 'font'].includes(p)) return t[p] !== undefined ? t[p] : '#fff';
      if (p === 'globalAlpha') return t[p] !== undefined ? t[p] : 1;
      return noop;
    },
    set(t, p, v){ t[p] = v; return true; }
  });
}
global.performance = { now: () => Date.now() };
global.addEventListener = noop;
global.window = {};
global.requestAnimationFrame = noop;
global.setInterval = () => ({ unref(){} });
global.clearInterval = noop;
global.Audio = class {
  constructor(src){ this.src = src; this.loop = false; this.volume = 0; this._ct = 0; }
  play(){ return Promise.resolve(); }
  pause(){}
  get currentTime(){ return this._ct; }
  set currentTime(v){ this._ct = v; }
};

function writeBMP(cv, file, sx, sy, sw, sh){
  const w = sw, h = sh;
  const rowPad = (4 - (w * 3) % 4) % 4;
  const size = 54 + (w * 3 + rowPad) * h;
  const buf = Buffer.alloc(size);
  buf.write('BM', 0); buf.writeUInt32LE(size, 2); buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14); buf.writeInt32LE(w, 18); buf.writeInt32LE(h, 22);
  buf.writeUInt16LE(1, 26); buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE((w * 3 + rowPad) * h, 34);
  const W = cv._w;
  for (let y = 0; y < h; y++){
    // y = 源区域顶行偏移; BMP 正向高: 顶行写在文件末尾 (off 最大)
    const off = 54 + (h - 1 - y) * (w * 3 + rowPad);
    for (let x = 0; x < w; x++){
      const i = ((sy + y) * W + (sx + x)) * 4, o = off + x * 3;
      buf[o] = cv._d[i+2]; buf[o+1] = cv._d[i+1]; buf[o+2] = cv._d[i];
    }
  }
  require('fs').writeFileSync(file, buf);
}

let src = require('fs').readFileSync('game.js','utf8').replace('requestAnimationFrame(loop);','');
src += `
;(function visdump(){
  // === 场景 1: 完整战场 (砖4变体/钢/水/草/基地/坦克+投影/信息栏) ===
  startStage(1); G.state = 'play';
  G.lives = 3; G.stage = 2; G.queue = ['fast', 'power', 'armor', 'basic'];
  P.alive = true; P.spawnT = 0; P.invuln = 0; P.power = false;
  P.x = 2 * CELL + 1; P.y = 8 * CELL + 1; P.dir = 1; P.speed = 88;
  E.length = 0;
  E.push({ type:'basic', x: 9 * CELL + 1, y: 4 * CELL + 1, dir: 1, spawnT: 0, invuln: 0, hp: 1, speed: 55, fireT: 0, vx: 0, vy: 0 });
  E.push({ type:'power', x: 4 * CELL + 1, y: 6 * CELL + 1, dir: 2, spawnT: 0, invuln: 0, hp: 3, speed: 55, fireT: 0, vx: 0, vy: 0 });
  grid[BASE_R][BASE_C].t = T_BASE;
  for (let i = 0; i < 10; i++) draw();
  writeBMP(ocv, '_d1.bmp', 0, 0, 530, 440);

  // === 场景 2: 枪口闪光 + 弹尾 (玩家刚开火) ===
  B.length = 0;
  fire(P, true);                        // 生成子弹 + 枪口闪光 FX
  FX[FX.length - 1].age = 0.02;         // 帧 0
  P.fireT = 0.3;
  draw();
  writeBMP(ocv, '_d2.bmp', 0, 0, 530, 440);
  // 炮口特写 (玩家坦克周边 128x128, 验收 4: 枪口光 + 附近地面照亮)
  writeBMP(ocv, '_d6.bmp', 16 + 65 - 64, 16 + 257 - 64, 128, 128);

  // === 场景 3: 爆炸第 4 帧 (红橙破裂+烟) 照亮砖块 ===
  FX.length = 0; B.length = 0;
  addExplosion(6 * CELL + 16, 7 * CELL + 16, 30, 0.3);
  FX[FX.length - 1].age = 0.18;         // rf=3
  draw();
  writeBMP(ocv, '_d3.bmp', 0, 0, 530, 440);

  // === 场景 4: 砖块变体特写 (战场左上角 3 格 x 3 格 裁剪, 观察 4 种破损) ===
  writeBMP(ocv, '_d4.bmp', 16, 16, 96, 96);

  // === 场景 5: 地表颗粒特写 (战场中部 64x64) ===
  writeBMP(ocv, '_d5.bmp', 16 + 160, 16 + 160, 64, 64);

  // === 验收 6: 任意 32x32 区域颜色种类统计 ===
  const countColors = (x0, y0) => {
    const seen = new Set();
    for (let y = y0; y < y0 + 32; y++)
      for (let x = x0; x < x0 + 32; x++){
        const i = (y * OX + x) * 4;
        if (ocv._d[i+3] > 0) seen.add(ocv._d[i] + ',' + ocv._d[i+1] + ',' + ocv._d[i+2]);
      }
    return seen.size;
  };
  const cBrick = countColors(16 + 64, 16 + 64);
  const cSteel = countColors(16 + 128, 16 + 128);
  const cGround = countColors(16 + 192, 16 + 64);
  console.log('验收6 颜色数: 砖格=' + cBrick + ' 钢格=' + cSteel + ' 地表格=' + cGround + ' (要求 >=5)');
  console.log('DUMPS OK');
})()`;
eval(src);
process.exit(0);
