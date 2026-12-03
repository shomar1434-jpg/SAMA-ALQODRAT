-- الخطوة CH (قرار المالك 3 ديسمبر): قاعة البث الداخلية بدل Zoom ← يوتيوب ↔ src/live_logic.js
-- • لكل محاضرة من الجدول الثابت قاعة لمدربها؛ البث اختياري. لحظة مشاركة المدرب شاشته يبدأ البث (teacher_live 'start'):
--   إشعار فوري لكل متدرب في النطاق (live_notify_start) وإضاءة خضراء ونغمة في بوابته.
-- • المايكات مغلقة افتراضيًا: المدرب يفتحها للجميع (mics_open) أو لمتدرب بعينه (live_mics)، ويُفرض ذلك في دالة الوسائط (Edge «live»).
-- • المحادثة واليد والتفاعلات أحداث في live_events لا تُكتب إلا عبر live_send/teacher_live (الاسم الأول فقط يختمه الخادم)،
--   وتصل للمشاركين بـRealtime (postgres_changes مع RLS: live_role).
-- • الوسائط عبر Cloudflare Realtime (SFU): جلسات المدرب ومن فُتح مايكه في live_media، وجلسات الاستقبال في live_peers (مفتاح الخدمة وحده).
-- • التسجيل أجزاء 10 دقائق في حاوية «lectures» الخاصة (lecture_parts)، يرفعها المدرب ويشاهدها متدربو النطاق بعد الانتهاء إن أتاح التسجيل.

alter table lectures add column if not exists live_started_at timestamptz;
alter table lectures add column if not exists live_ended_at timestamptz;
alter table lectures add column if not exists mics_open boolean not null default false;
alter table lectures add column if not exists pip jsonb not null default '{}';

-- من يحق له دخول القاعة: مدربها، أو متدرب جواله جوال الجلسة وفي نطاقها (اشتراك قائم في القسم والمقرر، أو تسجيل في الدفعة)
create or replace function live_trainee(p_id uuid) returns trainees language sql stable security definer set search_path = public as $$
  select t.* from lectures l join trainees t on t.phone = my_phone()
   where l.id = p_id and l.status <> 'cancelled' and my_phone() is not null and (
     (l.cohort_id is not null and exists (select 1 from enrollments e where e.cohort_id = l.cohort_id and e.trainee_id = t.id and e.status <> 'ملغى'))
     or (l.subject is not null and exists (select 1 from subscriptions s where s.trainee_id = t.id and s.status in ('pending','active') and s.section = l.section and l.subject = any(s.subjects))))
   order by t.created_at limit 1 $$;
create or replace function live_role(p_id uuid) returns text language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from lectures l where l.id = p_id and l.teacher_id = (me_teacher()).id) then 'teacher'
              when (live_trainee(p_id)).id is not null then 'student' end $$;
-- متدربو نطاق المحاضرة (للإشعار وفحص من يفتح له المدرب المايك)
create or replace function lecture_trainee_ids(p_id uuid) returns setof uuid language sql stable security definer set search_path = public as $$
  select distinct t.id from lectures l join trainees t on (
       (l.cohort_id is not null and exists (select 1 from enrollments e where e.cohort_id = l.cohort_id and e.trainee_id = t.id and e.status <> 'ملغى'))
    or (l.subject is not null and exists (select 1 from subscriptions s where s.trainee_id = t.id and s.status in ('pending','active') and s.section = l.section and l.subject = any(s.subjects))))
  where l.id = p_id $$;

