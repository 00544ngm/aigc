# 三合 AIGC 本地 PostgreSQL 迁移说明

## 1. 准备本地库

```powershell
createdb sanhe_aigc
psql -d sanhe_aigc -f scripts/schema.sql
```

建议单独创建数据库用户，例如 `sanhe_aigc`，并把 `.env.local` 配成：

```ini
DATABASE_URL=postgres://sanhe_aigc:你的密码@127.0.0.1:5432/sanhe_aigc
AUTH_SECRET=一段足够长的随机串
INITIAL_PASSWORD=统一初始密码
```

## 2. 从 Supabase 导出业务表

在 Supabase 后台 Settings -> Database 获取连接串，然后导出四张业务表：

```powershell
pg_dump "SUPABASE_DATABASE_URL" --data-only --column-inserts --table=public.profiles --table=public.api_groups --table=public.usage_logs --table=public.cross_border_templates > supabase-data.sql
```

如果列结构与本地 schema 不完全一致，优先使用 CSV 兜底：

1. Supabase Table Editor 分别导出 `profiles`、`api_groups`、`usage_logs`、`cross_border_templates`。
2. 先导入 `api_groups`、`cross_border_templates`。
3. 按 `profiles.email` 的 `@` 前缀生成小写用户名，冲突时加数字后缀。
4. 对每个 profile 插入一条 `auth_users`：`id = profiles.id`，`username = 生成用户名`，`password_hash = bcrypt(INITIAL_PASSWORD)`。
5. 回填 `profiles.username`。
6. `usage_logs.email` 导入为 `usage_logs.username`。

Supabase 的 `auth.users` 密码哈希不迁移。迁移后所有员工使用统一初始密码登录，管理员再在后台逐个修改或重新下发。

## 3. 验收

```powershell
npm install
npm run test
npx tsc --noEmit
npm run build
pm2 restart ecosystem.config.cjs
pm2 save
```

手动检查：

- 用户名 + 初始密码可以登录，退出登录正常。
- 后台员工、接口组、跨境模板可读写。
- 新建账号使用用户名 + 密码，能登录。
- 工作台出图正常，失败时约 55 秒内返回明确中文错误。
- 后台“按员工统计”和“今日生成图片”可见。
- 浏览器 Network 不再访问 `*.supabase.co`。

## 4. 反向代理超时

为减少 502，建议把前置代理读超时调大：

- nginx：`proxy_read_timeout 300s; proxy_send_timeout 300s;`，然后 `nginx -s reload`
- IIS + ARR：调大 ARR Proxy 的 Time-out
- Cloudflare Tunnel 免费版约 100s 上限，本项目用 `REQUEST_BUDGET_MS=55000` 在上限前返回 JSON 错误

## 5. 回滚

正式切换前保留 Supabase 项目和导出的数据。若本地验收失败，恢复旧 `.env.local` 的 Supabase 配置和旧构建即可回滚。
