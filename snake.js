"use strict";
/* ============================================================
 * SNAKE —— FC 街机风格贪吃蛇（多游戏集锦的第二款）
 * 方向键 / WASD 转向 · ESC 二次确认退出 · 吃果加速
 * ============================================================ */
(function(){
  const CELL = 20, COLS = 20, ROWS = 20;
  const STEP_DUR = 0.145;                                  // 每格 145ms, 全局固定
  const AX = 16 + Math.floor((416 - COLS * CELL) / 2);   // 竞技场左上角 (24,24)
  const AY = 16 + Math.floor((416 - ROWS * CELL) / 2);

  const S = {
    active:false, over:false, paused:false,
    snake:[], prev:[], dir:{c:1,r:0}, queue:[],
    food:{c:0,r:0}, grow:0,
    score:0, hi:0, prevHi:0, step:0, stepDur:STEP_DUR, t:0, animT:0, overT:0,
    count:0,            // 开局倒数, 大于 0 时蛇不动
    fx:null,            // 吃到果子的扩散圈 {c,r,t}
  };

  // ---------- 音效 ----------
  let acx = null;
  function beep(freq, dur, type, vol, slideTo){
    try{
      if (!acx) acx = new (window.AudioContext || window.webkitAudioContext)();
      if (acx.state === 'suspended') acx.resume();
      const t = acx.currentTime;
      const o = acx.createOscillator(), g = acx.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.08, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(acx.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (_){}
  }

  // ---------- 存档 ----------
  function loadHi(){
    try{ S.hi = parseInt(localStorage.getItem('snake_hi') || '0', 10) || 0; } catch (_){ S.hi = 0; }
  }
  function saveHi(){ try{ localStorage.setItem('snake_hi', String(S.hi)); } catch (_){} }

  // ---------- 初始化 ----------
  function reset(){
    S.snake = [{c:6,r:10},{c:5,r:10},{c:4,r:10}];
    S.prev = S.snake.map(p => ({c:p.c, r:p.r}));
    S.dir = {c:1,r:0};
    S.queue = [];
    S.grow = 0;
    S.score = 0;
    S.step = 0;
    S.stepDur = STEP_DUR;          // 恒定节奏: 难度来自蛇变长后的走位, 不靠提速逼手速
    S.t = 0;
    S.over = false;
    S.overT = 0;
    S.paused = false;
    S.count = 2.4;                 // 3-2-1 倒数, 别让人一进来就撞墙
    S.animT = 0;
    S.fx = null;
    S.prevHi = S.hi;               // 结算页拿它判断"真·新纪录"(S.hi 会被本局覆盖)
    placeFood();
  }

  function placeFood(){
    const taken = new Set(S.snake.map(p => p.c + ',' + p.r));
    const free = [];
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++)
        if (!taken.has(c + ',' + r)) free.push({c, r});
    S.food = free.length ? free[Math.floor(Math.random() * free.length)] : {c:0, r:0};
  }

  // ---------- 输入 ----------
  function key(k){
    if (k === 'Escape'){
      if (S.paused){ S.paused = false; }
      else if (S.over){ quit(); }
      else { S.paused = true; }
      return;
    }
    if (S.paused){
      if (k === 'Enter') quit();
      else if (k === 'Backspace') S.paused = false;
      return;
    }
    if (S.over){
      if (k === 'Enter'){ reset(); S.over = false; }   // 再来一局
      else if (k === 'Backspace' || k === 'q' || k === 'Q') quit();
      return;
    }
    const d = dirFromKey(k);
    if (!d) return;
    pushDir(d);
  }

  /* 转向入队: 不能 180 度掉头(跟最后一个待执行方向比), 同向不重复,
     队列留 3 格, 高速段连续两次转向不会吃键 */
  function pushDir(d){
    if (!d) return;
    const lastDir = S.queue.length ? S.queue[S.queue.length - 1] : S.dir;
    if (d.c === -lastDir.c && d.r === -lastDir.r) return;
    if (d.c === lastDir.c && d.r === lastDir.r) return;
    if (S.queue.length < 3) S.queue.push(d);
  }

  function dirFromKey(k){
    if (k === 'ArrowUp' || k === 'w' || k === 'W') return {c:0, r:-1};
    if (k === 'ArrowDown' || k === 's' || k === 'S') return {c:0, r:1};
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') return {c:-1, r:0};
    if (k === 'ArrowRight' || k === 'd' || k === 'D') return {c:1, r:0};
    return null;
  }

  function quit(){
    S.active = false;
    S.paused = false;
    if (window.ARCADE) window.ARCADE.back();
  }

  // ---------- 步进 ----------
  function advance(){
    if (S.queue.length) S.dir = S.queue.shift();
    S.prev = S.snake.map(p => ({c:p.c, r:p.r}));
    const head = S.snake[0];
    const nh = {c:head.c + S.dir.c, r:head.r + S.dir.r};

    // 撞墙
    if (nh.c < 0 || nh.c >= COLS || nh.r < 0 || nh.r >= ROWS){ die(); return; }
    // 撞自己（尾巴那节下一步会挪走，若不在生长则可以踩）
    const lim = S.grow > 0 ? S.snake.length : S.snake.length - 1;
    for (let i = 0; i < lim; i++)
      if (S.snake[i].c === nh.c && S.snake[i].r === nh.r){ die(); return; }

    S.snake.unshift(nh);
    if (S.grow > 0) S.grow--;
    else S.snake.pop();

    // 吃到果子
    if (nh.c === S.food.c && nh.r === S.food.r){
      S.grow += 1;
      S.score += 10;
      S.fx = {c:nh.c, r:nh.r, t:0.34};
      beep(880, 0.06, 'square', 0.10, 1480);
      if (S.score > S.hi){ S.hi = S.score; saveHi(); }
      placeFood();
    }
  }

  function die(){
    S.over = true;
    S.overT = 0;
    beep(420, 0.10, 'square', 0.10, 300);
    setTimeout(() => beep(300, 0.16, 'square', 0.10, 120), 90);
    setTimeout(() => beep(190, 0.30, 'sawtooth', 0.09, 70), 200);
    if (S.score > S.hi){ S.hi = S.score; saveHi(); }
  }

  // ---------- 绘制 ----------
  const A = () => window.ARCADE;

  function px(x, y, w, h, col){
    const oc = A().oc;
    oc.fillStyle = col;
    oc.fillRect(x, y, w, h);
  }

  /* 棋盘是纯静态的, 原来每帧重画 400 格 + 草叶(约 1900 次 fillRect);
     缓存到离屏 canvas, 之后每帧只 drawImage 一次 */
  let boardCv = null;

  function drawBoardTo(g, PAL, W, H){
    g.fillStyle = PAL[0];
    g.fillRect(0, 0, W, H);

    // 场外暗纹
    g.fillStyle = '#050608';
    g.fillRect(AX - 4, AY - 4, COLS * CELL + 8, ROWS * CELL + 8);

    // 草地: 深浅棋盘铺底 + 每格确定性散布的草叶
    for (let r = 0; r < ROWS; r++){
      for (let c = 0; c < COLS; c++){
        const x = AX + c * CELL, y = AY + r * CELL;
        g.fillStyle = (r + c) % 2 === 0 ? '#1d5a2b' : '#1c5728';
        g.fillRect(x, y, CELL, CELL);
        const h = (c * 73856093) ^ (r * 19349663);          // 固定伪随机, 每帧一致不闪
        const n = ((h >>> 3) & 3) === 0 ? 0 : 1 + ((h >>> 15) & 1);   // 约四分之一的格子留空, 散布更自然
        for (let i = 0; i < n; i++){
          const sh = (h >>> (i * 5)) | 0;
          const gx = x + 3 + (sh % (CELL - 7));
          const gy = y + 4 + ((sh >>> 4) % (CELL - 9));
          g.fillStyle = '#2b7338';
          g.fillRect(gx, gy, 1, 3);                         // 主叶
          g.fillRect(gx + 2, gy + 1, 1, 2);                 // 侧叶
          g.fillStyle = '#3a8d48';
          g.fillRect(gx, gy - 1, 1, 1);                     // 叶尖
        }
      }
    }
    // 四边内收暗影, 草地向边框沉下去
    g.fillStyle = 'rgba(4,20,10,.55)';
    g.fillRect(AX, AY, COLS * CELL, 3);
    g.fillRect(AX, AY + ROWS * CELL - 3, COLS * CELL, 3);
    g.fillRect(AX, AY, 3, ROWS * CELL);
    g.fillRect(AX + COLS * CELL - 3, AY, 3, ROWS * CELL);

    // 霓虹边框
    const bx = AX - 4, by = AY - 4, bw = COLS * CELL + 8, bh = ROWS * CELL + 8;
    g.fillStyle = '#123a52'; g.fillRect(bx, by, bw, 2); g.fillRect(bx, by + bh - 2, bw, 2);
    g.fillRect(bx, by, 2, bh); g.fillRect(bx + bw - 2, by, 2, bh);
    g.fillStyle = '#2ea8d8';
    g.fillRect(bx, by, bw, 1); g.fillRect(bx, by + bh - 1, bw, 1);
    g.fillRect(bx, by, 1, bh); g.fillRect(bx + bw - 1, by, 1, bh);
    // 四角亮块
    const corner = (x, y) => { g.fillStyle = '#5ce0ff'; g.fillRect(x, y, 6, 3); g.fillRect(x, y, 3, 6); };
    corner(bx, by); corner(bx + bw - 6, by);
    corner(bx, by + bh - 3); corner(bx + bw - 6, by + bh - 3);
  }

  function drawBoard(){
    const A2 = A();
    if (!A2) return;
    if (!boardCv || boardCv.width !== A2.OX || boardCv.height !== A2.OY){
      boardCv = document.createElement('canvas');
      boardCv.width = A2.OX; boardCv.height = A2.OY;
      const g = boardCv.getContext('2d');
      drawBoardTo(g, A2.PAL, A2.OX, A2.OY);
    }
    A2.oc.drawImage(boardCv, 0, 0);
  }

  function segPos(p){
    return { x: AX + p.c * CELL, y: AY + p.r * CELL };
  }

  function drawSnake(prog){
    const { oc, PAL } = A();
    for (let i = S.snake.length - 1; i >= 0; i--){
      const cur = segPos(S.snake[i]);
      const pv = S.prev[i] || S.snake[i];
      const pvp = segPos(pv);
      const x = Math.round(pvp.x + (cur.x - pvp.x) * prog);
      const y = Math.round(pvp.y + (cur.y - pvp.y) * prog);
      const head = i === 0;
      const inset = head ? 1 : 2;
      const w = CELL - inset * 2;

      // 身体: 深绿底 + 亮绿面
      px(x + inset, y + inset, w, w, head ? '#5ef06a' : PAL[13]);
      px(x + inset, y + inset, w, 2, head ? '#b6ffbc' : '#8ef094');
      px(x + inset, y + inset + w - 2, w, 2, head ? '#2ea63a' : PAL[12]);
      if (!head){
        // 身体鳞片暗点
        px(x + inset + 3, y + inset + w - 6, 2, 2, '#1f8a2a');
      }
    }
    // 头: 眼睛看向方向
    const h0 = S.snake[0];
    if (h0){
      const cur = segPos(h0);
      const pv = segPos(S.prev[0] || h0);
      const hx = Math.round(pv.x + (cur.x - pv.x) * prog);
      const hy = Math.round(pv.y + (cur.y - pv.y) * prog);
      const d = S.dir;
      let e1x, e1y, e2x, e2y;
      if (d.r !== 0){
        const yy = hy + (d.r > 0 ? 13 : 4);
        e1x = hx + 4; e1y = yy; e2x = hx + 12; e2y = yy;
      } else {
        const xx = hx + (d.c > 0 ? 13 : 4);
        e1x = xx; e1y = hy + 4; e2x = xx; e2y = hy + 12;
      }
      px(e1x, e1y, 3, 3, '#04120a'); px(e2x, e2y, 3, 3, '#04120a');
      px(e1x + (d.c > 0 ? 1 : 0), e1y, 1, 1, '#f0fff0');
      px(e2x + (d.c > 0 ? 1 : 0), e2y, 1, 1, '#f0fff0');
      // 舌头: 从朝向的那一侧伸出, 前端分两叉, 四个方向都跟头转
      if (Math.floor(S.animT * 2) % 3 === 0){
        const TL = '#ff3d7f';
        const mx0 = hx + Math.floor(CELL / 2), my0 = hy + Math.floor(CELL / 2);
        if (d.c > 0){
          px(hx + CELL - 1, my0 - 1, 3, 2, TL);
          px(hx + CELL + 2, my0 - 3, 2, 2, TL);
          px(hx + CELL + 2, my0 + 1, 2, 2, TL);
        } else if (d.c < 0){
          px(hx - 2, my0 - 1, 3, 2, TL);
          px(hx - 4, my0 - 3, 2, 2, TL);
          px(hx - 4, my0 + 1, 2, 2, TL);
        } else if (d.r > 0){
          px(mx0 - 1, hy + CELL - 1, 2, 3, TL);
          px(mx0 - 3, hy + CELL + 2, 2, 2, TL);
          px(mx0 + 1, hy + CELL + 2, 2, 2, TL);
        } else {
          px(mx0 - 1, hy - 2, 2, 3, TL);
          px(mx0 - 3, hy - 4, 2, 2, TL);
          px(mx0 + 1, hy - 4, 2, 2, TL);
        }
      }
    }
  }

  function drawFood(){
    const { PAL } = A();
    const p = segPos(S.food);
    const blink = Math.floor(S.animT * 6) % 2 === 0;
    const s = blink ? 2 : 3;
    px(p.x + s, p.y + s, CELL - s * 2, CELL - s * 2, PAL[8]);
    px(p.x + s + 1, p.y + s + 1, CELL - s * 2 - 2, 2, '#ff8a7a');
    px(p.x + s, p.y + s + CELL - s * 2 - 3, CELL - s * 2, 2, '#8a1a10');
    px(p.x + CELL / 2 - 2, p.y - 1, 2, 3, '#2ea63a');   // 小梗
  }

  /* 吃到果子的反馈: 外扩一圈方框 + "+10" 跳字, 之前只留了倒计时变量没画 */
  function drawFx(){
    if (!S.fx) return;
    const { oc } = A();
    const p = segPos(S.fx);
    const k = 1 - S.fx.t / 0.34;                     // 0 → 1 扩散
    const pad = Math.round(2 + k * 9);
    const a = Math.max(0, 1 - k);
    oc.globalAlpha = a;
    oc.strokeStyle = '#f8d848'; oc.lineWidth = 2;    // 黄色才压得住绿草地
    oc.strokeRect(p.x - pad + 0.5, p.y - pad + 0.5, CELL + pad * 2 - 1, CELL + pad * 2 - 1);
    oc.globalAlpha = 1;
    const A2 = A();
    A2.drawText(oc, '+10', p.x + CELL / 2 - 18, p.y - 16 - Math.round(k * 10), 2, 10, 'left');
  }

  function drawPanel(){
    const { PAL, drawText } = A();
    const X = 452;
    px(X, 24, 62, 380, '#080a0e');
    px(X, 24, 1, 380, '#1e2430');

    drawText(A().oc, 'SNAKE', X + 2, 34, 2, 10, 'left');

    drawText(A().oc, 'SCORE', X + 2, 76, 2, 2, 'left');
    drawText(A().oc, String(S.score).padStart(5, '0'), X + 2, 92, 2, 10, 'left');

    drawText(A().oc, 'HI', X + 2, 124, 2, 2, 'left');
    drawText(A().oc, String(S.hi).padStart(5, '0'), X + 2, 140, 2, 9, 'left');

    drawText(A().oc, 'LEN', X + 2, 172, 2, 2, 'left');
    drawText(A().oc, String(S.snake.length), X + 2, 188, 2, 4, 'left');

    /* 速度固定了, 这里改成显示棋盘占用率: 蛇越长越挤, 越需要提前规划出路 */
    const pct = Math.min(100, Math.round(S.snake.length / (COLS * ROWS) * 100));
    drawText(A().oc, 'FILL', X + 2, 220, 2, 2, 'left');
    drawText(A().oc, pct + '%', X + 2, 236, 2, pct >= 40 ? 9 : 10, 'left');
    for (let i = 0; i < 5; i++){
      const on = pct >= (i + 1) * 20;
      px(X + 2, 258 + i * 6, on ? 44 : 14, 4, on ? (i >= 3 ? '#f8a028' : '#44c844') : '#1e2430');
    }

    drawText(A().oc, 'ESC', X + 2, 316, 2, 2, 'left');
    drawText(A().oc, 'MENU', X + 2, 330, 2, 2, 'left');
  }

  function drawOverlay(){
    const { oc, PAL, drawText, OX, OY } = A();
    if (S.count > 0 && !S.paused && !S.over){
      const n = String(Math.ceil(S.count));
      /* drawText 的 center 是按整块画布(含右侧面板)对中的, 倒数没有压暗层,
         直接画会偏到右边, 这里临时平移半个面板宽, 让它落在竞技场正中 */
      const midOff = AX + COLS * CELL / 2 - OX / 2;
      oc.save();
      oc.translate(midOff, 0);
      drawText(oc, 'READY', 0, 150, 3, 10, 'center');
      drawText(oc, n, 0, 190, 8, 4, 'center');
      oc.restore();
      return;
    }
    if (S.paused){
      oc.globalAlpha = 0.82; oc.fillStyle = PAL[0]; oc.fillRect(0, 0, OX, OY); oc.globalAlpha = 1;
      drawText(oc, 'PAUSED', 0, 180, 4, 10, 'center');
      drawText(oc, 'ESC - RESUME', 0, 240, 2, 4, 'center');
      drawText(oc, 'ENTER - QUIT', 0, 264, 2, 2, 'center');
      return;
    }
    if (S.over){
      oc.globalAlpha = 0.86; oc.fillStyle = PAL[0]; oc.fillRect(0, 0, OX, OY); oc.globalAlpha = 1;
      drawText(oc, 'GAME OVER', 0, 160, 4, 8, 'center');
      drawText(oc, 'SCORE ' + String(S.score).padStart(5, '0'), 0, 216, 2, 4, 'center');
      if (S.score > S.prevHi && S.score > 0) drawText(oc, 'NEW RECORD!', 0, 240, 2, 10, 'center');
      drawText(oc, 'LEN ' + S.snake.length, 0, 256, 1, 2, 'center');
      const blink = Math.floor(S.overT * 3) % 2 === 0;
      if (blink) drawText(oc, 'ENTER - RETRY', 0, 280, 2, 10, 'center');
      drawText(oc, 'ESC - MENU', 0, 306, 2, 2, 'center');
    }
  }

  // ---------- 每帧 ----------
  function tick(dt){
    if (!S.active) return;
    if (!S.paused && !S.over){
      S.t += dt;
      S.animT += dt;                 // 只在真正跑的时候走, 暂停后信子/果子不再闪
      if (S.count > 0){
        S.count = Math.max(0, S.count - dt);
      } else {
        S.step += dt;
        while (S.step >= S.stepDur){
          S.step -= S.stepDur;
          if (!S.over) advance();
        }
      }
    } else {
      S.t += dt;
      if (S.over) S.overT += dt;
    }
    if (S.fx){ S.fx.t -= dt; if (S.fx.t <= 0) S.fx = null; }
  }

  function render(){
    if (!S.active) return;
    const A2 = A();
    if (!A2) return;
    drawBoard();
    drawFood();
    drawSnake(S.paused || S.over || S.count > 0 ? 1 : Math.min(1, S.step / S.stepDur));
    drawFx();
    drawPanel();
    drawOverlay();
    A2.blit();
  }

  // ---------- 触控 (手机没有方向键, 用划动转向 / 轻点暂停) ----------
  let touch = null;

  function onPointerDown(e){
    if (!S.active) return;
    touch = {x:e.clientX, y:e.clientY};
  }
  function onPointerUp(e){
    if (!S.active || !touch) return;
    const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
    touch = null;
    const adx = Math.abs(dx), ady = Math.abs(dy);
    if (Math.max(adx, ady) < 16){            // 轻点: 暂停/继续, 结束时重开
      if (S.over){ reset(); return; }
      S.paused = !S.paused;
      return;
    }
    if (S.paused || S.over) return;
    pushDir(adx > ady ? {c: dx > 0 ? 1 : -1, r: 0} : {c: 0, r: dy > 0 ? 1 : -1});
  }
  function onVis(){
    if (document.hidden && S.active && !S.over && !S.paused) S.paused = true;
  }
  /* #game 是 pointer-events:none, 指针事件全都落在上层的 #frame 机台上,
     所以触控必须绑 #frame(拿不到再退回画布) */
  function touchTarget(){
    return document.getElementById('frame') || (A() && A().cv);
  }
  function bindInput(){
    const el = touchTarget();
    if (el){
      el.style.touchAction = 'none';        // 手机上划动不要顺带滚页面
      el.addEventListener('pointerdown', onPointerDown);
      el.addEventListener('pointerup', onPointerUp);
    }
    document.addEventListener('visibilitychange', onVis);
  }
  function unbindInput(){
    const el = touchTarget();
    if (el){
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointerup', onPointerUp);
    }
    document.removeEventListener('visibilitychange', onVis);
  }

  // ---------- 对外 ----------
  window.SNAKE = {
    get active(){ return S.active; },
    start(){
      if (!A()) return;
      loadHi();
      reset();
      S.active = true;
      S.t = 0;
      bindInput();
    },
    key(k){ key(k); },
    tick(dt){ tick(dt); },
    render(){ render(); },
    debug(){ return { len:S.snake.length, score:S.score, over:S.over, paused:S.paused,
                      head:S.snake[0], food:S.food, dur:S.stepDur, count:S.count }; },
  };

  // ---------- 注册到街机 ----------
  window.ARCADE.register({
    id: 'snake',
    name: 'SNAKE',
    tag: 'PUZZLE',
    enter(){ window.SNAKE.start(); },
    leave(){ S.active = false; unbindInput(); },
    update(dt){ tick(dt); },
    draw(){ render(); },
    key(e){ key(e.key); },
    keyup(){},
  });
})();