create table if not exists live_mics (
  lecture_id uuid not null references lectures(id) on delete cascade,
  trainee_id uuid not null references trainees(id) on delete cascade,
  allowed boolean not null default false, updated_at timestamptz not null default now(),
  primary key (lecture_id, trainee_id)
);
create table if not exists live_events (
  id bigserial primary key,
  lecture_id uuid not null references lectures(id) on delete cascade,
  kind text not null check (kind in ('chat','hand','unhand','react','lower','state','mic','media','pip')),
  sender text not null check (sender in ('teacher','student','system')),
  trainee_id uuid references trainees(id) on delete cascade,
  name text not null default '', data jsonb not null default '{}', at timestamptz not null default now()
);
create index if not exists live_events_lecture on live_events(lecture_id, id);
create table if not exists live_presence (
  lecture_id uuid not null references lectures(id) on delete cascade, uid uuid not null,
  trainee_id uuid references trainees(id) on delete cascade, name text not null default '', seen_at timestamptz not null default now(),
  primary key (lecture_id, uid)
);
-- وسائط Cloudflare: المدرب (kind teacher) ومن فُتح مايكه (speaker)؛ وجلسات الاستقبال (live_peers) لا يقرؤها إلا مفتاح الخدمة
create table if not exists live_media (
  lecture_id uuid not null references lectures(id) on delete cascade,
  kind text not null check (kind in ('teacher','speaker')), trainee_id uuid references trainees(id) on delete cascade,
  uid uuid not null, session_id text not null, tracks jsonb not null default '[]', updated_at timestamptz not null default now()
);
create unique index if not exists live_media_one on live_media(lecture_id, kind, coalesce(trainee_id, '00000000-0000-0000-0000-000000000000'::uuid));
create table if not exists live_peers (
  session_id text primary key, lecture_id uuid not null references lectures(id) on delete cascade, uid uuid not null, created_at timestamptz not null default now()
);
create table if not exists lecture_parts (
  lecture_id uuid not null references lectures(id) on delete cascade, idx int not null check (idx between 0 and 99),
  path text not null, seconds int not null check (seconds between 1 and 1800), bytes bigint not null default 0 check (bytes between 0 and 52428800),
  created_at timestamptz not null default now(), primary key (lecture_id, idx)
);
do $$ declare t text; begin
  foreach t in array array['live_mics','live_events','live_presence','live_media','live_peers','lecture_parts'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I_admin on %I', t, t);
    execute format('create policy %I_admin on %I for select using (is_admin())', t, t);
  end loop;
end $$;
-- المشاركون يقرؤون أحداث قاعتهم (Realtime يطبّق هذه السياسة على كل حدث)
drop policy if exists live_events_member on live_events;
create policy live_events_member on live_events for select to authenticated using (live_role(lecture_id) is not null);
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'live_events') then
    execute 'alter publication supabase_realtime add table public.live_events';
  end if;
end $$;

create or replace function live_first(p text) returns text language sql immutable set search_path = public as $$ select coalesce(nullif(split_part(btrim(coalesce(p, '')), ' ', 1), ''), 'متدرب') $$;
create or replace function live_emit(p_id uuid, p_kind text, p_sender text, p_trainee uuid, p_name text, p_data jsonb) returns bigint
language sql volatile security definer set search_path = public as $$
  insert into live_events(lecture_id, kind, sender, trainee_id, name, data) values (p_id, p_kind, p_sender, p_trainee, coalesce(p_name, ''), coalesce(p_data, '{}')) returning id $$;

-- إشعار بدء البث ↔ liveStartNotes: لحظة مشاركة الشاشة، مرة واحدة لكل متدرب
create or replace function live_notify_start(l lectures) returns int language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  insert into notifications(date, sender, "to", trainee_id, kind, text, dedupe_key)
  select riyadh_now()::date, 'system', 'student', x, 'live_on', format('بدأ البث المباشر «%s» الآن. انضم من تبويب «البث المباشر».', l.title), format('liveon:%s:%s', l.id, x)
    from lecture_trainee_ids(l.id) x
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count; return n;
end $$;

