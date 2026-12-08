/* ============================================================
   灵感池 · 配置
   ------------------------------------------------------------
   填上 Supabase 的两个公开值即可启用云端；留空则进入本地演示。
   anon key 设计上就是公开的，权限由数据库 RLS 控制。
   ============================================================ */

window.APP_CONFIG = {
    SUPABASE_URL: 'https://uxpgfysyarojsmidofqn.supabase.co',
    SUPABASE_ANON_KEY: 'sb_publishable_u0WPbGZqai6xLbW8H6M4aw_YnM6krWj',

    BUCKET: 'inspiration-images',
    MAX_IMAGES: 4
};
