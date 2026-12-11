/* ============================================================
 * ARCADE —— 街机外壳: 画布/调色板/字体/选单/输入总线/主循环
 * 各游戏模块通过 ARCADE.register({...}) 挂进来
 * ============================================================ */
"use strict";
/* ============================================================
 * TANK BATTLE —— FC风格(1990)坦克大战 · Web版
 * 箭头/WASD移动 · 空格/J开火 · M音乐
 * ============================================================ */

// ---------- 画布 ----------
const cv = document.getElementById('game');
const cx = cv.getContext('2d');
cx.imageSmoothingEnabled = false;
cv.width = 1060; cv.height = 880;

const PAL = [
  '#000000', // 0  黑
  '#4a4a4a', // 1  深灰
  '#9c9c9c', // 2  灰
  '#d8d8d8', // 3  浅灰
  '#f8f8f8', // 4  白
  '#3c2008', // 5  深棕
  '#8c5020', // 6  砖
  '#c89458', // 7  砖高光
  '#c03828', // 8  红
  '#f8a028', // 9  橙
  '#f8d848', // 10 黄
  '#f8f0a8', // 11 米黄
  '#187818', // 12 深绿
  '#44c844', // 13 绿
  '#2850e8', // 14 蓝
  '#68a8f8', // 15 亮蓝
];
const OX = cv.width / 2, OY = cv.height / 2;   // 离屏 530x440(世界全分辨率), 整数 2x 放大到主 canvas 1060x880
const ocv = document.createElement('canvas');
ocv.width = OX; ocv.height = OY;
const oc = ocv.getContext('2d');
oc.imageSmoothingEnabled = false;
// 毛玻璃取样用的暂存画布(选单高亮条模糊背景)
const mbcv = document.createElement('canvas');
mbcv.width = OX; mbcv.height = OY;
const mbc = mbcv.getContext('2d');
// ---- CRT 叠层: 每 2px 扫描线(15%黑) + 四角暗角 ----
function buildCRT(){
  const c = document.createElement('canvas');
  c.width = cv.width; c.height = cv.height;
  const g = c.getContext('2d');
  // 扫描线已改由 index.html 的 DOM 覆盖层(#scan)按设备像素渲染, 这里只保留四角暗角
  const vg = g.createRadialGradient(c.width / 2, c.height / 2, c.height * 0.42, c.width / 2, c.height / 2, c.width * 0.6);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.32)');
  g.fillStyle = vg;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}


const CRT = buildCRT();   // 暗角叠层, blit 时压在最上面

