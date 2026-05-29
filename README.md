# SANHE 三合跨境内部做图系统 MVP

这是第一版可运行的网页登录系统，包含：

- 员工登录
- 图生图工作台
- 图1/图2/图3/图4 批量定向生图
- 局部修改生图
- 反推提示词 / 生图指令生成
- 后端统一代理 API Key
- 使用记录写入数据库
- 管理员后台查看使用数据

> 第一阶段默认 `AI_MOCK_MODE=true`，意思是先跑通系统流程，不消耗真实生图费用。确认账号、后台、记录都正常后，再把 `AI_MOCK_MODE=false` 接真实 API。

---

## 第 1 步：安装 Node.js

安装 Node.js LTS 版本。安装后打开命令行，输入：

```bash
node -v
npm -v
```

能显示版本号就可以。

---

## 第 2 步：创建 Supabase 项目

1. 注册并登录 Supabase
2. 新建 Project
3. 进入 Project Settings > API
4. 复制这三个值：
   - Project URL
   - anon public key
   - service_role secret key

---

## 第 3 步：初始化数据库

进入 Supabase：

SQL Editor > New query

把 `supabase/schema.sql` 里面的内容全部复制进去，点击 Run。

---

## 第 4 步：创建员工账号

在 Supabase：

Authentication > Users > Add user

给员工创建邮箱和密码。

如果要设置管理员，进入 SQL Editor 执行：

```sql
update public.profiles set role = 'admin' where email = '你的管理员邮箱@example.com';
```

---

## 第 5 步：配置环境变量

复制 `.env.example` 为 `.env.local`：

```bash
cp .env.example .env.local
```

然后填写：

```env
NEXT_PUBLIC_SUPABASE_URL=你的 Supabase Project URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=你的 anon public key
SUPABASE_SERVICE_ROLE_KEY=你的 service_role secret key
AI_MOCK_MODE=true
```

第一阶段保持：

```env
AI_MOCK_MODE=true
```

这样不会真实调用生图 API，先测试系统。

---

## 第 6 步：本地运行

进入项目目录：

```bash
npm install
npm run dev
```

浏览器打开：

```text
http://localhost:3000
```

---

## 第 7 步：测试流程

1. 用 Supabase 创建的员工邮箱密码登录
2. 进入工作台
3. 测试图生图、批量定向、局部修改、反推提示词
4. 进入后台 `/admin`
5. 查看使用记录是否出现

---

## 第 8 步：上线到 Vercel

1. 把项目上传到 GitHub
2. Vercel 导入 GitHub 项目
3. 在 Vercel Project Settings > Environment Variables 填入 `.env.local` 对应变量
4. Deploy

---

## 重要说明

### 1. API Key 不要放前端

本项目所有真实 API Key 都放 `.env.local` 或 Vercel 环境变量里，前端员工看不到。

### 2. 真实图生图接口需要单独适配

当前真实 API MVP 只开放普通生图接口，且不会乱传 `image` 参数，避免你之前遇到的：

```text
Unknown parameter: image
```

图生图、局部修改、批量定向真实接入时，需要根据你最终选用的 API 服务商规则单独适配。

### 3. 先跑通 MOCK，再接真实 API

建议顺序：

1. 登录系统跑通
2. 使用记录跑通
3. 管理后台跑通
4. 再接真实图片 API

## 登录后一直显示“加载中...”的修复说明

本修复版会在 `/workspace` 或 `/admin` 读取用户资料失败时直接显示中文错误原因，不会一直卡在“加载中...”。

如果看到错误，请优先检查：

1. `.env.local` 是否存在，并且包含：
   - NEXT_PUBLIC_SUPABASE_URL
   - NEXT_PUBLIC_SUPABASE_ANON_KEY
   - SUPABASE_SERVICE_ROLE_KEY
   - AI_MOCK_MODE=true
2. 修改 `.env.local` 后，必须停止终端并重新运行 `npm run dev`。
3. Supabase SQL Editor 是否已经运行 `supabase/schema.sql`。
4. Supabase > Table Editor > profiles 里是否有当前登录邮箱。
