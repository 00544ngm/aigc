SANHE 后台新增员工账号功能更新包

需要覆盖/新增：
1. src/app/admin/page.tsx
2. src/app/api/admin/create-user/route.ts

操作步骤：
1. 解压本压缩包。
2. 按文件夹路径复制覆盖到你的项目根目录 sanhe-web-system。
3. 确认 .env.local 里有：
   NEXT_PUBLIC_SUPABASE_URL=你的 Supabase URL
   NEXT_PUBLIC_SUPABASE_ANON_KEY=你的 anon key
   SUPABASE_SERVICE_ROLE_KEY=你的 service_role key
4. 重启项目：
   Ctrl + C
   rmdir /s /q .next
   npm run dev

使用方式：
1. 管理员登录。
2. 打开 /admin。
3. 点击“账号管理”。
4. 填写邮箱、初始密码、姓名/备注、角色、状态。
5. 点击“创建员工账号”。
6. 员工用该邮箱和密码登录 /login，进入 /workspace 前台工作台。

页面分离：
/admin = 后台管理：数据、账号、接口配置
/workspace = 前台工作台：员工做图使用
