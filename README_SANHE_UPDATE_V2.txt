# SANHE V2 更新包

这版按你的反馈调整：

1. 员工工作台删除「API 接口配置」入口，避免员工看到或误改 Key。
2. 管理员后台新增「接口配置」面板，只有 admin 页面可以维护图片接口、反推接口、Base URL、API Key、默认模型、模型列表、备注。
3. 工作台历史记录保留在左侧，并区分：提示词历史记录 / 图片历史记录。
4. 图生图新增：图片比例、图片清晰度/分辨率。
5. 生成接口会接收 imageRatio 和 imageSize，并换算成实际 size 后传给真实生图 API。
6. 优化滚动条和下拉框视觉，尽量减少系统默认白色滚动条的粗糙感。

替换文件：
- src/app/workspace/page.tsx
- src/app/admin/page.tsx
- src/app/api/generate/route.ts
- src/app/api/models/route.ts
- src/app/api/settings/route.ts
- src/app/api/history/route.ts
- src/app/api/reverse/route.ts

如果之前没有运行过 Supabase 表结构，请先运行：
- supabase/api_settings.sql

替换后重启：
Ctrl + C
rmdir /s /q .next
npm run dev

注意：你之前截图里暴露过 API Key，正式部署服务器前建议去服务商后台重置新的 Key。
