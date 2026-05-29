SANHE 接口分组升级包

解决的问题：
1. 不同朋友/员工可以绑定不同 API Key。
2. 前台员工看不到 Key，只能看到自己接口组可用模型。
3. 生成/反推时，后端自动使用当前账号绑定的接口组。
4. 使用记录会写入 api_group_id / api_group_name，方便分账统计。

需要覆盖/新增的文件：
- src/app/admin/page.tsx
- src/app/workspace/page.tsx
- src/app/api/models/route.ts
- src/app/api/generate/route.ts
- src/app/api/reverse/route.ts
- src/app/api/history/route.ts
- src/app/api/admin/create-user/route.ts
- src/app/api/admin/api-groups/route.ts
- src/app/api/admin/update-profile/route.ts
- supabase/api_groups.sql

服务器替换步骤：
1. 把本压缩包里的 src 文件夹拖到服务器项目根目录 /www/sanhe-aigc/，选择合并/覆盖。
2. 把 supabase/api_groups.sql 复制到 Supabase SQL Editor 运行一次。
3. 服务器执行：
   cd /www/sanhe-aigc
   npm run build
   pm2 restart all
   pm2 save
4. 浏览器 Ctrl + F5 强制刷新。

使用方法：
1. 进入 /admin → 接口分组。
2. 新增接口组：三合内部、朋友A、朋友B。
3. 每个接口组填写自己的图片 API Key 和反推 API Key。
4. 进入 /admin → 账号管理，把员工/朋友绑定对应接口组。
5. 员工进入 /workspace 后，只会调用自己绑定的接口组。

注意：
- 旧 api_settings 表可以不用再管，本版本优先使用 api_groups。
- 如果账号没有绑定接口组，会使用第一个 active 接口组；如果没有接口组，才回退 .env.local。
- API Key 不要在截图中发给别人，建议把之前曝光过的 Key 重置。