// ---- 5x7 点阵字体 (内置, 不依赖网络; 5bit/行, 高位=左列) ----
const FONT5X7 = {
  'A':[14,17,17,31,17,17,17],
  'B':[30,17,17,30,17,17,30],
  'C':[14,17,16,16,16,17,14],
  'D':[30,17,17,17,17,17,30],
  'E':[31,16,16,30,16,16,31],
  'F':[31,16,16,30,16,16,16],
  'G':[14,17,16,23,17,17,14],
  'H':[17,17,17,31,17,17,17],
  'I':[14,4,4,4,4,4,14],
  'J':[7,2,2,2,2,18,12],
  'K':[17,18,20,24,20,18,17],
  'L':[16,16,16,16,16,16,31],
  'M':[17,27,21,21,17,17,17],
  'N':[17,25,21,19,17,17,17],
  'O':[14,17,17,17,17,17,14],
  'P':[30,17,17,30,16,16,16],
  'Q':[14,17,17,17,17,10,5],
  'R':[30,17,17,30,20,18,17],
  'S':[15,16,16,14,1,1,30],
  'T':[31,4,4,4,4,4,4],
  'U':[17,17,17,17,17,17,14],
  'V':[17,17,17,17,17,10,4],
  'W':[17,17,17,21,21,27,17],
  'X':[17,17,10,4,10,17,17],
  'Y':[17,17,10,4,4,4,4],
  'Z':[31,1,2,4,8,16,31],
  '0':[14,17,19,21,19,17,14],
  '1':[4,12,4,4,4,4,14],
  '2':[14,17,1,2,4,8,31],
  '3':[14,17,1,6,1,17,14],
  '4':[2,6,10,18,31,2,2],
  '5':[31,16,30,1,1,17,14],
  '6':[14,16,16,30,17,17,14],
  '7':[31,1,2,4,4,4,4],
  '8':[14,17,17,14,17,17,14],
  '9':[14,17,17,15,1,2,12],
  ':':[0,4,4,0,4,4,0],
  '-':[0,0,0,14,0,0,0],
  '+':[0,4,4,31,4,4,0],
  '/':[1,2,2,4,8,8,16],
  '=':[0,0,31,0,31,0,0],
  '.':[0,0,0,0,0,12,12],
  '%':[24,25,2,4,8,19,3],
  ' ':[0,0,0,0,0,0,0],
};
// 点阵文字 (sc 整数倍, 4邻域 1px 深色描边)
// 点阵文字像素缓存(模块级复用, 零每帧分配)
const _tpx = [];
function drawText(ctx, str, x, y, sc, col, align, outCol = 0){
  let raw = String(str);
  if (window.I18N && window.I18N.T) raw = window.I18N.T(raw);
  if (window.I18N && window.I18N.hasCJK(raw)){ drawTextCJK(ctx, raw, x, y, sc, col, align); return; }
  const chars = raw.toUpperCase();
  const totalW = chars.length * 6 * sc;
  const ox = align === 'center' ? Math.floor((OX - totalW) / 2) : x;
  _tpx.length = 0;
  for (let i = 0; i < chars.length; i++){
    const gl = FONT5X7[chars[i]] || FONT5X7[' '];
    for (let r = 0; r < 7; r++)
      for (let c = 0; c < 5; c++)
        if (gl[r] & (16 >> c)) _tpx.push(ox + i * 6 * sc + c * sc, y + r * sc);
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

// ---------- 中文点阵 ----------
// 5x7 字库只有 ASCII, 中文走另一条路: 系统字体 fillText → alpha 二值化,
// 得到硬边像素字, 再按 sc 放大, 观感和旁边的英文字是同一套。
const CJK_SIZE = 22;                      // 主菜单大字号
const CJK_SMALL = 14;                     // 游戏内小字号
const CJK_PAD = 3;                        // 位图顶部留白: 亡/点 一类起笔点在 em 框外, 不留白会被裁掉; 绘制时要减回去
const BAR_CJK = 18;                       // 底部滚动条: 比英文块大一档, 靠字距平衡密度
const BAR_CJK_Y = 400;                    // 18px 字: 400~418, 贴信息栏下沿
const CJK_FAMILY = '"Microsoft YaHei","PingFang SC","Hiragino Sans GB","Heiti SC","Noto Sans CJK SC",sans-serif';
const _cjkCache = new Map();
function cjkBitmap(ch, size){
  size = size || CJK_SIZE;
  const key = ch + '|' + size;
  let b = _cjkCache.get(key);
  if (b) return b;
  const PAD = CJK_PAD;
  const S = size + 2;
  const c = document.createElement('canvas');
  c.width = S; c.height = S + PAD;
  const g = c.getContext('2d');
  g.font = size + 'px ' + CJK_FAMILY;
  g.textBaseline = 'top';
  g.textAlign = 'center';
  g.fillStyle = '#fff';
  g.fillText(ch, c.width / 2, PAD);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const rows = [];
  for (let y = 0; y < c.height; y++){
    const line = [];
    let any = false;
    for (let x = 0; x < c.width; x++){
      const on = d[(y * c.width + x) * 4 + 3] > 96;
      line.push(on);
      if (on) any = true;
    }
    rows.push(any ? line : null);
  }
  b = { w: S, rows, pad: PAD };
  _cjkCache.set(key, b);
  return b;
}
function drawCJK(str, x, y, sc, col){
  let cur = x;
  oc.fillStyle = PAL[col];
  for (const ch of String(str)){
    if (ch === ' '){ cur += 8 * sc; continue; }
    const b = cjkBitmap(ch);
    for (let r = 0; r < b.rows.length; r++){
      const line = b.rows[r];
      if (!line) continue;
      for (let c = 0; c < line.length; c++)
        if (line[c]) oc.fillRect(cur + c * sc, y + (r - CJK_PAD) * sc, sc, sc);
    }
    cur += b.w * sc;
  }
  return cur;
}
function cjkWidth(str, sc){
  let w = 0;
  for (const ch of String(str)) w += (ch === ' ' ? 8 : CJK_SIZE + 2) * sc;
  return w;
}

// 混合排版: 中文按 max(14, 7*sc) 生成位图, 1px 落点; 英文仍是 5x7 放大 sc 倍。
// 这样 sc>=2 时中英同高, sc=1 时中文略微顶出但至少认得出来。
function drawTextCJK(ctx, str, x, y, sc, col, align){
  const size = sc >= 2 ? Math.max(CJK_SMALL, 7 * sc) : 14;
  const items = [];
  let total = 0;
  for (const ch of String(str)){
    if (/[\u3400-\u4dbf\u4e00-\u9fff]/.test(ch)){
      const b = cjkBitmap(ch, size);
      items.push({ b, w: b.w });
      total += b.w;
    } else if (ch === ' '){
      items.push({ s: ' ' });
      total += 5 * sc;
    } else {
      items.push({ s: ch });
      total += 6 * sc;
    }
  }
  let cur = align === 'center' ? Math.floor((OX - total) / 2) : x;
  const dy = Math.round(y + (7 * sc - size) / 2) - CJK_PAD;
  ctx.fillStyle = PAL[col];
  for (const it of items){
    if (it.b){
      const rows = it.b.rows;
      for (let r = 0; r < rows.length; r++){
        const line = rows[r];
        if (!line) continue;
        for (let c = 0; c < line.length; c++)
          if (line[c]) ctx.fillRect(cur + c, dy + r, 1, 1);
      }
      cur += it.w;
    } else {
      const gl = FONT5X7[it.s.toUpperCase()] || FONT5X7[' '];
      for (let r = 0; r < 7; r++)
        for (let c = 0; c < 5; c++)
          if (gl[r] & (16 >> c)) ctx.fillRect(cur + c * sc, y + r * sc, sc, sc);
      cur += (it.s === ' ' ? 5 : 6) * sc;
    }
  }
}

// ---------- 街机游戏选单 ----------
// 选单面板占位: 隧道画到这里会被遮住, 面板才像浮在腔体前面
const MENU_PANEL = { x: 68, y: 120, w: OX - 136, h: 210 };
// 主菜单语言切换: 右上角两格胶囊
const LANG_BTN = { x: 384, y: 82, w: 78, h: 26 };
const LANG_HALF = 39;
const ZH_NAME = { tank: '坦克大战', snake: '贪吃蛇', poker: '德州扑克', chess: '国际象棋' };
// 屏幕内壁 + 方框隧道: 让菜单看起来嵌在一段朝里收的腔体里
function drawMenuDepth(){
  const bands = [['#26334a', 3], ['#1a2331', 4], ['#101722', 5], ['#080c13', 8]];
  let ins = 0;
  for (let b = 0; b < bands.length; b++){
    const col = bands[b][0], w = bands[b][1];
    oc.fillStyle = col;
    oc.fillRect(ins, ins, OX - ins * 2, w);                    // 上
    oc.fillRect(ins, OY - ins - w, OX - ins * 2, w);           // 下
    oc.fillRect(ins, ins + w, w, OY - (ins + w) * 2);          // 左
    oc.fillRect(OX - ins - w, ins + w, w, OY - (ins + w) * 2); // 右
    ins += w;
  }
  // 上内壁受光棱 + 紧贴的暗缝
  oc.fillStyle = 'rgba(150,184,228,.30)'; oc.fillRect(0, 0, OX, 1);
  oc.fillStyle = 'rgba(0,0,0,.40)'; oc.fillRect(0, 3, OX, 1);
  // 四角楔形压暗: 角比边更深, 强化"窗口往里退"
  const W0 = 34;
  for (let dy = 0; dy < W0; dy++){
    const w = W0 - dy;
    oc.fillStyle = 'rgba(0,0,0,' + (0.12 + 0.20 * (1 - dy / W0)).toFixed(3) + ')';
    oc.fillRect(0, dy, w, 1);
    oc.fillRect(OX - w, dy, w, 1);
    oc.fillRect(0, OY - 1 - dy, w, 1);
    oc.fillRect(OX - w, OY - 1 - dy, w, 1);
  }
  // 隧道层: 框的缩进按 宽/高 比例走, 四角正好落在通往消失点的射线
  const vx = OX / 2, vy = OY / 2, R = vx / vy;
  const layers = [];
  let prevDy = 0;
  for (let i = 1; i <= 12; i++){
    const dy = Math.round(238 * (1 - Math.pow(0.78, i)));
    const dx = Math.round(dy * R);
    if (OX - dx * 2 <= 12 || OY - dy * 2 <= 70) break;         // 收到 h=70 就停, 不堆出中心小靶
    if (i > 1 && dy - prevDy < 8) break;
    layers.push([dx, dy, dy - prevDy]);
    prevDy = dy;
  }
  // 棱线: 逐段连到每个框角, 保证线正好压在角上, 连续不断
  if (layers.length){
    const pts = [[0, 0]].concat(layers.map(L => [L[0], L[1]]));
    const drawRay = (sx, sy, col) => {
      oc.strokeStyle = col; oc.lineWidth = 1;
      oc.beginPath();
      for (let i = 0; i < pts.length - 1; i++){
        const a = pts[i], b = pts[i + 1];
        const ax = sx > 0 ? OX - 1 - a[0] : a[0], ay = sy > 0 ? OY - 1 - a[1] : a[1];
        const bx = sx > 0 ? OX - 1 - b[0] : b[0], by = sy > 0 ? OY - 1 - b[1] : b[1];
        oc.moveTo(ax + 0.5, ay + 0.5); oc.lineTo(bx + 0.5, by + 0.5);
      }
      oc.stroke();
    };
    drawRay(-1, -1, 'rgba(104,140,184,.20)');
    drawRay(1, -1, 'rgba(104,140,184,.20)');
    drawRay(-1, 1, 'rgba(104,140,184,.18)');
    drawRay(1, 1, 'rgba(104,140,184,.18)');
  }
  // 方框: 四边等宽 1px, 首尾相接; 越靠里越淡
  for (let i = 0; i < layers.length; i++){
    const dx = layers[i][0], dy = layers[i][1], w = OX - dx * 2, h = OY - dy * 2;
    const a = Math.max(0.012, 0.32 * Math.pow(0.70, i));   // 越深越淡, 尽头化进黑里
    oc.fillStyle = 'rgba(96,130,176,' + a.toFixed(3) + ')';
    oc.fillRect(dx, dy, w, 1);
    oc.fillRect(dx, dy + h - 1, w, 1);
    oc.fillRect(dx, dy, 1, h);
    oc.fillRect(dx + w - 1, dy, 1, h);
  }
  // 深处一点冷光: 隧道尽头不是死黑
  const gr = oc.createRadialGradient(vx, vy, 0, vx, vy, 150);
  gr.addColorStop(0, 'rgba(88,124,172,.13)');
  gr.addColorStop(0.55, 'rgba(64,92,132,.05)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  oc.fillStyle = gr;
  oc.fillRect(0, 0, OX, OY);
}

// 招牌: 霓虹灯管。洋红做底厚+外晕, 青色做灯面+内晕
const LOGO_CY = '#22e0ff', LOGO_MG = '#ff3d7f';
function logoPath(ctx, y, sc, dy){
  const str = 'ARCADE', totalW = str.length * 6 * sc;
  const ox = Math.floor((OX - totalW) / 2) + 3;
  ctx.beginPath();
  for (let i = 0; i < str.length; i++){
    const gl = FONT5X7[str[i]] || FONT5X7[' '];
    for (let r = 0; r < 7; r++)
      for (let c = 0; c < 5; c++)
        if (gl[r] & (16 >> c)) ctx.rect(ox + i * 6 * sc + c * sc, y + dy + r * sc, sc, sc);
  }
}
function drawLogoNeon(ctx, y, sc){
  ctx.save();
  ctx.shadowColor = LOGO_MG; ctx.shadowBlur = 34; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
  ctx.fillStyle = LOGO_MG; logoPath(ctx, y, sc, 2); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.shadowColor = LOGO_CY; ctx.shadowBlur = 15; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
  ctx.fillStyle = LOGO_CY; logoPath(ctx, y, sc, 0); ctx.fill();
  ctx.restore();
  // 灯管顶端的一点冷白, 免得整块死平
  ctx.save();
  ctx.globalAlpha = 0.55; ctx.fillStyle = '#d8fbff';
  ctx.beginPath();
  { const str = 'ARCADE', totalW = str.length * 6 * sc, ox = Math.floor((OX - totalW) / 2) + 3;
    for (let i = 0; i < str.length; i++){
      const gl = FONT5X7[str[i]] || FONT5X7[' '];
      for (let c = 0; c < 5; c++) if (gl[0] & (16 >> c)) ctx.rect(ox + i * 6 * sc + c * sc, y, sc, 1);
    } }
  ctx.fill();
  ctx.restore();
}

function drawArcadeMenu(){
  drawMenuDepth();
  const blink = Math.floor(ARCADE.t * 3) % 2 === 0;
  drawLogoNeon(oc, 50, 4);
  if (ARCADE.lang === 'zh'){
    const w = cjkWidth('选择游戏', 1);
    drawCJK('选择游戏', Math.floor((OX - w) / 2), 88, 1, 2);
  } else {
    drawText(oc, 'GAME  SELECT', 0, 94, 2, 2, 'center');
  }
  // 分节标题: 两侧引导线, 靠文字一端最亮, 向外逐段隐去
  const segA = [0.18, 0.34, 0.52, 0.70, 0.86, 1];
  for (let k = 0; k < 6; k++){
    oc.fillStyle = 'rgba(156,156,156,' + segA[k] + ')';
    oc.fillRect(153 + k * 6, 100, 6, 2);    // 左线: 外淡 → 内实
    oc.fillRect(371 - k * 6, 100, 6, 2);    // 右线: 内实 → 外淡
  }
  // 选单底板: 八角切角面板 + 竖向栅纹, 让列表嵌在腔体上而不是浮着
  const pX = MENU_PANEL.x, pY = MENU_PANEL.y, pW = MENU_PANEL.w, pH = MENU_PANEL.h, ch = 5;
  oc.beginPath();
  oc.moveTo(pX + ch, pY);
  oc.lineTo(pX + pW - ch, pY);
  oc.lineTo(pX + pW, pY + ch);
  oc.lineTo(pX + pW, pY + pH - ch);
  oc.lineTo(pX + pW - ch, pY + pH);
  oc.lineTo(pX + ch, pY + pH);
  oc.lineTo(pX, pY + pH - ch);
  oc.lineTo(pX, pY + ch);
  oc.closePath();
  // 面板底: 上下边缘淡出, 中段才压实, 隧道线穿到这里是渐隐而不是硬断
  let gP = oc.createLinearGradient(0, pY, 0, pY + pH);
  gP.addColorStop(0, 'rgba(9,14,21,.16)');
  gP.addColorStop(0.24, 'rgba(9,14,21,.58)');
  gP.addColorStop(0.76, 'rgba(9,14,21,.58)');
  gP.addColorStop(1, 'rgba(9,14,21,.18)');
  oc.fillStyle = gP;
  oc.fill();
  // 玻璃反光: 板顶一层很淡的下行高光, 只压一层, 不画任何纹理
  oc.save(); oc.clip();
  let gTop = oc.createLinearGradient(0, pY, 0, pY + 30);
  gTop.addColorStop(0, 'rgba(150,184,228,.05)');
  gTop.addColorStop(1, 'rgba(150,184,228,0)');
  oc.fillStyle = gTop; oc.fillRect(pX, pY, pW, 30);
  let gBot = oc.createLinearGradient(0, pY + pH - 16, 0, pY + pH);
  gBot.addColorStop(0, 'rgba(0,0,0,0)');
  gBot.addColorStop(1, 'rgba(0,0,0,.26)');
  oc.fillStyle = gBot; oc.fillRect(pX, pY + pH - 16, pW, 16);
  oc.restore();
  oc.save(); oc.translate(0.5, 0.5);                            // 八角轮廓 1px
  oc.strokeStyle = 'rgba(120,152,196,.16)'; oc.lineWidth = 1; oc.stroke();
  oc.restore();
  oc.fillStyle = 'rgba(150,184,228,.14)';                       // 上/左内沿受光
  oc.fillRect(pX + ch, pY, pW - ch * 2, 1);
  oc.fillRect(pX, pY + ch, 1, pH - ch * 2);
  oc.fillStyle = 'rgba(0,0,0,.45)';                             // 下/右内沿暗缝
  oc.fillRect(pX + ch, pY + pH - 1, pW - ch * 2, 1);
  oc.fillRect(pX + pW - 1, pY + ch, 1, pH - ch * 2);
  oc.fillStyle = PAL[1]; oc.fillRect(pX + ch, 120, pW - ch * 2, 2);
  oc.fillStyle = PAL[1]; oc.fillRect(pX + ch, 326, pW - ch * 2, 2);

  /* 四款游戏后列表变长: 行距 54→45、起点上移, 否则第 4 项会和底部"上下+回车"提示压在一起 */
  const y0 = 146, gap = 45;
  for (let i = 0; i < ARCADE.list.length; i++){
    const g = ARCADE.list[i], on = ARCADE.idx === i;
    const y = y0 + i * gap;
    if (on){
      const bx = 68, bw = OX - 136, by = y - 4, bh = 46, pad = 8;
      // 毛玻璃: 取条下方(含外扩边)的画面 → 模糊 → 贴回 → 叠深色半透明
      mbc.clearRect(0, 0, bw + pad * 2, bh + pad * 2);
      mbc.drawImage(ocv, bx - pad, by - pad, bw + pad * 2, bh + pad * 2, 0, 0, bw + pad * 2, bh + pad * 2);
      oc.save();
      oc.beginPath(); oc.rect(bx, by, bw, bh); oc.clip();
      oc.filter = 'blur(3px)';
      oc.drawImage(mbcv, 0, 0, bw + pad * 2, bh + pad * 2, bx - pad, by - pad, bw + pad * 2, bh + pad * 2);
      oc.filter = 'none';
      oc.fillStyle = 'rgba(18,26,40,.46)'; oc.fillRect(bx, by, bw, bh);
      oc.restore();
      // 玻璃棱: 上沿受光 / 下沿暗缝
      oc.fillStyle = 'rgba(150,184,228,.26)'; oc.fillRect(bx, by, bw, 1);
      oc.fillStyle = 'rgba(0,0,0,.55)';       oc.fillRect(bx, by + bh - 1, bw, 1);
      oc.fillStyle = PAL[14]; oc.fillRect(bx, by, 3, bh);
    }
    // 序号: 放在左侧, 与图标/名称排成一条对齐的引导列
    drawText(oc, (i + 1 < 10 ? '0' : '') + (i + 1), 84, y + 8, 2, on ? 3 : 1, 'left');
    // 图标
    drawArcadeIcon(g.id, 114, y + 2, on);
    const zh = ARCADE.lang === 'zh' ? ZH_NAME[g.id] : null;
    if (zh){
      drawCJK(zh, 154, y + 1, 1, on ? 10 : 2);
      drawText(oc, g.tag, 156, y + 27, 2, on ? 3 : 2, 'left');
    } else {
      drawText(oc, g.name, 154, y, 3, on ? 10 : 2, 'left');
      drawText(oc, g.tag, 156, y + 24, 2, on ? 3 : 2, 'left');
    }
    if (on && blink) drawText(oc, '>', 46, y + 6, 3, 10, 'left');
  }
  drawText(oc, 'UP/DOWN + ENTER', 0, 340, 2, 2, 'center');
  drawText(oc, '1 CREDIT  -  FREE PLAY', 0, 360, 2, 2, 'center');
  drawLangSwitch();
  // 底部滚动字: 压在一条实一点的 LCD 信息栏上, 与上方选单分层
  const barY = 382, barH = OY - barY;
  oc.fillStyle = 'rgba(6,10,16,.86)'; oc.fillRect(0, barY, OX, barH);
  oc.fillStyle = 'rgba(150,184,228,.14)'; oc.fillRect(0, barY, OX, 1);
  const zhBar = ARCADE.lang === 'zh';
  const msg = zhBar ? '欢迎来到街机    *    投币开始    *    ' : 'WELCOME TO THE ARCADE  *  INSERT COIN  *  ';
  const glyphs = [];
  let w = 0;
  for (const ch of msg){
    const cj = /[\u3400-\u4dbf\u4e00-\u9fff]/.test(ch);
    const gw = cj ? BAR_CJK + 6 : 12;   // 汉字方块感重, 多留 6px 字距才和英文的疏朗节奏对得上
    glyphs.push({ ch, cj, gx: w, gw });
    w += gw;
  }
  const off = Math.floor(ARCADE.t * 42) % w;
  oc.save(); oc.beginPath(); oc.rect(0, 392, OX, 34); oc.clip();
  for (let k = -1; k < 2; k++){
    const bx = k * w - off;
    for (const it of glyphs){
      const ch = it.ch;
      if (ch === ' ') continue;
      const gx = bx + it.gx;
      if (ch === '*'){                                              // 分隔符画成三点, 比字更轻
        oc.fillStyle = 'rgba(248,160,40,.55)';
        for (let d = 0; d < 3; d++) oc.fillRect(gx + 2 + d * 3, 407, 2, 2);
        continue;
      }
      if (it.cj){
        const b = cjkBitmap(ch, BAR_CJK);
        oc.fillStyle = PAL[10];
        for (let r = 0; r < b.rows.length; r++){
          const line = b.rows[r];
          if (!line) continue;
          for (let c = 0; c < line.length; c++)
            if (line[c]) oc.fillRect(gx + c, BAR_CJK_Y + r - b.pad, 1, 1);
        }
        continue;
      }
      const gl = FONT5X7[ch]; if (!gl) continue;
      oc.fillStyle = PAL[10];
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++)
        if (gl[r] & (16 >> c)) oc.fillRect(gx + c * 2, 400 + r * 2, 2, 2);
    }
  }
  oc.restore();
  // 两端渐隐: 字从左边淡入、右边淡出, 不再是硬切的断口
  const FW = 72;
  const gL = oc.createLinearGradient(0, 0, FW, 0);
  gL.addColorStop(0, 'rgba(6,10,16,.95)');
  gL.addColorStop(1, 'rgba(6,10,16,0)');
  oc.fillStyle = gL; oc.fillRect(0, barY + 1, FW, barH - 1);
  const gR = oc.createLinearGradient(OX - FW, 0, OX, 0);
  gR.addColorStop(0, 'rgba(6,10,16,0)');
  gR.addColorStop(1, 'rgba(6,10,16,.95)');
  oc.fillStyle = gR; oc.fillRect(OX - FW, barY + 1, FW, barH - 1);
}

// 语言切换胶囊: 左"中" 右"EN", 当前语言亮底, 另一格留空
function drawLangSwitch(){
  const b = LANG_BTN, zhOn = ARCADE.lang === 'zh';
  oc.fillStyle = 'rgba(8,14,22,.78)';
  oc.fillRect(b.x, b.y, b.w, b.h);
  oc.save(); oc.translate(0.5, 0.5);
  oc.strokeStyle = 'rgba(120,152,196,.34)'; oc.lineWidth = 1;
  oc.strokeRect(b.x, b.y, b.w - 1, b.h - 1);
  oc.restore();
  if (zhOn){
    oc.fillStyle = 'rgba(40,80,232,.30)';
    oc.fillRect(b.x + 1, b.y + 1, LANG_HALF - 1, b.h - 2);
  } else {
    oc.fillStyle = 'rgba(40,80,232,.30)';
    oc.fillRect(b.x + LANG_HALF, b.y + 1, LANG_HALF - 1, b.h - 2);
  }
  drawCJK('中', b.x + 8, b.y + 1, 1, zhOn ? 4 : 1);
  oc.fillStyle = 'rgba(120,152,196,.26)';
  oc.fillRect(b.x + LANG_HALF, b.y + 4, 1, b.h - 8);
  drawText(oc, 'EN', b.x + LANG_HALF + 11, b.y + 7, 2, zhOn ? 1 : 4, 'left');
}

// 点在小胶囊的哪一格: 'zh' / 'en' / null
function langHitTest(px, py){
  const b = LANG_BTN;
  if (px < b.x || px > b.x + b.w || py < b.y || py > b.y + b.h) return null;
  return px < b.x + LANG_HALF ? 'zh' : 'en';
}

// 选单里的小图标: 32x32
function drawArcadeIcon(id, x, y, on){
  const c = on ? 1 : 0.45;
  oc.globalAlpha = c;
  if (id === 'tank'){
    // 炮管 + 炮口
    oc.fillStyle = PAL[0]; oc.fillRect(x + 14, y + 1, 5, 9);
    oc.fillStyle = PAL[2]; oc.fillRect(x + 15, y + 2, 3, 8);
    oc.fillStyle = PAL[3]; oc.fillRect(x + 15, y + 2, 1, 7);
    oc.fillStyle = PAL[0]; oc.fillRect(x + 14, y + 1, 5, 2);
    // 两侧履带 + 齿纹
    oc.fillStyle = PAL[0]; oc.fillRect(x + 1, y + 8, 8, 22); oc.fillRect(x + 23, y + 8, 8, 22);
    oc.fillStyle = PAL[1]; oc.fillRect(x + 2, y + 9, 6, 20); oc.fillRect(x + 24, y + 9, 6, 20);
    oc.fillStyle = PAL[2];
    for (let r = 0; r < 5; r++){ oc.fillRect(x + 2, y + 11 + r * 4, 6, 1); oc.fillRect(x + 24, y + 11 + r * 4, 6, 1); }
    // 车体: 深绿块 + 顶部受光 + 底部阴影
    oc.fillStyle = PAL[0]; oc.fillRect(x + 8, y + 9, 16, 21);
    oc.fillStyle = PAL[12]; oc.fillRect(x + 9, y + 10, 14, 19);
    oc.fillStyle = PAL[13]; oc.fillRect(x + 9, y + 10, 14, 3);
    oc.fillStyle = PAL[1]; oc.fillRect(x + 9, y + 26, 14, 3);
    // 炮塔
    oc.fillStyle = PAL[0]; oc.fillRect(x + 11, y + 11, 10, 10);
    oc.fillStyle = PAL[13]; oc.fillRect(x + 12, y + 12, 8, 8);
    oc.fillStyle = PAL[12]; oc.fillRect(x + 12, y + 18, 8, 2);
  } else if (id === 'snake'){
    // 食物
    oc.fillStyle = PAL[0]; oc.fillRect(x + 3, y + 6, 6, 6);
    oc.fillStyle = PAL[8]; oc.fillRect(x + 4, y + 7, 4, 4);
    // 蛇身: 底排三段 + 右侧两段折上来
    oc.fillStyle = PAL[0];
    const seg = [[5, 20], [11, 20], [17, 20], [17, 14], [17, 8]];
    for (const s of seg) oc.fillRect(x + s[0] - 1, y + s[1] - 1, 7, 7);
    oc.fillStyle = PAL[12];
    for (const s of seg) oc.fillRect(x + s[0], y + s[1], 5, 5);
    oc.fillStyle = PAL[13];
    for (const s of seg) oc.fillRect(x + s[0], y + s[1], 5, 2);
    // 头: 大一号 + 眼睛
    oc.fillStyle = PAL[0]; oc.fillRect(x + 16, y + 2, 10, 9);
    oc.fillStyle = PAL[13]; oc.fillRect(x + 17, y + 3, 8, 7);
    oc.fillStyle = PAL[13]; oc.fillRect(x + 17, y + 3, 8, 2);
    oc.fillStyle = PAL[4]; oc.fillRect(x + 19, y + 5, 2, 2); oc.fillRect(x + 22, y + 5, 2, 2);
    oc.fillStyle = PAL[0]; oc.fillRect(x + 20, y + 5, 1, 1); oc.fillRect(x + 23, y + 5, 1, 1);
    oc.fillStyle = PAL[8]; oc.fillRect(x + 20, y + 9, 3, 1);   // 舌头
  } else if (id === 'poker'){
    // 后牌: 黑描边 + 浅灰内衬 + 红背 + 背面斜纹
    oc.fillStyle = PAL[0]; oc.fillRect(x + 1, y + 3, 16, 22);
    oc.fillStyle = PAL[3]; oc.fillRect(x + 2, y + 4, 14, 20);
    oc.fillStyle = PAL[8]; oc.fillRect(x + 3, y + 5, 12, 18);
    oc.fillStyle = PAL[3];
    for (let r = 0; r < 3; r++) oc.fillRect(x + 5, y + 8 + r * 5, 8, 2);
    // 前牌: 2px 黑边 + 纯白牌面 + 红方块牌点
    oc.fillStyle = PAL[0]; oc.fillRect(x + 11, y + 6, 21, 26);
    oc.fillStyle = PAL[4]; oc.fillRect(x + 13, y + 8, 17, 22);
    oc.fillStyle = PAL[1]; oc.fillRect(x + 13, y + 8, 17, 1);       // 顶部一道浅阴影, 让白面不糊成一片
    // 菱形牌点: 7 行阶梯, 实心
    oc.fillStyle = PAL[8];
    const dw = [1, 3, 5, 7, 5, 3, 1];
    for (let r = 0; r < 7; r++) oc.fillRect(x + 21 - ((dw[r] - 1) >> 1), y + 16 + r, dw[r], 1);
  } else if (id === 'chess'){
    // 棋盘格: 5x5 小格铺底, 亮木/深木交替
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++){
      oc.fillStyle = ((r + c) & 1) ? PAL[5] : PAL[7];
      oc.fillRect(x + 1 + c * 6, y + 1 + r * 6, 6, 6);
    }
    // 马: 12x12 点阵
    const KN = ['............','....####....','...######...','..###..###..','..###..###..','..########..',
                '.#########..','.####.####..','.######.###.','.##########.','............','............'];
    for (let r = 0; r < 12; r++) for (let c = 0; c < 12; c++){
      if (KN[r][c] !== '#') continue;
      oc.fillStyle = PAL[4]; oc.fillRect(x + 10 + c, y + 9 + r, 1, 1);
    }
  } else {
    oc.fillStyle = PAL[8]; oc.fillRect(x + 12, y + 4, 8, 8);
    oc.fillStyle = PAL[13];
    for (let i = 0; i < 4; i++) oc.fillRect(x + 4 + i * 7, y + 18, 6, 6);
    for (let i = 0; i < 2; i++) oc.fillRect(x + 4 + i * 7, y + 25, 6, 6);
    oc.fillStyle = PAL[4]; oc.fillRect(x + 16, y + 19, 2, 2);
  }
  oc.globalAlpha = 1;
}
function blit(){
  cx.imageSmoothingEnabled = false;
  cx.globalCompositeOperation = 'source-over';
  cx.globalAlpha = 1;
  cx.drawImage(ocv, 0, 0, OX, OY, 0, 0, cv.width, cv.height);
  // 极轻微 1px 色差(右移残影)
  cx.globalCompositeOperation = 'lighter';
  cx.globalAlpha = 0.035;
  cx.drawImage(ocv, 1, 0, OX, OY, 1, 0, cv.width, cv.height);
  cx.globalCompositeOperation = 'source-over';
  cx.globalAlpha = 1;
  // CRT 扫描线 + 暗角
  cx.drawImage(CRT, 0, 0);
}


// ---------- 街机核心 ----------
const ARCADE = {
  // 画布与绘图工具, 供各游戏模块共用
  cv, cx, ocv, oc, OX, OY, PAL, FONT5X7, drawText, blit, CRT,
  list: [],          // 注册进来的游戏, 顺序即选单顺序
  cur: null,         // 当前运行的游戏
  idx: 0,            // 选单选中项
  t: 0,              // 选单动画时钟
  lang: 'zh',        // 主菜单语言: 'zh' | 'en'
  setLang(l){
    this.lang = l === 'en' ? 'en' : 'zh';
    try { localStorage.setItem('arcade.lang', this.lang); } catch (e) {}
  },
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
    if (this.cur && this.cur.leave) this.cur.leave();   // 离场钩子: 停音乐/清定时器等
    this.cur = null;
    this.t = 0;
    for (const k in keysBus) keysBus[k] = false;
  },
};
const keysBus = {};
window.__ARCADE = ARCADE;   // 调试用: 控制台可直接 start/back
window.addEventListener('error', e => { document.title = 'ERR:' + (e.message || ''); });

addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keysBus[e.key] = true;
  if (ARCADE.cur){ if (ARCADE.cur.key) ARCADE.cur.key(e); return; }
  const N = ARCADE.list.length;
  if (!N) return;
  if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') ARCADE.idx = (ARCADE.idx + N - 1) % N;
  else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') ARCADE.idx = (ARCADE.idx + 1) % N;
  else if (e.key === 'Enter') ARCADE.start(ARCADE.idx);
  else if (e.key === 'l' || e.key === 'L') ARCADE.setLang(ARCADE.lang === 'zh' ? 'en' : 'zh');
});
addEventListener('keyup', e => {
  keysBus[e.key] = false;
  if (ARCADE.cur && ARCADE.cur.keyup) ARCADE.cur.keyup(e);
});

// 语言胶囊可以直接点: 把画布坐标折回 530x440 的离屏坐标再命中判定
cv.addEventListener('click', e => {
  if (ARCADE.cur) return;
  const r = cv.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const px = (e.clientX - r.left) / r.width * OX;
  const py = (e.clientY - r.top) / r.height * OY;
  const hit = langHitTest(px, py);
  if (hit) ARCADE.setLang(hit);
});

// 语言胶囊可以直接点: #game 是 pointer-events:none, 点击实际落在上层的 #frame 上,
// 所以把 #frame 的坐标折回机台 1360x1440 → 屏幕槽位 → 530x440 再命中判定
(function(){
  const fr = document.getElementById('frame');
  if (!fr) return;
  const pick = e => {
    if (ARCADE.cur) return;
    const r = fr.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const cx = (e.clientX - r.left) / r.width * 1360;
    const cy = (e.clientY - r.top) / r.height * 1440;
    const px = (cx - 152) / 1060 * OX;
    const py = (cy - 224) / 880 * OY;
    if (px < 0 || py < 0 || px > OX || py > OY) return;
    const hit = langHitTest(px, py);
    if (hit) ARCADE.setLang(hit);
  };
  fr.addEventListener('pointerdown', pick, true);
})();

