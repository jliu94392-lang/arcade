/* 审计: poker.js / tank.js / snake.js 里经过 drawText 的英文字符串, 在中文模式下有多少没被翻译 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');

// 载入 i18n.js(纯浏览器 IIFE, 用假 window 兜住)
const win = {};
new Function('window', 'localStorage', fs.readFileSync(path.join(root, 'i18n.js'), 'utf8'))(win, { getItem: () => 'zh' });
win.ARCADE = { lang: 'zh' };
const T = win.I18N.T;

const files = process.argv.slice(2).length ? process.argv.slice(2) : ['poker.js', 'tank.js', 'snake.js'];
for (const f of files){
  const src = fs.readFileSync(path.join(root, f), 'utf8');
  const re = /['"]([^'"\n]{2,80})['"]/g;
  const seen = new Set();
  const miss = [];
  let m;
  while ((m = re.exec(src))){
    const s = m[1];
    if (!/[A-Za-z]{2}/.test(s)) continue;      // 没字母
    if (/^[\w.\-]+\.[a-z]{2,4}$/.test(s)) continue; // 像文件名
    if (!/^[A-Z0-9][A-Z0-9 :\/\-+·.,=()'!?]*$/.test(s)) continue; // 只留全大写界面串
    if (s.length < 3) continue;
    if (seen.has(s)) continue;
    seen.add(s);
    const out = T(s);
    if (/[A-Za-z]{2}/.test(out) && !/[\u4e00-\u9fff]/.test(out)) miss.push(s);
  }
  console.log('== ' + f + ' 未翻译 ' + miss.length);
  for (const s of miss) console.log('   ' + s);
}