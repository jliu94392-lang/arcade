/* ============================================================
 * i18n —— 界面文案中英对照
 * 用法: drawText 内部会自动过一遍 T(), 所以各处调用不用改。
 * 语言状态由 ARCADE.lang 持有, 这里只读不写。
 * ============================================================ */
(function(){
  'use strict';

  // 整串精确匹配 (key 一律大写, 查表前会 toUpperCase)
  const ZH = {
    'ARCADE': '街机',
    'GAME  SELECT': '选择游戏',
    '1 CREDIT  -  FREE PLAY': '1 币  -  免费玩',
    'UP/DOWN + ENTER': '上下 + 回车',
    'UP/DOWN + ENTER · ESC = BACK': '上下 + 回车 · ESC 返回',
    'UP/DOWN OR W/S TO SELECT': '上下或 W/S 选择',
    'ENTER TO SELECT': '回车选择',
    'ENTER TO START': '回车开始',
    'PRESS ENTER': '按回车',
    'ESC = BACK': 'ESC 返回',
    'ESC = CANCEL': 'ESC 取消',
    'ESC = NO': 'ESC 否',
    'ENTER = YES': '回车 = 是',
    'ENTER = YES   ESC = NO': '回车 = 是    ESC = 否',
    'ENTER - QUIT': '回车  退出',
    'ENTER - RETRY': '回车  重试',
    'ENTER = NEXT HAND   ESC = MENU': '回车 下一手    ESC 菜单',
    'ENTER = START NEXT HAND': '回车 开始下一手',
    'ENTER = WAIT FOR HOST': '回车 等房主开局',
    'ENTER ROOM CODE': '输入房间码',
    'QUIT TO MENU?': '退出到主菜单?',

    /* --- 坦克 --- */
    'TANK': '坦克',
    'BATTLE': '大战',
    '1P GAME': '单机游戏',
    '2P BATTLE': '双人对战',
    'ONLINE 1V1': '联机对战',
    'ESC - LIST': 'ESC 列表',
    'M - MUSIC OFF': 'M 音乐 关',
    'M - MUSIC ON': 'M 音乐 开',
    'FC STYLE 1990': '1990 红白机风',
    '1 V 1': '1 对 1',
    'ONLINE BATTLE': '联机对战',
    'WAITING FOR PLAYER 2': '等待对手加入',
    'RIVAL DISCONNECTED': '对手已断开',
    'RIVAL WANTS A REMATCH': '对手想再来一局',
    'CONNECTING': '连接中',
    'WAIT SERVER': '等待服务器',
    'TELL THIS CODE TO YOUR RIVAL': '把这个码告诉对手',
    'TYPE 4 DIGITS + ENTER': '输入 4 位数字 + 回车',
    'TYPE 4 DIGITS + ENTER · ESC = BACK': '输入 4 位数字 + 回车 · ESC 返回',
    'GAME OVER': '游戏结束',
    'STAGE CLEAR': '过关',
    'STAGE': '关卡',
    'ENEMY': '敌军',
    'SCORE': '分数',
    'BONUS': '奖励',
    'P1 WIN': '玩家1 胜',
    'P2 WIN': '玩家2 胜',
    'REMAINING TANKS:': '剩余坦克:',
    'PAUSED': '暂停',
    'READY': '准备',
    'ESC - RESUME': 'ESC  继续',
    'ESC - MENU': 'ESC  菜单',
    'YOU WIN': '你赢了',
    'YOU LOSE': '你输了',
    'DRAW': '平局',
    'NEW RECORD!': '新纪录!',
    'ERROR': '错误',

    /* --- 贪吃蛇 --- */
    'SNAKE': '贪吃蛇',

    /* --- 扑克 --- */
    'TEXAS HOLD\'EM': '德州扑克',
    'POKER ONLINE': '扑克联机',
    'HOW TO PLAY': '玩法说明',
    'SINGLE VS 3 CPU': '单机 对 3 电脑',
    'ONLINE 2-4P': '联机 2-4 人',
    'AI LEVEL': '电脑强度',
    'PAIR': '一对',
    'SHOWDOWN': '摊牌',
    'YOU': '你',
    'CANNOT CONNECT': '无法连接',
    'RECONNECTING...': '重连中...',
    'CONNECTION ERROR': '连接错误',
    'DEALING...': '发牌中...',
    'A/D SIZE - UP/DN PICK - ENTER': 'A/D 调额  上下 选择  回车 确认',
    '1/2 POT': '1/2 底池',
    'POT': '底池',
    'L = LEAVE ROOM   ESC = BACK': 'L 离开房间   ESC 返回',
    'ESC = LEAVE ROOM': 'ESC 离开房间',
    'LEAVE ROOM?': '离开房间?',
    'NEED 2 PLAYERS': '至少需要 2 人',
    'IN PROGRESS': '牌局已开始, 无法加入',
    'NO SUCH ROOM': '房间不存在',
    'ROOM FULL': '房间已满',
    'ROOM GONE': '房间已关闭',
    'SEAT GONE': '座位已失效',
    'PRESS ENTER TO START': '按回车开始',
    'HOST WILL START · ESC = LEAVE': '房主开局 · ESC 离开',
    'CREATE ROOM': '创建房间',
    'JOIN ROOM': '加入房间',
    'ROOM CODE': '房间码',
    'SHARE THE CODE': '把房间码告诉对方',
    'ENTER ROOM CODE': '输入房间码',
    'WAITING FOR MORE PLAYERS': '等待更多玩家',
    'WAITING HOST': '等待房主开局',
    'THINKING': '思考中',
    'AUTO-PLAY': '超时托管',
    'CONNECTION LOST': '连接已断开',
    'NEW HOST': '新主机',
    'DEALING': '发牌中',
    'PREFLOP': '翻牌前',
    'FLOP': '翻牌',
    'TURN': '转牌',
    'RIVER': '河牌',
    'FOLD': '弃牌',
    'CHECK': '过牌',
    'CALL': '跟注',
    'RAISE': '加注',
    'ALL IN': '全下',
    'FOLDS': '弃牌',
    'CHECKS': '过牌',
    'CALLS': '跟注',
    'RAISES': '加注',
    'FOLDED': '已弃牌',
    'OFFLINE': '掉线',
    'AUTO': '托管',
    'WINNER': '赢家',
    'SPLIT POT': '平分底池',
    'HAND OVER': '本手结束',
    'HOLE': '底牌',
    'YOUR TURN': '轮到你',
    'HAND ENDS': '本手结束',
    'NEED 2 PLAYERS': '至少需要 2 人',
    'ROOM FULL': '房间已满',
    'NO SUCH ROOM': '房间不存在',
    'IN PROGRESS': '对局进行中',
    'FOLD WIN': '对手弃牌',
    'HIGH CARD': '高牌',
    'ONE PAIR': '一对',
    'TWO PAIR': '两对',
    'TRIPS': '三条',
    'STRAIGHT': '顺子',
    'FLUSH': '同花',
    'FULL HOUSE': '葫芦',
    'QUADS': '四条',
    'STRAIGHT FLUSH': '同花顺',
    'ROYAL FLUSH': '皇家同花顺',
    'STANDARD': '标准',
    'TIGHT': '保守',
    'LOOSE': '激进',

    /* --- 灯箱 / 通用 --- */
    'TEXAS HOLD EM': '德州扑克',
    'BROKE-REBUY': '破产补码',
    'START': '起始',
    'ROOM': '房间',
    'REMATCH': '再来一局',
    'MAIN MENU': '主菜单',
    'TANK BATTLE': '坦克大战',
    'MENU': '菜单',
    'ACTION': '动作',
    'CARD': '卡牌',
    'PUZZLE': '益智',
  'CHESS': '国际象棋',
  'BOARD': '棋类',
    'PLAYERS': '玩家',
    '(YOU)': '(你)',
    'CONNECTING': '连接中',
    'PLAYER': '玩家',
    'STD': '标准',
    'HARD': '困难',
    'EASY': '简单',
    'NORMAL': '普通',
    'OFF': '关',
    'ON': '开',
    'HI': '最高',
    'LEN': '长度',
    'FILL': '占用',
  };

  // 前缀匹配: 给 "BET 20" 这种 "标签 + 数字" 的拼接串用, 长的排前面
  const PREFIX = [
    ['REMAINING TANKS: ', '剩余坦克 '],
    ['BROKE - REBUY +', '破产补码 +'],
    ['NO-LIMIT ', '无限注 '],
    ['TIME OUT - AUTO ', '超时 · 托管 '],
    ['WAITING P', '等待 P'],
    ['CPU ', '电脑 '],
    ['TELL THIS CODE', '把房间码告诉对手'],
    ['SIDE POTS: ', '边池 '],
    ['MAX BET ', '最大注 '],
    ['MIN RAISE ', '最小加注 '],
    ['RAISE: ', '加注 '],
    ['STAGE ', '关卡 '],
    ['SCORE ', '得分 '],
    ['ROOM ', '房间 '],
    ['POOL ', '底池 '],
    ['BLD ', '盲注 '],
    ['BET ', '下注 '],
    ['CALL ', '跟注 '],
    ['CHECK', '过牌'],
    ['ERR ', '错误 '],
    ['LEN ', '长度 '],
    ['AI: ', '电脑: '],
    ['AI LEVEL: ', '电脑强度: '],
    ['BONUS +', '奖励 +'],
    ['M - MUSIC ', 'M  音乐 '],
    ['P', 'P'],
  ];

  function currentLang(){
    if (window.ARCADE && window.ARCADE.lang) return window.ARCADE.lang;
    try { return localStorage.getItem('arcade.lang') || 'zh'; } catch (e) { return 'zh'; }
  }

  function T(s){
    if (s == null) return s;
    s = String(s);
    if (currentLang() !== 'zh') return s;
    if (!/[A-Za-z]/.test(s)) return s;          // 纯数字/符号/已是中文 → 原样
    const up = s.toUpperCase();
    if (Object.prototype.hasOwnProperty.call(ZH, up)) return ZH[up];
    for (let i = 0; i < PREFIX.length; i++){
      const k = PREFIX[i][0];
      if (k.length > 1 && up.startsWith(k.toUpperCase())){
        /* 剩下的尾巴(如 "AI LEVEL: STD" 的 STD) 再查一次整串表, 查不到就原样接 */
        let tail = s.slice(k.length);
        const tu = tail.toUpperCase();
        if (Object.prototype.hasOwnProperty.call(ZH, tu)) tail = ZH[tu];
        return PREFIX[i][1] + tail;
      }
    }
    return s;
  }

  function hasCJK(s){ return /[\u3400-\u4dbf\u4e00-\u9fff]/.test(String(s)); }

  // 顶部灯箱 / 选单标题用的游戏名
  const GAME_NAME = { tank: '坦克大战', snake: '贪吃蛇', poker: '德州扑克', chess: '国际象棋' };
  function gameTitle(id, fallback){
    if (currentLang() !== 'zh') return fallback || 'ARCADE';
    return GAME_NAME[id] || fallback || '街机';
  }
  function gameTag(id, fallback){
    if (currentLang() !== 'zh') return fallback;
    return ({ tank: '动作', snake: '益智', poker: '卡牌', chess: '棋类' })[id] || fallback;
  }

  window.I18N = { T, hasCJK, currentLang, gameTitle, gameTag, dict: ZH };
})();