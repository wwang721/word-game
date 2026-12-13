# 字海捞谜

一款 2–5 人的中文组词推理游戏。题库含 80 个底字，每个底字配有 12 个组词。每局可选 1、3 或 5 轮，局内底字不重复。

## 开一局

- **好友联机**　房主点「创建房间」，把邀请链接或 8 位房间码发给朋友。其他人用自己的设备加入。两人就能开始，最多五人。请让房主页面保持在前台。
- **同屏游玩**　用浏览器打开 `index.html`，选择「同屏游玩」，按交接画面提示传递设备。同屏模式不联网。
- **刷新恢复**　同一标签页可以刷新。关闭标签页或清除浏览器数据会丢失该页的身份和进度。有人掉线无法继续时，房主可点「退出 → 结束本局，返回房间」再移出该玩家。有人主动离开时，当前对局结束，其他人回到房间。房主退出会解散房间。

## 玩法

1. 每位玩家拿到一个隐字，写两个不同的字与它组词。隐字为「城」时，可以组「城市」和「长城」。猜字时别人只看到「市」和「长」，看不到前后位置。揭晓后可以复盘完整词语。
2. 大家写完后一起看线索，猜其他人的隐字。所有隐字都能分别和同一个底字组词。两人局补两个公共字，三人局补一个。例如「灯、脑、影、话」的共同底字是「电」。
3. 猜对别人的隐字得 2 分，出题人得 1 分。猜中底字得 3 分。每轮可在一个答案旁点亮金钩，答对额外得 2 分。答错或不填不扣分。总分最高者获胜，可并列。
4. 按简体汉字精确匹配。程序只检查提示字格式，组词是否合理由玩家在揭晓时讨论。点「查看所有人的线索和答案」可复盘。

## 部署和联机

静态文件直接放在 GitHub Pages 的 main 分支根目录即可，无构建步骤。浏览器原生 WebSocket 连接 Supabase Realtime Broadcast。若自行部署，请在 `network.js` 顶部替换成自己的 Project URL 和 publishable key。只使用公开密钥，切勿填写 secret 或 service_role。需允许公开频道，无需创建表、执行 SQL 或开启匿名登录。

房主浏览器保存整局状态并判分，适合信任房主的朋友局。房间码取自房主临时公钥的摘要。浏览器用 Web Crypto 为每一对房主和玩家派生密钥，以 AES-GCM 加密对局消息。房间码持有者可以在开局前加入。不要公开分享进行中的房间。页面使用当前标签页的 sessionStorage 支持刷新恢复，未将对局写入数据库。联机请使用 HTTPS 和支持 Web Crypto 的现代浏览器。若项目被暂停，请在 Supabase 控制台恢复后再联机。

- `game.js` 负责发牌、状态转换、按座位裁剪信息和计分。
- `words.js` 是普通脚本，便于直接离线读取。每行首字是底字，其余为可选的双字词。
- `network.js` 负责连接、加密、重连和同步。`ui.js` 负责操作和渲染。
- `index.html`、`style.css` 和三个 SVG 文件构成界面。

如已具备 Node.js 22 或更新版本，可用 `node tests/game.cjs` 离线测试题库和 2–5 人对局。`node tests/room.cjs` 会连接配置的 Supabase 项目，使用临时房间验证双人同步与刷新恢复。

参考 [Supabase Realtime 协议](https://supabase.com/docs/guides/realtime/protocol)、[公开 API 密钥](https://supabase.com/docs/guides/getting-started/api-keys) 与 [GitHub Pages 部署说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。