// 语言偏好: 上次选的记在本地, 下次进来沿用
try {
  const saved = localStorage.getItem('arcade.lang');
  if (saved === 'en' || saved === 'zh') ARCADE.lang = saved;
} catch (e) {}

// ---------- 主循环 ----------
let last = performance.now();
let loopErr = '';
let loopStarted = false;
let lastPadSig = '';
function kickLoop(){
  requestAnimationFrame(loop);
}
function loop(now){
  loopStarted = true;
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  ARCADE.t += dt;
  try {
    if (ARCADE.cur){
      ARCADE.cur.update(dt);
      ARCADE.cur.draw();
    } else {
      oc.fillStyle = PAL[0];
      oc.fillRect(0, 0, OX, OY);
      drawArcadeMenu();
      blit();
    }
    if (loopErr){ loopErr = ''; }
  } catch (e) {
    loopErr = (e && e.message) ? e.message : String(e);
    oc.fillStyle = PAL[0]; oc.fillRect(0, 0, OX, OY);
    drawText(oc, 'ERROR', 0, 180, 4, 8, 'center');
    drawText(oc, String(loopErr).slice(0, 34).toUpperCase(), 0, 230, 2, 4, 'center');
    blit();
  }
  /* 灯箱标题跟随选中项/语言实时刷新(不依赖 pad 自身 tick) */
  try {
    const cg = ARCADE.list[ARCADE.idx];
    const ps = cg ? (window.I18N ? I18N.gameTitle(cg.id, cg.name) : cg.name) + '|' + ARCADE.lang : '';
    if (ps && ps !== lastPadSig && window.__paintPad){
      lastPadSig = ps;
      window.__paintPad();
    }
  } catch (e) {}

  requestAnimationFrame(loop);
}
/* 首帧可能被浏览器吞掉(加载瞬间 rAF 挂起)，兜底重启一次 */
if (location.hash === '#chess'){ setTimeout(function(){ for (var i = 0; i < ARCADE.list.length; i++) if (ARCADE.list[i].id === 'chess'){ ARCADE.idx = i; ARCADE.start(i); document.title = 'ARCADE · ' + '国际象棋'; } }, 100); }
kickLoop();
setTimeout(function(){ if (!loopStarted) if (location.hash === '#chess'){ setTimeout(function(){ for (var i = 0; i < ARCADE.list.length; i++) if (ARCADE.list[i].id === 'chess'){ ARCADE.idx = i; ARCADE.start(i); document.title = 'ARCADE · ' + '国际象棋'; } }, 100); }
kickLoop(); }, 350);
setTimeout(function(){ if (!loopStarted) if (location.hash === '#chess'){ setTimeout(function(){ for (var i = 0; i < ARCADE.list.length; i++) if (ARCADE.list[i].id === 'chess'){ ARCADE.idx = i; ARCADE.start(i); document.title = 'ARCADE · ' + '国际象棋'; } }, 100); }
kickLoop(); }, 1200);

window.ARCADE = ARCADE;
