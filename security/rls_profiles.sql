-- =====================================================================
-- 가치아케이드 Supabase RLS 적용 스크립트
-- 대상 테이블: public.profiles, public.friends
-- 실행 위치: Supabase Dashboard > SQL Editor (프로젝트 rhsvvbjbpoyvmyvkfngu)
-- 실행 전에 0번 "현재 상태 확인" 쿼리 결과를 먼저 확인하세요.
-- =====================================================================
--
-- [설계 근거 — js/supabase.js 실제 사용 방식]
--  * profiles SELECT : 익명(비로그인) 방문자도 공개 프로필 컬럼은 조회해야 함.
--      - loadProfile()      : .select('id, nickname, avatar_icon, avatar_color, name_color,
--                                     purchased_name_colors, profile_card, purchased_profile_cards,
--                                     chat_bubble, purchased_chat_bubbles, avatar_frame,
--                                     purchased_avatar_frames, victory_effect, purchased_victory_effects,
--                                     stats, coins, level, exp') .eq('id', 내 id)  -- email 제외 완료
--      - fetchUserStats()   : .select('id, nickname, avatar_icon, avatar_color, name_color,
--                                     profile_card, stats, coins, level, exp') .eq('id', 상대 id)
--      → 로비에서 상대 프로필 카드를 눌러 전적을 보는 기능은 "비로그인 상태"에서도 동작해야 하므로
--        행(row) 단위 SELECT 는 anon 포함 전체 공개로 두고, email 컬럼은 4단계에서 권한 회수한다.
--  * profiles 쓰기 : saveProfile() 의 upsert( {id, ...}, onConflict:'id' ) — 본인 행만.
--      → INSERT/UPDATE 모두 auth.uid() = id 로 제한. upsert 는 INSERT+UPDATE 권한을 함께 요구하므로
--        두 정책이 모두 필요하다.
--  * friends : getFriends/addFriend/removeFriend — 모두 .eq('user_id', 로그인한 내 id).
--      → 본인 행만 읽기/쓰기.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0) 현재 상태 확인 (먼저 실행해서 결과를 확인)
-- ---------------------------------------------------------------------
-- select relname as table_name, relrowsecurity as rls_enabled
--   from pg_class c join pg_namespace n on n.oid = c.relnamespace
--  where n.nspname = 'public' and c.relname in ('profiles','friends');
--
-- select tablename, policyname, cmd, roles::text, qual, with_check
--   from pg_policies where schemaname = 'public' and tablename in ('profiles','friends');

begin;

-- ---------------------------------------------------------------------
-- 0-1) 두 테이블에 이미 걸려 있는 정책을 모두 지우고, 아래에서 정의하는 정책만 남긴다.
--      (기존에 "전체 허용" 정책이 하나라도 남아 있으면 아래 제한이 무효가 된다)
--      ※ 정책 삭제는 데이터 삭제가 아니다. 데이터는 그대로 남는다.
-- ---------------------------------------------------------------------
do $$
declare
  p record;
begin
  for p in
    select schemaname, tablename, policyname
      from pg_policies
     where schemaname = 'public'
       and tablename in ('profiles', 'friends')
  loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 1) profiles
-- ---------------------------------------------------------------------
alter table public.profiles enable row level security;

-- 1-1) 읽기: 로비/프로필 카드가 비로그인 상태에서도 상대 전적을 조회하므로 전체 공개
create policy profiles_select_public
  on public.profiles
  for select
  to anon, authenticated
  using (true);

-- 1-2) 생성: 본인 id 로만
create policy profiles_insert_self
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

-- 1-3) 수정: 본인 행만 (남의 닉네임/코인/전적 변경 차단)
create policy profiles_update_self
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- 1-4) 삭제 정책은 만들지 않는다. (계정 삭제는 auth.users -> profiles cascade 로 처리)

-- ---------------------------------------------------------------------
-- 2) friends
-- ---------------------------------------------------------------------
alter table public.friends enable row level security;

create policy friends_select_own
  on public.friends for select
  to authenticated
  using (auth.uid() = user_id);

create policy friends_insert_own
  on public.friends for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy friends_update_own
  on public.friends for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy friends_delete_own
  on public.friends for delete
  to authenticated
  using (auth.uid() = user_id);

commit;

-- ---------------------------------------------------------------------
-- 3) [선택·권장] 가입 직후 profiles 행 자동 생성 트리거
--    - 이메일 확인이 켜져 있으면 signUp 직후 클라이언트는 "비로그인" 상태라
--      profiles INSERT 가 RLS 에 막힌다(현재 코드는 실패해도 조용히 넘어감).
--    - 아래 트리거를 넣으면 가입 즉시 서버에서 행이 만들어져 문제가 사라진다.
--    - 사용 컬럼은 클라이언트 코드에서 확인된 것만 사용한다.
--      (id, nickname, avatar_icon, avatar_color, updated_at — 그 외 NOT NULL 기본값 없는
--       컬럼이 있으면 이 INSERT 는 실패하므로, 실패 시 컬럼을 추가해 주세요.)
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, nickname, avatar_icon, avatar_color, updated_at)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data->>'nickname',
                  split_part(coalesce(new.email, 'player'), '@', 1)), 8),
    coalesce(new.raw_user_meta_data->>'avatar_icon', 'fa-solid fa-dog'),
    coalesce(new.raw_user_meta_data->>'avatar_color', '#38a169'),
    now()
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- 4) profiles.email 노출 차단 (js/supabase.js loadProfile()은 이미 email 제외 완료)
--    RLS 는 "행" 단위라서 email 컬럼만 숨길 수 없다. 컬럼 권한 회수로 처리한다.
--    아래 revoke 문 실행 후 5번 검증 쿼리로 차단 여부를 확인하세요.
-- ---------------------------------------------------------------------
-- revoke select (email) on public.profiles from anon, authenticated;
--
-- 되돌리기:
-- grant select (email) on public.profiles to anon, authenticated;

-- ---------------------------------------------------------------------
-- 5) 적용 후 확인 (Supabase SQL Editor에서 바로 실행 가능)
-- ---------------------------------------------------------------------
-- (A) 정책 목록 확인:
-- select tablename, policyname, cmd, roles::text
--   from pg_policies where schemaname = 'public' and tablename in ('profiles','friends')
--  order by tablename, cmd;
--
-- (B) email 컬럼 SELECT 권한 차단 여부 확인 (모두 false 여야 안전):
-- select
--   has_column_privilege('anon', 'public.profiles', 'email', 'SELECT')          as anon_can_read_email,
--   has_column_privilege('authenticated', 'public.profiles', 'email', 'SELECT') as auth_can_read_email;
--
-- (C) 익명 공개 컬럼 읽기 정상 & email 읽기 차단 실제 확인:
--   set role anon;
--   select id, nickname from public.profiles limit 1;     -- 정상 조회되어야 함
--   select email from public.profiles limit 1;            -- permission denied for table profiles 오류여야 정상
--   reset role;
--
-- (D) 익명 쓰기 차단 확인(0 rows 또는 권한 오류여야 정상):
--   set role anon;
--   update public.profiles set coins = 999999 where id = (select id from public.profiles limit 1);
--   reset role;
