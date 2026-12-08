-- ============================================================
--  灵感池 · Supabase 初始化
--  用法：控制台 → SQL Editor → New query → 全选粘贴 → Run
--  可重复执行：建表用 if not exists，策略先 drop 再建。
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- 1. 成员（昵称跟着账号走）
-- ------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  nickname   text not null check (char_length(nickname) between 1 and 24),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------
-- 2. 灵感
-- ------------------------------------------------------------
create table if not exists public.inspirations (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(title) between 1 and 120),
  description  text,
  video_url    text,
  result_url   text,
  images       text[] not null default '{}',
  completed    boolean not null default false,
  completed_at timestamptz,
  completed_by text,
  author_name  text,
  created_by   uuid default auth.uid() references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- 旧版建过的表补两列（幂等）
alter table public.inspirations add column if not exists result_url text;
alter table public.inspirations add column if not exists updated_at timestamptz not null default now();

create index if not exists inspirations_created_at_idx
  on public.inspirations (created_at desc);

-- ------------------------------------------------------------
-- 3. 评分（一人一条一票，可改分）
-- ------------------------------------------------------------
create table if not exists public.ratings (
  inspiration_id uuid not null references public.inspirations(id) on delete cascade,
  user_id        uuid not null references auth.users(id) on delete cascade,
  score          smallint not null check (score between 1 and 5),
  updated_at     timestamptz not null default now(),
  primary key (inspiration_id, user_id)
);

-- ------------------------------------------------------------
-- 4. 评价
-- ------------------------------------------------------------
create table if not exists public.comments (
  id             uuid primary key default gen_random_uuid(),
  inspiration_id uuid not null references public.inspirations(id) on delete cascade,
  user_id        uuid references auth.users(id) on delete set null,
  author_name    text,
  content        text not null check (char_length(content) between 1 and 2000),
  created_at     timestamptz not null default now()
);

create index if not exists comments_inspiration_idx
  on public.comments (inspiration_id, created_at);

-- ============================================================
--  API 访问授权
--  新建项目时若没勾「Grant API access to new tables automatically」，
--  新表不会自动授权给 API 角色，PostgREST 会报 permission denied。
--  这里显式补上，勾没勾都能用。
-- ============================================================

grant usage on schema public to authenticated;

grant select, insert, update, delete
  on public.profiles, public.inspirations, public.ratings, public.comments
  to authenticated;

-- ============================================================
--  管理员
--  admins 里有一行 = 全局权限：改任何卡片内容、删任何卡片/评论、
--  改任何人的评分。判断函数用 security definer，避免 RLS 递归。
-- ============================================================

create table if not exists public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

grant select on public.admins to authenticated;

alter table public.admins enable row level security;

drop policy if exists "admins_read_self" on public.admins;
create policy "admins_read_self" on public.admins
  for select to authenticated using (user_id = auth.uid());

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

grant execute on function public.is_admin() to authenticated;

-- 种子管理员：邮箱存在就自动登记，重复执行无副作用
insert into public.admins (user_id)
select id from auth.users where lower(email) = 'shurinkycn@gmail.com'
on conflict (user_id) do nothing;

-- ============================================================
--  改昵称：一个事务里把该用户出现过的所有地方一起改掉
--  （profiles / 灵感作者名 / 评论作者名 / 完成人），
--  避免历史卡片残留旧昵称。
-- ============================================================

