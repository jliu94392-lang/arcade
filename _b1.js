
// 霓虹像素机台 340x360 逻辑像素 (整机 x4 CSS)
// 面板可动: 摇杆 / 4 个主按钮 / START / SELECT —— 纯装饰, 不与游戏逻辑连通
(function(){
  const cv = document.getElementById('frame');
  const cx = cv.getContext('2d');
  cx.imageSmoothingEnabled = false;

  const W = 340, H = 360;
  const DARK1 = '#05060a', DARK2 = '#0d1016', DARK3 = '#1a1f2a', GLASS = '#4b5464';
  const CYAN = '#22e0ff', MAG = '#ff3d7f', TEXTMAG = '#ff6ba8';

  const R = (x, y, w, h, c) => { cx.fillStyle = c; cx.fillRect(x, y, w, h); };

  // ---------- 面板几何 ----------
  const JX = 76, JY = 311, JR = 14;                 // 摇杆底座中心 / 半径
  // 街机六键: 右侧两列水平对齐, 只有最左一列下沉(参考图排列)
  const BTNS = [
    { x: 138, y: 300, r: 7, col: '#f8d848', keys: [' ', 'z', 'Z'] },
    { x: 170, y: 294, r: 7, col: '#44c844', keys: ['j', 'J', 'x', 'X'] },
    { x: 202, y: 294, r: 7, col: CYAN,      keys: ['k', 'K', 'c', 'C'] },
    { x: 138, y: 325, r: 7, col: '#e83020', keys: ['l', 'L', 'v', 'V'] },
    { x: 170, y: 319, r: 7, col: '#d8d8d8', keys: ['u', 'U', 'b', 'B'] },
    { x: 202, y: 319, r: 7, col: MAG,       keys: ['i', 'I', 'n', 'N'] },
  ];
  const START  = { x: 246, y: 302, w: 30, h: 8, label: 'START' };
  const SELECT = { x: 246, y: 315, w: 30, h: 8, label: 'SELECT' };
  const LEDS = [
    { x: 284, y: 300, c: CYAN,  on: true  },
    { x: 284, y: 308, c: '#f8d848', on: true  },
    { x: 284, y: 316, c: MAG,   on: false },
  ];

  // 状态: S 是"显示用"的合并态, M 是鼠标按住态
  const S = { js: { x: 0, y: 0 }, tgt: { x: 0, y: 0 }, btn: [false, false, false, false], start: false, sel: false, drag: false,
              e1: { x: 0, y: 1 }, e2: { x: 0, y: 1 } };
  let mx = 170, my = 520;   // 鼠标逻辑坐标, 初值在下方 → 眼球一开始就看向玩家
  const M = { btn: [false, false, false, false], start: false, sel: false };

  // ---------- 像素工具 ----------
  // 像素圆: 四舍五入的行宽; 只给小圆补端点宽度, 大圆端点留 1px(暗色看不见, 不出尖角)
  function pixCircle(px, py, r, col){
    cx.fillStyle = col;
    for (let dy = -r; dy <= r; dy++){
      let hw = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy)));
      if (hw === 0 && r <= 8) hw = 2;
      cx.fillRect(px - hw, py + dy, hw * 2 + 1, 1);
    }
  }
  function line(x0, y0, x1, y1, col, w){
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = x1 - x0, dy = y1 - y0, n = Math.max(Math.abs(dx), Math.abs(dy)) || 1;
    cx.fillStyle = col;
    for (let i = 0; i <= n; i++){
      cx.fillRect(Math.round(x0 + dx * i / n), Math.round(y0 + dy * i / n), w, w);
    }
  }
  // 胶囊: 沿线段铺实心点, 斜向也连续不出锯齿 (杆身用)
  function capsule(x0, y0, x1, y1, r, col){
    cx.fillStyle = col;
    const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1, rr = r * r + 0.55;
    for (let py = Math.floor(Math.min(y0, y1) - r); py <= Math.ceil(Math.max(y0, y1) + r); py++)
      for (let px = Math.floor(Math.min(x0, x1) - r); px <= Math.ceil(Math.max(x0, x1) + r); px++){
        const ax = px + 0.5 - x0, ay = py + 0.5 - y0;
        let t = (ax * dx + ay * dy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = ax - dx * t, ey = ay - dy * t;
        if (ex * ex + ey * ey <= rr) cx.fillRect(px, py, 1, 1);
      }
  }
  // 圆形区间填充: 只画 y∈[y0,y1] 的圆内横条, 用来做眼睑
  function pixBand(px, py, r, y0, y1, col){
    cx.fillStyle = col;
    const a = Math.max(py - r, y0), b = Math.min(py + r, y1);
    for (let yy = a; yy <= b; yy++){
      const dy = yy - py;
      let hw = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy)));
      if (hw === 0 && r <= 8) hw = 2;
      cx.fillRect(px - hw, yy, hw * 2 + 1, 1);
    }
  }
  // 球头: 正圆刚体; 用球面明暗(亮面随倾角滑动)表达角度, 不做形变
  function drawBall(bx, by, ox, oy){
    pixCircle(bx, by, 7, DARK1);                                       // 描边
    pixCircle(bx, by, 6, S.drag ? '#a82c14' : '#8f2410');              // 暗部基色
    // 亮面朝倾斜方向滑动, 静止时略偏上 (顶光)
    const lx = ox * 2.2, ly = oy * 2.2 - 0.8;
    pixCircle(Math.round(bx + lx * 0.5), Math.round(by + ly * 0.5), 4, S.drag ? '#e04426' : '#c53318');
    pixCircle(Math.round(bx + lx * 0.9), Math.round(by + ly * 0.9), 3, S.drag ? '#ff7a55' : '#ef5432');
    R(Math.round(bx + lx) - 1, Math.round(by + ly) - 1, 1, 1, '#ffefe8');
  }

  function shade(hex, k){
    const n = parseInt(hex.slice(1), 16);
    return 'rgb(' + Math.round(((n >> 16) & 255) * k) + ',' +
                    Math.round(((n >> 8) & 255) * k) + ',' +
                    Math.round((n & 255) * k) + ')';
  }
  const F35 = {
    S: [6, 4, 6, 1, 6], T: [7, 2, 2, 2, 2], A: [2, 5, 7, 5, 5], R: [6, 5, 6, 5, 4],
    E: [7, 4, 6, 4, 7], L: [1, 1, 1, 1, 7], C: [6, 5, 4, 5, 6],
    I: [7, 2, 2, 2, 7], N: [5, 6, 5, 5, 5], O: [2, 5, 5, 5, 2], ' ': [0, 0, 0, 0, 0],
  };
  function tiny(str, x0, y0, col){
    for (let i = 0; i < str.length; i++){
      const g = F35[str[i]];
      if (!g) continue;
      for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++)
        if (g[r] >> (2 - c) & 1) R(x0 + i * 4 + c, y0 + r, 1, 1, col);
    }
  }

  // ---------- 面板部件 ----------
  function drawStick(){
    const ox = S.js.x, oy = S.js.y;
    // 底座: 四层同心 + 内凹槽 (r20, 行程 12px 才能让球和圆心之间露出可见的杆)
    pixCircle(JX, JY, 21, 'rgba(0,0,0,.55)');       // 外投影
    pixCircle(JX, JY, 20, DARK1);
    pixCircle(JX, JY, 18, '#0e1219');
    pixCircle(JX, JY, 16, DARK3);
    pixCircle(JX, JY, 12, '#090b10');
    // 四向刻度点
    [[0, -22], [0, 22], [-22, 0], [22, 0]].forEach(([a, b]) => {
      R(JX + a - 1, JY + b - 1, 2, 2, 'rgba(34,224,255,.30)');
    });
    // 球头: 偏离中心 12px, 球半径 6 → 球与圆心之间固定露出 6px 杆
    const bx = Math.round(JX + ox * 12), by = Math.round(JY + oy * 12);
    // 杆身: 先铺轴套, 再让胶囊杆盖上去, 球最后压住近端 → 球—杆—轴 连续
    const dm = Math.hypot(ox, oy);
    if (dm > 0.06){
      pixCircle(JX, JY, 4, '#0b0f16');
      pixCircle(JX, JY, 3, '#1b2230');
      capsule(bx, by, JX, JY, 2.4, '#222a37');
      capsule(bx, by, JX, JY, 1.2, '#5d6d88');
    }
    drawBall(bx, by, ox, oy);
  }

  // 上沿观察孔: 凸台 + 眼球(视线随鼠标)
  const POD1 = { x: 2, y: 18 }, POD2 = { x: 316, y: 18 };
  function drawPod(x, y, ex, ey, bp){
    const cx = x + 11, cy = y + 16;
    // --- 凸台外壳 ---
    R(x - 1, y - 1, 24, 35, 'rgba(0,0,0,.6)');        // 投影
    R(x, y, 22, 33, '#1b2330');
    R(x, y, 22, 2, '#3f4d64');                        // 顶面受光
    R(x + 1, y + 2, 20, 1, '#2a3444');
    R(x, y, 2, 33, '#333f52');                        // 左面受光
    R(x + 20, y, 2, 33, '#0a0e15');                   // 右面背光
    R(x, y + 31, 22, 2, '#05080c');                   // 底面暗
    // 顶部铭牌凹槽 + 两颗螺栓
    R(x + 5, y + 4, 12, 1, '#070a10');
    R(x + 5, y + 5, 12, 1, '#28323f');
    R(x + 6, y + 6, 8, 1, '#0a0e15');
    R(x + 3, y + 4, 1, 1, '#5f7190');
    R(x + 18, y + 4, 1, 1, '#5f7190');
    // 底部指示灯 + 两侧散热片
    R(x + 8, y + 26, 6, 5, '#05080c');
    R(x + 9, y + 27, 4, 3, '#0b2631');
    R(x + 10, y + 28, 2, 1, CYAN);
    R(x + 10, y + 29, 2, 1, 'rgba(34,224,255,.35)');
    R(x + 3, y + 27, 3, 1, '#0d1219'); R(x + 3, y + 29, 3, 1, '#0d1219');
    R(x + 16, y + 27, 3, 1, '#0d1219'); R(x + 16, y + 29, 3, 1, '#0d1219');
    // --- 镜筒 / 眼窝 ---
    pixCircle(cx, cy, 8, '#0b1220');                  // 压环外圈
    pixCircle(cx, cy, 7, '#161e29');                  // 眼窝过渡(让眼球陷进去)
    pixCircle(cx, cy, 6, '#0a1018');                  // 眼窝深处
    R(cx - 6, cy - 7, 5, 1, '#4a5b74');               // 压环上棱亮
    R(cx + 2, cy + 7, 5, 1, '#070a10');               // 压环下棱暗
    R(cx - 7, cy - 3, 1, 4, '#33415a');               // 压环左棱
    R(cx + 7, cy - 3, 1, 4, '#060910');               // 压环右棱
    // --- 眼球 (比眼窝小一圈, 埋在凹陷里) ---
    pixCircle(cx, cy, 5, '#6b7c90');                  // 巩膜外沿
    pixCircle(cx, cy, 4, '#a3b4c6');                  // 巩膜
    R(cx - 2, cy - 4, 5, 1, '#ccd8e4');               // 巩膜顶部受光
    R(cx - 4, cy + 3, 9, 1, 'rgba(0,0,0,.18)');       // 眼球下缘自投影
    const px = Math.round(cx + ex), py = Math.round(cy + ey);
    pixCircle(px, py, 3, CYAN);                       // 虹膜
    R(px - 2, py - 3, 4, 1, '#a8f6ff');               // 虹膜上部反光
    R(px - 1, py - 1, 2, 2, '#052028');               // 瞳孔
    R(px - 1, py - 1, 1, 1, '#ffffff');               // 角膜高光
    // --- 玻璃罩反光(固定, 不随眼动) ---
    R(cx - 3, cy - 4, 3, 1, 'rgba(255,255,255,.34)');
    R(cx - 4, cy - 3, 1, 1, 'rgba(255,255,255,.20)');
    // --- 眼睑: 上下两片沿眼眶圆弧合拢 ---
    if (bp > 0.02){
      const t = cy - 6 + bp * 12;                     // 上眼睑下沿
      const b = cy + 6 - bp * 12;                     // 下眼睑上沿
      pixBand(cx, cy, 6, cy - 7, t - 1, '#2b3748');   // 上眼睑
      pixBand(cx, cy, 6, Math.ceil(t), Math.ceil(t), '#55647c');  // 睑缘亮线
      pixBand(cx, cy, 6, Math.ceil(b), cy + 7, '#232d3c');        // 下眼睑
      pixBand(cx, cy, 6, Math.floor(b), Math.floor(b), '#121a24');// 睑缘暗线
      if (bp > 0.86) pixBand(cx, cy, 6, cy - 1, cy, '#0f1620');   // 完全闭合时的缝
    }
  }

  function drawBtn(b, down){
    const x = b.x, y = b.y + (down ? 1 : 0);
    if (!down) pixCircle(x, y, b.r + 3, 'rgba(255,255,255,.07)');   // 外圈微光
    pixCircle(x, y, b.r + 3, DARK1);
    pixCircle(x, y, b.r + 1, down ? '#10141b' : '#1c232e');
    pixCircle(x, y, b.r, down ? shade(b.col, 0.72) : b.col);
    if (down){
      R(x - 3, y + 2, 7, 1, 'rgba(0,0,0,.30)');
    } else {
      R(x - 3, y - 4, 4, 2, 'rgba(255,255,255,.45)');               // 球面高光
      R(x + 1, y + 5, 3, 1, 'rgba(0,0,0,.25)');
    }
  }

  function drawPill(p, active){
    const col = active ? CYAN : DARK3;
    R(p.x, p.y, p.w, p.h, active ? '#1b2733' : DARK1);
    R(p.x, p.y, p.w, 1, col);
    R(p.x, p.y + p.h - 1, p.w, 1, col);
    R(p.x, p.y, 1, p.h, col);
    R(p.x + p.w - 1, p.y, 1, p.h, col);
    const tw = p.label.length * 4 - 1;
    tiny(p.label, Math.round(p.x + (p.w - tw) / 2), p.y + 2, active ? CYAN : 'rgba(200,215,235,.55)');
  }

  // ---------- 整机绘制 ----------
  function paint(){
    cx.clearRect(0, 0, W, H);

    // 1) 外壳
    R(0, 0, W, H, DARK2);
    R(0, 0, W, 1, DARK3); R(0, H - 1, W, 1, DARK3); R(0, 0, 1, H, DARK3); R(W - 1, 0, 1, H, DARK3);
    R(2, 2, W - 5, 1, DARK3); R(2, H - 3, W - 5, 1, DARK3); R(2, 2, 1, H - 5, DARK3); R(W - 3, 2, 1, H - 5, DARK3);
    R(4, 4, W - 9, 1, DARK1); R(4, H - 5, W - 9, 1, DARK1); R(4, 4, 1, H - 9, DARK1); R(W - 5, 4, 1, H - 9, DARK1);
    cx.clearRect(0, 0, 2, 2); cx.clearRect(W - 2, 0, 2, 2); cx.clearRect(0, H - 2, 2, 2); cx.clearRect(W - 2, H - 2, 2, 2);

    // 2) 屏幕槽
    R(33, 51, 275, 230, '#000');
    R(35, 53, 271, 226, DARK1);
    cx.clearRect(38, 56, 265, 220);
    R(38, 56, 265, 1, CYAN); R(38, 275, 265, 1, CYAN);
    R(38, 56, 1, 220, CYAN); R(302, 56, 1, 220, CYAN);
    R(38, 57, 265, 1, 'rgba(34,224,255,.35)'); R(38, 274, 265, 1, 'rgba(34,224,255,.35)');
    R(39, 57, 1, 217, 'rgba(34,224,255,.35)'); R(301, 57, 1, 217, 'rgba(34,224,255,.35)');
    cx.clearRect(38, 56, 2, 2); cx.clearRect(301, 56, 2, 2);
    cx.clearRect(38, 274, 2, 2); cx.clearRect(301, 274, 2, 2);

    // 3) marquee
    R(24, 10, 293, 37, DARK1);
    R(24, 10, 293, 1, MAG); R(24, 46, 293, 1, MAG); R(24, 10, 1, 37, MAG); R(316, 10, 1, 37, MAG);
    R(25, 11, 291, 1, 'rgba(255,61,127,.3)'); R(25, 45, 291, 1, 'rgba(255,61,127,.3)');
    R(25, 11, 1, 33, 'rgba(255,61,127,.3)'); R(315, 11, 1, 33, 'rgba(255,61,127,.3)');
    {
      const G35 = {
        T: [7, 2, 2, 2, 2], A: [2, 4, 7, 4, 4], N: [5, 6, 5, 5, 5], K: [1, 3, 6, 4, 1],
        B: [6, 5, 6, 5, 6], L: [1, 1, 1, 1, 7], E: [7, 1, 6, 1, 7], ' ': [0, 0, 0, 0, 0],
      };
      const str = 'TANK BATTLE', tw = str.length * 4 - 3, x0 = Math.round((W - tw) / 2), y0 = 24;
      for (let i = 0; i < str.length; i++){
        const g = G35[str[i]];
        if (!g) continue;
        for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++)
          if (g[r] >> (2 - c) & 1) R(x0 + i * 4 + c, y0 + r, 1, 1, TEXTMAG);
      }
    }
    R(24, 50, 293, 1, CYAN);

    // 4) 控制面板 (24,280)-(316,336)
    R(24, 280, 293, 57, DARK1);
    R(24, 280, 293, 1, DARK3); R(24, 336, 293, 1, DARK3); R(24, 280, 1, 57, DARK3); R(316, 280, 1, 57, DARK3);
    R(26, 282, 289, 1, '#0a0c11');
    R(26, 282, 1, 53, '#0a0c11'); R(314, 282, 1, 53, '#0a0c11');

    // 4a) 投币口
    R(36, 300, 9, 15, DARK1);
    R(36, 300, 9, 1, 'rgba(34,224,255,.45)'); R(36, 314, 9, 1, 'rgba(34,224,255,.45)');
    R(36, 300, 1, 15, 'rgba(34,224,255,.45)'); R(44, 300, 1, 15, 'rgba(34,224,255,.45)');
    R(38, 304, 5, 7, '#0a0d12');

    // 4b) 摇杆 (可拖动)
    drawStick();

    // 4c) 四个主按钮
    BTNS.forEach((b, i) => drawBtn(b, S.btn[i]));

    // 4d) START / SELECT
    drawPill(START, S.start);
    drawPill(SELECT, S.sel);

    // 4e) 状态灯
    LEDS.forEach(l => {
      R(l.x - 1, l.y - 1, 6, 6, DARK1);
      R(l.x, l.y, 4, 4, l.on ? l.c : shade(l.c, 0.25));
      if (l.on) R(l.x, l.y, 2, 2, 'rgba(255,255,255,.55)');
    });

    // 5) 左右侧板格栅
    for (let y = 62; y < 268; y += 9){
      R(9,   y, 21, 3, DARK1);  R(9,   y, 21, 1, '#2a323f');
      R(310, y, 21, 3, DARK1);  R(310, y, 21, 1, '#2a323f');
    }
    R(7,  58, 1, 214, DARK3); R(32,  58, 1, 214, DARK3);
    R(308, 58, 1, 214, DARK3); R(333, 58, 1, 214, DARK3);

    // 5b) 屏幕内缘灯带
    R(34, 58, 2, 216, 'rgba(34,224,255,.28)');
    R(34, 58, 1, 216, 'rgba(34,224,255,.60)');
    R(304, 58, 2, 216, 'rgba(34,224,255,.28)');
    R(305, 58, 1, 216, 'rgba(34,224,255,.60)');

    // 5c) 四角护角
    R(2, 2, 9, 2, DARK3);    R(2, 2, 2, 9, DARK3);
    R(3, 3, 6, 1, GLASS);    R(3, 3, 1, 6, GLASS);
    R(329, 2, 9, 2, DARK3);  R(336, 2, 2, 9, DARK3);
    R(331, 3, 6, 1, GLASS);  R(336, 3, 1, 6, GLASS);
    R(2, 348, 9, 2, DARK3);  R(2, 341, 2, 9, DARK3);
    R(3, 349, 6, 1, GLASS);  R(3, 343, 1, 6, GLASS);
    R(329, 348, 9, 2, DARK3); R(336, 341, 2, 9, DARK3);
    R(331, 349, 6, 1, GLASS); R(336, 343, 1, 6, GLASS);

    // 5d) 底部散热孔
    for (let x = 40; x < 300; x += 7) R(x, 344, 4, 6, DARK1);

    // 6) 上沿观察孔 (纯装饰, 视线跟随鼠标)
    drawPod(POD1.x, POD1.y, S.e1.x, S.e1.y, bp);
    drawPod(POD2.x, POD2.y, S.e2.x, S.e2.y, bp);

    // 7) 螺丝
    [[14, 14], [323, 14], [14, 343], [323, 343]].forEach(s => {
      R(s[0], s[1], 3, 3, GLASS);
      R(s[0] + 1, s[1] + 1, 1, 1, DARK1);
    });
  }

  // ---------- 交互 (纯装饰, 不驱动游戏) ----------
  function toLocal(e){
    const r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
  }
  const hit = (p, x, y, r) => Math.hypot(p.x - x, p.y - y) <= r;
  const inRect = (p, q) => p.x >= q.x && p.x <= q.x + q.w && p.y >= q.y && p.y <= q.y + q.h;

  function setStick(dx, dy){
    const lim = 12, dead = 2;                      // 行程 / 中心死区
    const m = Math.hypot(dx, dy);
    if (m < dead){ S.tgt.x = 0; S.tgt.y = 0; return; }
    const k = Math.min(1, m / lim);                // 推量 0~1, 推满才贴边
    S.tgt.x = dx / m * k;
    S.tgt.y = dy / m * k;
  }

  cv.addEventListener('pointerdown', e => {
    const p = toLocal(e);
    if (hit(p, JX, JY, JR + 10)){
      S.drag = true;
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      setStick(p.x - JX, p.y - JY);
      e.preventDefault();
      return;
    }
    let changed = false;
    BTNS.forEach((b, i) => {
      if (hit(p, b.x, b.y, b.r + 5)){ M.btn[i] = S.btn[i] = true; changed = true; e.preventDefault(); }
    });
    if (inRect(p, START))  { M.start = S.start = true; changed = true; e.preventDefault(); }
    if (inRect(p, SELECT)) { M.sel = S.sel = true; changed = true; e.preventDefault(); }
    if (changed) paint();
  });

  cv.addEventListener('pointermove', e => {
    if (!S.drag) return;
    const p = toLocal(e);
    setStick(p.x - JX, p.y - JY);
  });

  function release(){
    S.drag = false;
    M.btn = [false, false, false, false];
    M.start = M.sel = false;
    S.btn = [false, false, false, false];
    S.start = S.sel = false;
    paint();
  }
  cv.addEventListener('pointerup', release);
  cv.addEventListener('pointercancel', release);
  cv.addEventListener('pointerleave', release);

  // 键盘联动: 按 WASD / 方向键 摇杆跟着动, 空格等点亮对应按钮 (仅视觉)
  function readKeys(){
    const has = (typeof keys !== 'undefined');
    const g = a => has && a.some(k => keys[k]);
    if (!S.drag){
      const L = g(['a', 'A', 'ArrowLeft']), Rt = g(['d', 'D', 'ArrowRight']);
      const U = g(['w', 'W', 'ArrowUp']),   Dn = g(['s', 'S', 'ArrowDown']);
      S.tgt.x = (Rt ? 1 : 0) - (L ? 1 : 0);
      S.tgt.y = (Dn ? 1 : 0) - (U ? 1 : 0);
    }
    BTNS.forEach((b, i) => { S.btn[i] = M.btn[i] || g(b.keys); });
    S.start = M.start || g(['Enter']);
    S.sel   = M.sel   || g(['Shift']);
  }

  // 上沿观察孔的视线跟随 (window 级, 鼠标移出画布也能看过去)
  window.addEventListener('pointermove', e => {
    const r = cv.getBoundingClientRect();
    if (!r.width) return;
    mx = (e.clientX - r.left) / r.width * W;
    my = (e.clientY - r.top) / r.height * H;
  }, { passive: true });

  // 两只眼用不同跟随系数, 避免机械同步
  function updEyes(){
    [[POD1, S.e1, 0.17], [POD2, S.e2, 0.10]].forEach(([p, e, sp]) => {
      const dx = mx - (p.x + 11), dy = my - (p.y + 16), m = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, m / 40) * 2.4;          // 视线偏移上限 2.4px
      e.x += (dx / m * k - e.x) * sp;
      e.y += (dy / m * k - e.y) * sp;
    });
  }

  let lastSig = '';
  // 眨眼: 两眼共用一个计时器, 同步闭合; bp 0=全睁 1=全闭
  let blinkLeft = 0, bp = 0, blinkT0 = performance.now();
  let nextBlink = blinkT0 + 2800 + Math.random() * 2600;
  function updBlink(){
    const tn = performance.now(), dt = tn - blinkT0;
    blinkT0 = tn;
    if (blinkLeft > 0) blinkLeft -= dt;
    else if (tn > nextBlink){ blinkLeft = 190; nextBlink = tn + 3400 + Math.random() * 4200; }
    if (blinkLeft > 0){
      const p = 1 - blinkLeft / 190;              // 0 → 1
      bp = p < 0.5 ? p * 2 : (1 - p) * 2;         // 0 → 1 → 0
    } else bp = 0;
  }
  function tick(){
    readKeys();
    updEyes();
    updBlink();
    const sp = S.drag ? 0.55 : 0.26;
    S.js.x += (S.tgt.x - S.js.x) * sp;
    S.js.y += (S.tgt.y - S.js.y) * sp;
    if (Math.abs(S.tgt.x - S.js.x) < 0.008) S.js.x = S.tgt.x;
    if (Math.abs(S.tgt.y - S.js.y) < 0.008) S.js.y = S.tgt.y;

    const sig = S.js.x.toFixed(2) + ',' + S.js.y.toFixed(2) + '|' +
                S.btn.map(v => v ? 1 : 0).join('') + (S.start ? 1 : 0) + (S.sel ? 1 : 0) + (S.drag ? 1 : 0) + '|' +
                S.e1.x.toFixed(1) + ',' + S.e1.y.toFixed(1) + ',' + S.e2.x.toFixed(1) + ',' + S.e2.y.toFixed(1) + '|' +
                bp.toFixed(2);
    if (sig !== lastSig){ lastSig = sig; paint(); }
    requestAnimationFrame(tick);
  }

  window.__paintPad = paint;      // 调试钩子: 外部可强制重绘一帧
  window.__stickDebug = (x, y) => { S.js.x = S.tgt.x = x; S.js.y = S.tgt.y = y; S.drag = (x || y) ? true : false; paint(); };
  window.__blinkDebug = (v) => { bp = typeof v === 'number' ? v : (v ? 1 : 0); paint(); };
  window.__eyeDebug = (x, y) => {           // 调试钩子: 直接把视线对准逻辑坐标 (x,y)
    mx = x; my = y;
    [[POD1, S.e1], [POD2, S.e2]].forEach(([p, e]) => {
      const dx = x - (p.x + 11), dy = y - (p.y + 16), m = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, m / 40) * 2.4;
      e.x = dx / m * k; e.y = dy / m * k;
    });
    paint();
  };
  paint();
  requestAnimationFrame(tick);
})();
