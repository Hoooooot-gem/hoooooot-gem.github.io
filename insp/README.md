# 灵感池（/insp/）

小组内部用的视频灵感共享板。纯静态页，数据与登录走 Supabase。

> **改动过 schema 的版本，务必重跑一次 `supabase-setup.sql`**（幂等，5 秒）。
> 昵称同步函数、`admins` 表和管理员策略只在最新脚本里，不跑就会出现
> 「改名后旧卡片还是老名字」「管理员看不到编辑按钮」。

- 页面：`https://hoooooot-gem.github.io/insp/`
- 站内没有任何入口，不放进导航，靠地址直达
- 已带 `noindex`，不会被搜索引擎收录
- **仅深色模式**：只覆盖 `body.insp` 下的令牌，主页与其它工具页不受影响；页脚直接复用全站 `footer.html`（`components.js` 注入）

## 目录

```
insp/
├── index.html          页面骨架（复用 css/tool-shell.css 的外壳）
├── config.js           ← 唯一需要改的文件
├── app.js              全部逻辑：登录、列表、增删改、评分、评论、实时
├── supabase-setup.sql  数据库初始化 + 权限
└── vendor/supabase.js  supabase-js 2.120.0 浏览器版（本地化，不走 CDN）
```

样式在 `css/insp.css`，玻璃光学层沿用 `css/liquid-glass.css` + `js/liquid-glass.js`。

## 接入（一次性，约 10 分钟）

1. **建项目**：supabase.com → New project，Region 选 `Singapore` 或 `Tokyo`。
2. **建表**：SQL Editor → 把 `supabase-setup.sql` 全文粘进去 → Run。可重复执行。
3. **关匿名登录**：Authentication → Sign In / Providers → 关掉 `Anonymous sign-ins`。
4. **建账号**：Authentication → Users → Add user，填邮箱密码，**勾上 Auto Confirm User**。
   小组几个人就建几个。
5. **填密钥**：Project Settings → API，把 `Project URL` 和 `anon public` 两项填进 `config.js`。

刷新页面，底部出现登录卡就是接通了。

## 权限模型

- 所有表都开了 RLS，只有 `authenticated` 角色能读；
- 灵感：任何人可新增；任何人都能勾「已完成」；**只有作者能改内容、能删**（触发器 `insp_guard_update` 守住这条）；
- 评分一人一条一票，主键 `(inspiration_id, user_id)` 天然防重复；页面显示的是**所有人打分的算术平均**，明细里能看到自己那一票；
- 图片桶公开读，只能往自己 `uid/` 目录写。

### 管理员

`public.admins` 表里有一行 = 全局权限：改任何卡片的内容、删任何卡片和评论、改任何人的打分。
判断走 `public.is_admin()`（security definer，不受 RLS 递归影响）。

默认把 `shurinkycn@gmail.com` 写成种子管理员；换人只要改 SQL 里那行邮箱再跑一次：

```sql
insert into public.admins (user_id)
select id from auth.users where lower(email) = 'shurinkycn@gmail.com'
on conflict (user_id) do nothing;
```

### 改昵称

`public.set_nickname(text)` 在一个事务里同时改：`profiles.nickname`、自己所有灵感的 `author_name`、
自己所有评论的 `author_name`、以及自己勾过「已完成」的 `completed_by`。
所以改名之后历史卡片不会残留旧昵称。

## 没填 config.js 时

自动进入本地演示模式：数据存 localStorage（key `insp.demo.v2`），带 3 条示例。
只用于看交互，刷新后仍在，换个浏览器就重置。演示模式不显示「退出」。

已经接好云端之后，仍可在地址后面加 `?demo=1` 强制进入演示态，用来调样式而不碰线上数据：

```
https://hoooooot-gem.github.io/insp/?demo=1
```

## 常见问题

| 现象 | 原因 |
| --- | --- |
| 登录报「邮箱或密码不对」 | 账号没建，或密码错 |
| 登录报「账号未确认」 | 建账号时没勾 Auto Confirm User |
| 报「匿名登录已关闭」 | 正常，本页用邮箱密码登录 |
| 图片上传失败 | 桶 `inspiration-images` 没建好，或 storage 策略没跑 |
| 国内打开慢 | 区域选 Singapore/Tokyo；连不上就换网络再试 |

免费额度：数据库 500MB、存储 1GB，三四个人用很久都满不了。
删灵感会顺手删掉它在 Storage 里的原图；早期遗留的孤儿文件可在 Storage 面板手动清。