create or replace function public.set_nickname(p_nick text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  v_nick text := btrim(coalesce(p_nick, ''));
  v_old  text;
begin
  if v_uid is null then
    raise exception '未登录';
  end if;
  if char_length(v_nick) < 1 or char_length(v_nick) > 24 then
    raise exception '昵称长度需在 1-24 字之间';
  end if;

  select nickname into v_old from public.profiles where id = v_uid;

  insert into public.profiles (id, nickname, updated_at)
  values (v_uid, v_nick, now())
  on conflict (id) do update
    set nickname = excluded.nickname, updated_at = now();

  update public.inspirations set author_name = v_nick where created_by = v_uid;

  if v_old is not null and v_old <> '' and v_old <> v_nick then
    update public.inspirations set completed_by = v_nick where completed_by = v_old;
  end if;

  update public.comments set author_name = v_nick where user_id = v_uid;

  return v_nick;
end $$;

grant execute on function public.set_nickname(text) to authenticated;

-- ============================================================
--  行级权限
--  页面用邮箱+密码登录，角色统一是 authenticated。
-- ============================================================

alter table public.profiles      enable row level security;
alter table public.inspirations  enable row level security;
alter table public.ratings       enable row level security;
alter table public.comments      enable row level security;

drop policy if exists "profiles_read" on public.profiles;
create policy "profiles_read" on public.profiles
  for select to authenticated using (true);

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self" on public.profiles
  for insert to authenticated with check (auth.uid() = id);

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "inspirations_read" on public.inspirations;
create policy "inspirations_read" on public.inspirations
  for select to authenticated using (true);

drop policy if exists "inspirations_insert" on public.inspirations;
create policy "inspirations_insert" on public.inspirations
  for insert to authenticated with check (created_by = auth.uid());

-- 更新：任何人都能勾「已完成」；只有作者能改内容。
-- 行级策略管不到列，真正的收窄由下面的触发器完成。
drop policy if exists "inspirations_update" on public.inspirations;
create policy "inspirations_update" on public.inspirations
  for update to authenticated using (true) with check (true);

drop policy if exists "inspirations_delete" on public.inspirations;
create policy "inspirations_delete" on public.inspirations
  for delete to authenticated using (created_by = auth.uid() or public.is_admin());

drop policy if exists "ratings_read" on public.ratings;
create policy "ratings_read" on public.ratings
  for select to authenticated using (true);

drop policy if exists "ratings_insert_self" on public.ratings;
create policy "ratings_insert_self" on public.ratings
  for insert to authenticated with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "ratings_update_self" on public.ratings;
create policy "ratings_update_self" on public.ratings
  for update to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "ratings_delete_self" on public.ratings;
create policy "ratings_delete_self" on public.ratings
  for delete to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists "comments_read" on public.comments;
create policy "comments_read" on public.comments
  for select to authenticated using (true);

drop policy if exists "comments_insert_self" on public.comments;
create policy "comments_insert_self" on public.comments
  for insert to authenticated with check (user_id = auth.uid());

-- 改昵称时要把自己历史评论的作者名一起改掉，需要 update 权限（仅限自己的）
drop policy if exists "comments_update_self" on public.comments;
create policy "comments_update_self" on public.comments
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "comments_delete_self" on public.comments;
create policy "comments_delete_self" on public.comments
  for delete to authenticated using (user_id = auth.uid() or public.is_admin());

-- ============================================================
--  更新守卫：非作者只能改完成状态，不能改标题/描述/链接/图片
--  管理员不受此限。
-- ============================================================

create or replace function public.insp_guard_update() returns trigger
language plpgsql as $$
begin
  /* SQL Editor / service_role 这类无 JWT 的上下文不做列级限制：
     它们本来就绕过 RLS，这里再拦一次只会让迁移脚本跑不动。 */
  if auth.uid() is null then
    return new;
  end if;

  if auth.uid() = old.created_by or public.is_admin() then
    return new;
  end if;

  if new.title       is distinct from old.title
  or new.description is distinct from old.description
  or new.video_url   is distinct from old.video_url
  or new.result_url  is distinct from old.result_url
  or new.images      is distinct from old.images
  or new.created_by  is distinct from old.created_by
  or new.author_name is distinct from old.author_name
  then
    raise exception '只有作者可以修改内容';
  end if;

  return new;
end $$;

drop trigger if exists insp_guard_update_trg on public.inspirations;
create trigger insp_guard_update_trg
  before update on public.inspirations
  for each row execute function public.insp_guard_update();

create or replace function public.insp_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists insp_touch_trg on public.inspirations;
create trigger insp_touch_trg
  before update on public.inspirations
  for each row execute function public.insp_touch();

-- ============================================================
--  图片存储：公开读，只能往自己 uid/ 目录写
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'inspiration-images',
  'inspiration-images',
  true,
  8388608,
  array['image/jpeg','image/png','image/webp','image/gif','image/avif']
)
on conflict (id) do update
  set public = true,
      file_size_limit = 8388608,
      allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','image/avif'];

drop policy if exists "inspiration_images_read" on storage.objects;
create policy "inspiration_images_read" on storage.objects
  for select using (bucket_id = 'inspiration-images');

drop policy if exists "inspiration_images_insert" on storage.objects;
create policy "inspiration_images_insert" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'inspiration-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "inspiration_images_delete" on storage.objects;
create policy "inspiration_images_delete" on storage.objects
  for delete to authenticated using (
    bucket_id = 'inspiration-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ============================================================
--  实时同步：三张表加入发布
-- ============================================================

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'inspirations'
  ) then
    alter publication supabase_realtime add table public.inspirations;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ratings'
  ) then
    alter publication supabase_realtime add table public.ratings;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'comments'
  ) then
    alter publication supabase_realtime add table public.comments;
  end if;
end $$;

-- ============================================================
--  一次性修复：把历史遗留的旧昵称对齐到 profiles 当前值
--  （早期版本只在新建时写入 author_name，改名后旧卡片会留旧名字）
--  可重复执行，已经是新名字的行不会被动到。
-- ============================================================

update public.inspirations i
   set author_name = p.nickname
  from public.profiles p
 where i.created_by = p.id
   and i.author_name is distinct from p.nickname;

update public.comments c
   set author_name = p.nickname
  from public.profiles p
 where c.user_id = p.id
   and c.author_name is distinct from p.nickname;

-- ============================================================
--  完成
--  还要做两件控制台里的事：
--   1. Authentication → Sign In / Providers → 关掉 Anonymous sign-ins
--   2. Authentication → Users → Add user，建 3-4 个账号，
--      勾上 Auto Confirm User（不勾会要求先点邮件确认）
-- ============================================================