-- المدرب: بدء البث (عند مشاركة الشاشة) وإنهاؤه، والمايكات، والأيدي، وموضع الكاميرا
create or replace function teacher_live(p_id uuid, p_action text, p_data jsonb default '{}') returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me teachers := me_teacher(); l lectures; v_tr uuid; v_on boolean; v_pip jsonb; w numeric;
begin
  if me.id is null then raise exception 'غير مصرح'; end if;
  select * into l from lectures where id = p_id and teacher_id = me.id for update;
  if l.id is null then raise exception 'غير مصرح'; end if;
  if l.status = 'cancelled' then raise exception 'المحاضرة ملغاة'; end if;
  if p_action = 'start' then
    if l.live_ended_at is not null then raise exception 'انتهى بث هذه المحاضرة'; end if;
    if now() < l.starts_at - interval '15 minutes' then raise exception 'يبدأ البث قبل موعد المحاضرة بربع ساعة على الأكثر'; end if;
    if now() > l.starts_at + make_interval(mins => l.minutes) + interval '30 minutes' then raise exception 'انتهى موعد المحاضرة'; end if;
    if l.live_started_at is null then
      update lectures set live_started_at = now(), updated_at = now() where id = p_id;
      perform live_emit(p_id, 'state', 'system', null, '', jsonb_build_object('state', 'on'));
      perform live_notify_start(l);
    end if;
    return jsonb_build_object('ok', true, 'state', 'on');
  end if;
  if l.live_started_at is null or l.live_ended_at is not null then raise exception 'البث غير جارٍ'; end if;
  if p_action = 'end' then
    update lectures set live_ended_at = now(), status = 'ended', mics_open = false, updated_at = now() where id = p_id;
    delete from live_media where lecture_id = p_id; delete from live_peers where lecture_id = p_id;
    perform live_emit(p_id, 'state', 'system', null, '', jsonb_build_object('state', 'done'));
  elsif p_action = 'mics' then
    v_on := coalesce((p_data->>'open')::boolean, false);
    update lectures set mics_open = v_on where id = p_id;
    if not v_on then update live_mics set allowed = false, updated_at = now() where lecture_id = p_id;
      -- إغلاق فعلي: لا يُستقبل مايك أحد بعد الآن (دالة الوسائط لا تسمح إلا بالمعلن في live_media)
      if exists (select 1 from live_media where lecture_id = p_id and kind = 'speaker') then
        delete from live_media where lecture_id = p_id and kind = 'speaker';
        perform live_emit(p_id, 'media', 'system', null, '', jsonb_build_object('kind', 'speaker', 'on', false));
      end if;
    end if;
    perform live_emit(p_id, 'mic', 'teacher', null, '', jsonb_build_object('all', v_on));
  elsif p_action = 'mic' then
    v_tr := nullif(p_data->>'trainee_id', '')::uuid; v_on := coalesce((p_data->>'allowed')::boolean, false);
    if v_tr is null or not exists (select 1 from lecture_trainee_ids(p_id) x where x = v_tr) then raise exception 'المتدرب خارج نطاق المحاضرة'; end if;
    insert into live_mics(lecture_id, trainee_id, allowed) values (p_id, v_tr, v_on)
      on conflict (lecture_id, trainee_id) do update set allowed = excluded.allowed, updated_at = now();
    if not v_on and not l.mics_open and exists (select 1 from live_media where lecture_id = p_id and kind = 'speaker' and trainee_id = v_tr) then
      delete from live_media where lecture_id = p_id and kind = 'speaker' and trainee_id = v_tr;
      perform live_emit(p_id, 'media', 'system', v_tr, '', jsonb_build_object('kind', 'speaker', 'on', false));
    end if;
    perform live_emit(p_id, 'mic', 'teacher', v_tr, '', jsonb_build_object('trainee_id', v_tr, 'allowed', v_on));
  elsif p_action = 'lower' then
    v_tr := nullif(p_data->>'trainee_id', '')::uuid;
    perform live_emit(p_id, 'lower', 'teacher', null, '', jsonb_build_object('trainee_id', v_tr));
  elsif p_action = 'pip' then
    w := least(0.45, greatest(0.12, coalesce((p_data->>'w')::numeric, 0.24)));
    v_pip := jsonb_build_object('w', w, 'x', least(1 - w, greatest(0, coalesce((p_data->>'x')::numeric, 0.02))), 'y', least(1 - w * 0.75, greatest(0, coalesce((p_data->>'y')::numeric, 0.03))));
    update lectures set pip = v_pip where id = p_id;
    perform live_emit(p_id, 'pip', 'teacher', null, '', v_pip);
  else raise exception 'إجراء غير معروف'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- المشارك: محادثة (المدرب والمتدرب)، ورفع اليد وإنزالها والتفاعلات (المتدرب)؛ 20 حدثًا في الدقيقة لكل مشارك
