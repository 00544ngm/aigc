# SANHE 更新包

本包包含：
- src/app/workspace/page.tsx：左侧新增历史记录、接口配置入口
- src/app/api/history/route.ts：读取 usage_logs 历史记录
- src/app/api/settings/route.ts：读取/保存接口配置
- src/app/api/models/route.ts：模型列表优先读取 api_settings，失败则回退 .env.local
- src/app/api/generate/route.ts：图片接口优先读取 api_settings
- src/app/api/reverse/route.ts：反推接口优先读取 api_settings
- supabase/api_settings.sql：需要在 Supabase SQL Editor 先运行一次

注意：
1. API Key 不建议放前端 localStorage。本方案保存在 Supabase api_settings 表，由服务端读取。
2. 只有 role=admin 的账号可以保存接口配置。
3. 如果没有运行 api_settings.sql，系统会回退使用 .env.local。
4. 你截图里暴露过的 API Key，正式上线前建议去服务商后台重置。
