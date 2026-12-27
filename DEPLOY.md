# 免费云端部署指南：GitHub + Vercel + Turso + GitHub Actions

项目已完成**双模架构改造**：
- **本地运行**：不配置环境变量时，自动使用本地 SQLite `data/meridian.db`（完全不影响 `start.bat`）。
- **云端运行**：配置 `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` 后，自动通过官方 Hrana HTTP API 连接 **Turso 免费云端 SQLite**，零 C 依赖，Vercel 与 GitHub Actions 原生兼容。

---

## 第 1 步：创建免费 Turso 云端数据库（约 1 分钟）

1. 打开 https://turso.tech 用 GitHub 登录（免费版无需绑卡）。
2. 新建一个数据库，例如命名为 `meridian-db`，区域选离你较近的节点（如 `Tokyo` / `Singapore`）。
3. 在数据库详情页获取并保存两个值：
   - **`TURSO_DATABASE_URL`**（形如 `libsql://meridian-db-xxx.turso.io`）
   - **`TURSO_AUTH_TOKEN`**（点击 **Create Token** 生成 Read & Write Token）

> 提示：你也可以先把本地 `data/meridian.db` 保持在本地不动，云端会自动初始化 12 张表与基准数据。

---

## 第 2 步：推送代码到 GitHub（建议设为 Private 仓库）

在 `d:\Finance` 目录打开终端执行：

```bash
git init
git add .
git commit -m "feat: Meridian financial terminal with Turso + Vercel + Actions"
git branch -M main
git remote add origin https://github.com/<你的用户名>/<你的仓库名>.git
git push -u origin main
```

> `.gitignore` 已自动排除 `data/`、`.env`、`node_modules/`、`frontend/dist/`，**不会泄露本地数据库或密钥**。

---

## 第 3 步：配置 GitHub Actions 自动采集（免费每 30 分钟运行）

1. 进入你的 GitHub 仓库 → **Settings → Secrets and variables → Actions**。
2. 新建以下 Repository Secrets：
   - `TURSO_DATABASE_URL`：第 1 步拿到的地址
   - `TURSO_AUTH_TOKEN`：第 1 步拿到的 Token
   - `FINNHUB_API_KEY`（可选）：如果注册了 Finnhub 免费 Key，填进去可增强美股官方报价
3. 点击仓库顶部的 **Actions → Meridian Market & News Collector → Run workflow**，手动触发第一次运行。
   - 第一次运行会自动建表、写入基准配置、并立即采集 **Binance + 腾讯财经 + Yahoo + 6 个 RSS 源** 到 Turso！
   - 之后 GitHub Actions 会每 **30 分钟** 自动采集一次，长期积累行情、新闻与情绪数据。

---

## 第 4 步：一键部署到 Vercel（免费永久 HTTPS 域名）

1. 打开 https://vercel.com 用 GitHub 登录 → **Add New → Project** → 导入刚才的仓库。
2. 框架检测保持默认即可（仓库根目录的 `vercel.json` 会自动配置构建前端与 `/api/index.py` 后端）。
3. 在 **Environment Variables** 中添加：
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
   - `FINNHUB_API_KEY`（可选）
   - `DISABLE_BACKGROUND_COLLECTOR` = `1`
4. 点击 **Deploy**，等待 1～2 分钟完成构建即可访问你的专属域名！

---

## 验证清单

部署完成后，打开：
1. `https://<你的域名>/api/health` —— 确认返回 `"db_backend": "turso"` 和 `"serverless": true`。
2. `https://<你的域名>` —— 确认首页行情、K线、量化对比、新闻与长期档案全部正常加载，新建一条研究档案后刷新页面确认永久保存。

## 注意事项

- Vercel 免费版 Serverless 环境会自动从 SSE 切换为 **60 秒轻轮询**，数据由 GitHub Actions 每 30 分钟写入 Turso，也可随时点击右上角 **「同步实时数据」** 立即触发刷新。
- 如果你是**个人私有研究库**，建议给仓库开启 **Private**，并考虑后续给 Vercel 加上密码保护（Vercel Deployment Protection 或应用层 Basic Auth）。