create or replace function live_send(p_id uuid, p_kind text, p_data jsonb default '{}') returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare r text := live_role(p_id); l lectures; t trainees; me teachers; v_body text; v_data jsonb := '{}'; v_name text; n int;
begin
  if r is null then raise exception 'غير مصرح'; end if;
  select * into l from lectures where id = p_id;
  if l.live_started_at is null or l.live_ended_at is not null then raise exception 'البث غير جارٍ'; end if;
  if r = 'student' then
    if p_kind not in ('chat','hand','unhand','react') then raise exception 'غير مصرح'; end if;
    t := live_trainee(p_id); v_name := live_first(t.full_name);
  else
    if p_kind <> 'chat' then raise exception 'غير مصرح'; end if;
    me := me_teacher(); v_name := 'أ. ' || live_first(me.full_name);
  end if;
  select count(*) into n from live_events where lecture_id = p_id and at > now() - interval '1 minute' and sender = r and (r = 'teacher' or trainee_id = t.id);
  if n >= 20 then raise exception 'أرسلت كثيرًا، انتظر قليلًا'; end if;
  if p_kind = 'chat' then
    v_body := btrim(regexp_replace(coalesce(p_data->>'body', ''), '[\x00-\x08\x0B-\x1F\x7F]', '', 'g'));
    if v_body = '' then raise exception 'اكتب رسالة'; end if;
    if length(v_body) > 300 then raise exception 'الرسالة أطول من 300 حرف'; end if;
    v_data := jsonb_build_object('body', v_body);
  elsif p_kind = 'react' then
    if coalesce(p_data->>'e', '') not in ('👍','❤️','👏','😂','😮','🎉') then raise exception 'تفاعل غير معروف'; end if;
    v_data := jsonb_build_object('e', p_data->>'e');
  end if;
  return jsonb_build_object('ok', true, 'id', live_emit(p_id, p_kind, r, t.id, v_name, v_data));
end $$;

-- دخول القاعة وتجديد الحضور (كل 25 ثانية): الحالة، والمايك، والوسائط، والأيدي المرفوعة، وآخر المحادثة؛ والمدرب يرى الحاضرين
create or replace function live_join(p_id uuid) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r text := live_role(p_id); l lectures; t trainees; me teachers; v jsonb;
begin
  if r is null then raise exception 'غير مصرح'; end if;
  select * into l from lectures where id = p_id;
  if r = 'student' then t := live_trainee(p_id);
    if l.live_started_at is not null and l.live_ended_at is null then
      insert into live_presence(lecture_id, uid, trainee_id, name) values (p_id, auth.uid(), t.id, live_first(t.full_name))
        on conflict (lecture_id, uid) do update set seen_at = now(), trainee_id = excluded.trainee_id, name = excluded.name;
    end if;
  else me := me_teacher(); end if;
  v := jsonb_build_object('role', r,
    'me', case when r = 'student' then jsonb_build_object('trainee_id', t.id, 'name', live_first(t.full_name)) else jsonb_build_object('teacher_id', me.id, 'name', 'أ. ' || live_first(me.full_name)) end,
    'lecture', jsonb_build_object('id', l.id, 'title', l.title, 'starts_at', l.starts_at, 'minutes', l.minutes, 'status', l.status, 'recording', l.recording,
       'live_started_at', l.live_started_at, 'live_ended_at', l.live_ended_at, 'mics_open', l.mics_open, 'pip', l.pip, 'teacher_id', l.teacher_id),
    'mic_allowed', r = 'student' and (l.mics_open or exists (select 1 from live_mics m where m.lecture_id = p_id and m.trainee_id = t.id and m.allowed)),
    'media', coalesce((select jsonb_agg(jsonb_build_object('kind', m.kind, 'trainee_id', m.trainee_id, 'session_id', m.session_id, 'tracks', m.tracks)) from live_media m where m.lecture_id = p_id), '[]'),
    'events', coalesce((select jsonb_agg(to_jsonb(e) - 'lecture_id' order by e.id) from (
        select * from live_events where lecture_id = p_id and (kind in ('hand','unhand','lower') or id in (select id from live_events where lecture_id = p_id and kind = 'chat' order by id desc limit 100)) order by id) e), '[]'),
    'last_id', coalesce((select max(id) from live_events where lecture_id = p_id), 0));
  if r = 'teacher' then
    v := v || jsonb_build_object('people', coalesce((select jsonb_agg(jsonb_build_object('trainee_id', x.trainee_id, 'name', x.name,
        'allowed', l.mics_open or exists (select 1 from live_mics m where m.lecture_id = p_id and m.trainee_id = x.trainee_id and m.allowed)) order by x.name)
      from (select distinct on (trainee_id) trainee_id, name from live_presence where lecture_id = p_id and seen_at > now() - interval '70 seconds' order by trainee_id, seen_at desc) x), '[]'),
      'expected', (select count(*) from lecture_trainee_ids(p_id)));
  end if;
  return v;
