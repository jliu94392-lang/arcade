# 街机合集 · 坦克 1v1 联机版

FC 风格街机合集（坦克大战 / 贪吃蛇），带一个 Node 实时服务，支持 **坦克 1v1 网络对战**：
一个进程同时托管静态页面和 WebSocket，浏览器打开就能玩，PC 键盘（WASD/方向键 + 空格开火）。

---

## 本地跑

```bash
cd server
npm install
node index.js
```

打开 http://127.0.0.1:8732/index.html

## 玩法

1. 街机主选单选 `TANK BATTLE`
2. 标题菜单选 `ONLINE 1V1`
3. `CREATE ROOM` 拿 4 位房间码，或 `JOIN ROOM` 输码加入
4. 两人到齐自动开局

规则：13×13 严格 180° 旋转对称地图，各守一个基地，各 3 条命。
**基地被炸立即结束**（不等命耗完）。掉线保留 10 秒，超时判负。

---

## 部署到 Render（免费，可分享链接）

仓库已经带好 `render.yaml`，走 Blueprint 流程最省事。

1. 把整个项目推到 GitHub（公开仓库即可）
2. 打开 https://dashboard.render.com/blueprints ，点 **New Blueprint Instance**
3. 选这个仓库 → Render 自动读到 `render.yaml` → 点 **Apply**
4. 等 1–2 分钟构建，拿到 `https://xxx.onrender.com`
5. 把链接发给朋友，两人各开一个窗口，一个创建房间一个输码加入

注意：

- 免费实例 15 分钟无请求会休眠，第一个人打开时冷启动要等 30–50 秒，之后正常
- 构建目录是 `server/`，静态文件在仓库根，服务用 `..` 指回去，不要拆分目录结构
- 端口读环境变量 `PORT`，Render 会自动注入

## 文件结构

```
index.html        机台外壳 + 三个游戏脚本引用
arcade.js         机台外壳、街机选单、渲染管线
tank.js           坦克大战 + NET 联机模块（客户端）
snake.js          贪吃蛇
server/index.js   静态服务 + WebSocket + 房间管理 + 30Hz tick
server/sim.js     服务器权威模拟（同构纯逻辑）
render.yaml       Render 部署描述
```