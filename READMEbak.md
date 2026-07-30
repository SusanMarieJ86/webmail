# 🔐 KeyID Manager Web

基于 KeyID API 的临时邮箱 & 手机号管理网页工具，可直接部署到 **Cloudflare Pages**。

原项目为 PySide6 桌面应用（SQLite），本仓库移植为 Web 版，
使用 **Cloudflare D1**（托管 SQLite）替代原 SQLite 数据库。

---

## ✨ 功能

- **账号管理**：创建（自动生成 Ed25519 密钥对）、手动添加、删除、导入/导出 CSV
- **邮件收件箱**：查看当前账号邮件列表，点击查看详情（支持 HTML 渲染）
- **短信收件箱**：查看当前账号短信列表
- **一键复制**：点击邮箱/手机号卡片自动复制到剪贴板
- **设置**：创建账号时自动激活手机号（长期/短期），短期账号重新登录后自动清理
- **管理员登录**：用户名/密码通过环境变量设置
- **莫兰迪配色**：优雅的日间/夜间模式切换

---

## 🚀 部署到 Cloudflare Pages

### 前置条件

- [Cloudflare 账号](https://dash.cloudflare.com/)
- 一个 GitHub 仓库（存放本项目代码）

**无需安装 Wrangler CLI**，所有操作在 Cloudflare Dashboard 完成。

---

### 第一步：推送代码到 GitHub

```bash
cd keyid-web
git init
git add .
git commit -m "Initial commit: KeyID Manager Web"
git remote add origin https://github.com/YOUR_USER/keyid-web.git
git push -u origin main
```

---

### 第二步：创建 D1 数据库

1. 打开 [Cloudflare Dashboard → Workers & Pages → D1](https://dash.cloudflare.com/?to=/:account/workers/d1)
2. 点击 **Create database**
3. Database name: `keyid-db`（随意取名）
4. 点击 **Create**

---

### 第三步：创建 Cloudflare Pages 项目

1. 打开 [Workers & Pages → Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages)
2. 点击 **Create application → Pages → Connect to Git**
3. 授权 GitHub，选择 `keyid-web` 仓库
4. **构建设置**（本项目无需构建）：
   - Build command:  留空
   - Build output directory: 留空
   - Root directory: `/`
5. 点击 **Save and Deploy**

---

### 第四步：绑定 D1 并设置环境变量

部署成功后，进入 Pages 项目 → **Settings**：

#### 绑定 D1

**Settings → Functions → D1 database bindings** → **Add binding**：

| Variable name | D1 database |
|---------------|-------------|
| `DB`          | `keyid-db`  |

#### 设置环境变量

**Settings → Environment variables** → **Add variable**：

| 变量名 | 值 | 加密 |
|--------|-----|------|
| `ADMIN_USERNAME` | 你的管理员用户名 | 可选 |
| `ADMIN_PASSWORD` | 你的管理员密码 | ✅ 勾选 |
| `SESSION_SECRET` | 随机字符串 | ✅ 勾选 |

> `SESSION_SECRET` 用 `openssl rand -hex 32` 生成。

---

### 第五步：初始化数据库表

首次部署后需要创建表。在 **Settings → Functions** 中找到 D1 binding 后，
通过 Wrangler CLI 执行一次建表（或用 Dashboard 的 D1 Console）：

```bash
npx wrangler d1 execute keyid-db --command "
CREATE TABLE IF NOT EXISTS accounts (
  public_key TEXT PRIMARY KEY,
  private_key TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  type TEXT DEFAULT 'permanent'
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT OR IGNORE INTO settings (key, value) VALUES ('auto_phone', 'false');
INSERT OR IGNORE INTO settings (key, value) VALUES ('phone_type', 'long');
"
```

> **或者**：代码内的 `initDB()` 会在首次 API 调用时自动建表，跳过此步骤也可以。

---

### 第六步：重新部署

Settings 修改后，回到 **Deployments** 标签页，
点击最新部署右侧 **⋮ → Retry deployment** 使绑定和变量生效。

---

### 第七步：登录使用

访问 Pages 域名（如 `keyid-web-xxx.pages.dev`），
用设置的用户名密码登录。

---

## 🔧 本地开发

```bash
npm install

# 创建本地 D1
npx wrangler d1 create keyid-db

# 启动（自动建表）
npx wrangler pages dev . --d1=DB
```

---

## 📁 项目结构

```
keyid-web/
├── index.html              # 主页面（登录 + 仪表盘）
├── css/
│   └── style.css           # 莫兰迪配色 + 日/夜模式
├── js/
│   ├── crypto.js           # 浏览器端 Ed25519 密钥生成
│   ├── api.js              # 后端 API 客户端
│   └── app.js              # 前端主逻辑（UI、状态管理）
├── functions/
│   ├── _shared.js          # 共享工具：JWT、D1操作、KeyID代理(Ed25519签名)
│   └── api/
│       ├── auth.js         # POST /api/auth
│       ├── accounts.js     # GET/POST/DELETE /api/accounts
│       ├── inbox.js        # GET /api/inbox（代理 KeyID）
│       ├── settings.js     # GET/PUT /api/settings
│       └── export.js       # GET 导出CSV / POST 导入CSV
├── wrangler.toml           # Cloudflare 配置（D1 binding）
├── package.json
└── README.md
```

---

## 🔑 KeyID API

- Python SDK: https://pypi.org/project/keyid/
- MCP 说明: https://keyid.ai/llms.txt
- API: `https://keyid.ai/api/`

---

## 📄 License

MIT