end $$;
-- أحداث بعد رقم (احتياط عند انقطاع Realtime)
create or replace function live_events_since(p_id uuid, p_after bigint) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if live_role(p_id) is null then raise exception 'غير مصرح'; end if;
  return coalesce((select jsonb_agg(to_jsonb(e) - 'lecture_id' order by e.id) from (select * from live_events where lecture_id = p_id and id > coalesce(p_after, 0) order by id limit 300) e), '[]');
end $$;

-- دالة الوسائط (Edge «live») تسأل بصلاحية المتصل: ماذا يحق له؟
create or replace function live_sfu_gate(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r text := live_role(p_id); l lectures; t trainees; v_on boolean;
begin
  if r is null then raise exception 'غير مصرح'; end if;
  select * into l from lectures where id = p_id; v_on := l.live_started_at is not null and l.live_ended_at is null;
  if r = 'student' then t := live_trainee(p_id); end if;
  return jsonb_build_object('role', r, 'uid', auth.uid(), 'trainee_id', t.id, 'name', live_first(t.full_name), 'live', v_on,
    'push_video', r = 'teacher' and v_on,
    'push_audio', v_on and (r = 'teacher' or l.mics_open or exists (select 1 from live_mics m where m.lecture_id = p_id and m.trainee_id = t.id and m.allowed)),
    'media', coalesce((select jsonb_agg(jsonb_build_object('kind', m.kind, 'trainee_id', m.trainee_id, 'session_id', m.session_id, 'tracks', m.tracks)) from live_media m where m.lecture_id = p_id), '[]'));
end $$;
-- مفتاح الخدمة وحده: حفظ جلسة نشر (المدرب أو متحدث) وإعلانها، أو حذفها
create or replace function live_media_save(p_id uuid, p_uid uuid, p_kind text, p_trainee uuid, p_session text, p_tracks jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  delete from live_media where lecture_id = p_id and kind = p_kind and coalesce(trainee_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(p_trainee, '00000000-0000-0000-0000-000000000000'::uuid);
  if p_session is not null and p_session <> '' then
    insert into live_media(lecture_id, kind, trainee_id, uid, session_id, tracks) values (p_id, p_kind, p_trainee, p_uid, p_session, coalesce(p_tracks, '[]'));
  end if;
  perform live_emit(p_id, 'media', 'system', p_trainee, '', jsonb_build_object('kind', p_kind, 'on', coalesce(p_session, '') <> ''));
  return jsonb_build_object('ok', true);
end $$;

-- التسجيل: المدرب يرفع أجزاءه (≤ 50 ميغابايت) أثناء البث وبعده بساعتين، والمشاهدة لمدربها والإدارة ومتدربي النطاق بعد الانتهاء إن أُتيح
create or replace function lecture_upload_ok(p_name text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_name, '') ~ '^[0-9a-f-]{36}/[0-9]{1,2}\.webm$' and exists (select 1 from lectures l where l.id = split_part(p_name, '/', 1)::uuid
    and l.teacher_id = (me_teacher()).id and l.live_started_at is not null and (l.live_ended_at is null or l.live_ended_at > now() - interval '2 hours')) $$;
create or replace function lecture_object_ok(p_name text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_name, '') ~ '^[0-9a-f-]{36}/' and (is_admin() or exists (select 1 from lectures l where l.id = split_part(p_name, '/', 1)::uuid and (
    l.teacher_id = (me_teacher()).id or (l.recording and l.live_ended_at is not null and live_role(l.id) = 'student')))) $$;
create or replace function teacher_live_part(p_id uuid, p_idx int, p_seconds int, p_bytes bigint) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_path text := p_id::text || '/' || p_idx || '.webm';
begin
  if (me_teacher()).id is null or not lecture_upload_ok(v_path) then raise exception 'غير مصرح'; end if;
  insert into lecture_parts(lecture_id, idx, path, seconds, bytes) values (p_id, p_idx, v_path, greatest(1, least(1800, p_seconds)), greatest(0, p_bytes))
    on conflict (lecture_id, idx) do update set seconds = excluded.seconds, bytes = excluded.bytes, created_at = now();
  return jsonb_build_object('ok', true, 'path', v_path);
end $$;
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values ('lectures', 'lectures', false, 52428800, array['video/webm'])
      on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = array['video/webm'];
  end if;
  if to_regclass('storage.objects') is not null then
    drop policy if exists lectures_upload on storage.objects;
    create policy lectures_upload on storage.objects for insert to authenticated with check (bucket_id = 'lectures' and public.lecture_upload_ok(name));
    drop policy if exists lectures_update on storage.objects;
    create policy lectures_update on storage.objects for update to authenticated using (bucket_id = 'lectures' and public.lecture_upload_ok(name)) with check (bucket_id = 'lectures' and public.lecture_upload_ok(name));
    drop policy if exists lectures_read on storage.objects;
    create policy lectures_read on storage.objects for select to authenticated using (bucket_id = 'lectures' and public.lecture_object_ok(name));
  end if;
end $$;

-- بيانات المحاضرة للمتدرب: حالة القاعة وأجزاء التسجيل (بعد الانتهاء وبإتاحة المدرب)
create or replace function lecture_public(l lectures) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('id', l.id, 'teacher_id', l.teacher_id, 'subject', l.subject, 'cohort_id', l.cohort_id, 'section', l.section, 'title', l.title,
    'starts_at', l.starts_at, 'minutes', l.minutes, 'status', l.status, 'recording', l.recording, 'youtube_id', case when lecture_can_watch(l) then l.youtube_id end,
    'live_started_at', l.live_started_at, 'live_ended_at', l.live_ended_at,
    'parts', case when l.recording and l.live_ended_at is not null then coalesce((select jsonb_agg(jsonb_build_object('idx', p.idx, 'path', p.path, 'seconds', p.seconds) order by p.idx) from lecture_parts p where p.lecture_id = l.id), '[]') else '[]' end) $$;
-- المدرب: أجزاء تسجيلات محاضراته
alter function portal_data(text) rename to portal_data_live;
revoke execute on function portal_data_live(text) from public, anon, authenticated;
create or replace function portal_data(p_role text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare base jsonb := portal_data_live(p_role); me teachers;
begin
  if base is null or p_role <> 'teacher' then return base; end if;
  me := me_teacher();
  return base || jsonb_build_object('lecture_parts', coalesce((select jsonb_agg(jsonb_build_object('lecture_id', p.lecture_id, 'idx', p.idx, 'path', p.path, 'seconds', p.seconds) order by p.lecture_id, p.idx)
    from lecture_parts p join lectures l on l.id = p.lecture_id where l.teacher_id = me.id), '[]'));
end $$;

-- تنظيف: أحداث القاعات والحضور بعد 30 يومًا (المحادثة ليست سجلًا رسميًا)
create or replace function live_purge() returns int language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  delete from live_events where at < now() - interval '30 days'; get diagnostics n = row_count;
  delete from live_presence where seen_at < now() - interval '2 days';
  delete from live_peers where created_at < now() - interval '1 day';
  return n;
end $$;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sama-live-purge', '20 1 * * *', 'select public.live_purge()');
  end if;
end $$;

revoke execute on function live_trainee(uuid), lecture_trainee_ids(uuid), live_first(text), live_emit(uuid, text, text, uuid, text, jsonb), live_notify_start(lectures),
  live_media_save(uuid, uuid, text, uuid, text, jsonb), live_purge(), lecture_public(lectures) from public, anon, authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function live_media_save(uuid, uuid, text, uuid, text, jsonb) to service_role'; end if; end $$;
revoke execute on function live_role(uuid), lecture_upload_ok(text), lecture_object_ok(text) from public, anon;
grant execute on function live_role(uuid), lecture_upload_ok(text), lecture_object_ok(text) to authenticated;
revoke execute on function teacher_live(uuid, text, jsonb), live_send(uuid, text, jsonb), live_join(uuid), live_events_since(uuid, bigint), live_sfu_gate(uuid),
  teacher_live_part(uuid, int, int, bigint), portal_data(text) from public, anon;
grant execute on function teacher_live(uuid, text, jsonb), live_send(uuid, text, jsonb), live_join(uuid), live_events_since(uuid, bigint), live_sfu_gate(uuid),
  teacher_live_part(uuid, int, int, bigint), portal_data(text) to authenticated;
