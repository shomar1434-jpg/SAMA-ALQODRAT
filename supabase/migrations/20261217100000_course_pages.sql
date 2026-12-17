-- الخطوة CW (طلب المالك 17 ديسمبر): صفحات المقررات — محتوى المقرر ومنتدى النقاش ↔ src/course_logic.js
-- المرجع: معيار المركز الوطني للتعليم الإلكتروني 1.2.5: صفحة منفصلة لكل مقرر بأقسام، ومحتوى متعدد الوسائط، ومنتديات نقاش،
-- وتتبع نشاط المتعلم، وإشعارات بالمحتوى الجديد. إضافات فقط: لا يتغير أي جدول أو دالة قائمة عدا تغليف portal_data وadmin_xapi_outbox.
-- • المقرر = مقرر باقة لقسم (المفتاح 'boys:كمي') أو دفعة برنامج ('c:<معرّف الدفعة>').
-- • الوحدات يملكها المقرر (لا المدرب)، والعناصر داخلها، والملفات في حاوية «course» الخاصة بروابط موقّعة.
-- • المنتدى بالاسم الأول فقط؛ المدرب يثبّت ويغلق ويخفي ويعتمد الإجابة، والبلاغات تصل الإدارة.
-- • للبرامج والباقات المرخّصة إلكترونيًا: إتمام العنصر experienced، والمشاركة في النقاش commented (طابور المعاينة نفسه).

-- ---------- النطاق ----------
create or replace function course_key_ok(p_key text) returns boolean language sql immutable set search_path = public as $$
  select coalesce(p_key, '') ~ '^c:[0-9a-f-]{36}$' or coalesce(p_key, '') ~ '^(boys|girls):[^:]{1,40}$' $$;
create or replace function course_teacher_ok(p_key text) returns boolean language sql stable security definer set search_path = public as $$
  select course_key_ok(p_key) and (me_teacher()).id is not null and case
    when p_key like 'c:%' then exists (select 1 from cohorts c where c.id = substr(p_key, 3)::uuid and c.teacher_id = (me_teacher()).id)
    else (me_teacher()).section = split_part(p_key, ':', 1) and split_part(p_key, ':', 2) = any((me_teacher()).subjects) end $$;
create or replace function course_trainee_ids(p_key text) returns setof uuid language sql stable security definer set search_path = public as $$
  select distinct e.trainee_id from enrollments e where p_key like 'c:%' and course_key_ok(p_key) and e.cohort_id = substr(p_key, 3)::uuid and e.status <> 'ملغى'
  union
  select distinct s.trainee_id from subscriptions s where p_key not like 'c:%' and s.status in ('pending','active')
     and s.section = split_part(p_key, ':', 1) and split_part(p_key, ':', 2) = any(s.subjects) $$;
create or replace function course_teacher_ids(p_key text) returns setof uuid language sql stable security definer set search_path = public as $$
  select c.teacher_id from cohorts c where p_key like 'c:%' and course_key_ok(p_key) and c.id = substr(p_key, 3)::uuid and c.teacher_id is not null
  union
  select t.id from teachers t where p_key not like 'c:%' and t.active and t.section = split_part(p_key, ':', 1) and split_part(p_key, ':', 2) = any(t.subjects) $$;
create or replace function course_keys_of(p_trainee uuid) returns setof text language sql stable security definer set search_path = public as $$
  select distinct s.section || ':' || x from subscriptions s, unnest(s.subjects) x where s.trainee_id = p_trainee and s.status in ('pending','active')
  union
  select distinct 'c:' || e.cohort_id from enrollments e where e.trainee_id = p_trainee and e.status <> 'ملغى' $$;
-- متدرب الجلسة في المقرر (جواله جوال الجلسة)
create or replace function course_trainee(p_key text) returns trainees language sql stable security definer set search_path = public as $$
  select t.* from trainees t where my_phone() is not null and t.phone = my_phone() and t.id in (select course_trainee_ids(p_key)) order by t.created_at limit 1 $$;
create or replace function course_title(p_key text) returns text language sql stable security definer set search_path = public as $$
  select case when p_key like 'c:%' then coalesce((select g.name || ' · الدفعة ' || c.number from cohorts c join programs g on g.id = c.program_id where c.id = substr(p_key, 3)::uuid), 'برنامج تدريبي')
    else split_part(p_key, ':', 2) || ' · ' || case split_part(p_key, ':', 1) when 'girls' then 'البنات' else 'البنون' end end $$;

-- ---------- الجداول ----------
create table if not exists course_units (
  id uuid primary key default gen_random_uuid(),
  course_key text not null check (course_key_ok(course_key)),
  title text not null check (length(btrim(title)) between 3 and 120),
  position int not null default 0,
  published boolean not null default false,
  release_on date,
  notified_at timestamptz,
  created_by uuid references teachers(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists course_units_key on course_units(course_key, position);
create table if not exists course_items (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references course_units(id) on delete cascade,
  kind text not null check (kind in ('text','file','video','link','assignment','lecture')),
  title text not null check (length(btrim(title)) between 3 and 120),
  body text not null default '' check (length(body) <= 8000),
  url text not null default '', path text not null default '', ref_id uuid,
  position int not null default 0,
  created_by uuid references teachers(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists course_items_unit on course_items(unit_id, position);
create index if not exists course_items_path on course_items(path) where path <> '';
create table if not exists content_progress (
  item_id uuid not null references course_items(id) on delete cascade,
  trainee_id uuid not null references trainees(id) on delete cascade,
  done_at timestamptz not null default now(),
  primary key (item_id, trainee_id)
);
create index if not exists content_progress_trainee on content_progress(trainee_id);
create table if not exists forum_topics (
  id uuid primary key default gen_random_uuid(),
  course_key text not null check (course_key_ok(course_key)),
  author_kind text not null check (author_kind in ('teacher','student')),
  teacher_id uuid references teachers(id) on delete set null,
  trainee_id uuid references trainees(id) on delete cascade,
  author_name text not null default '',
  title text not null check (length(btrim(title)) between 3 and 120),
  body text not null check (length(btrim(body)) between 2 and 2000),
  item_id uuid references course_items(id) on delete set null,
  pinned boolean not null default false, locked boolean not null default false, hidden boolean not null default false,
  created_at timestamptz not null default now(), last_at timestamptz not null default now()
);
create index if not exists forum_topics_key on forum_topics(course_key, last_at desc);
create table if not exists forum_posts (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references forum_topics(id) on delete cascade,
  author_kind text not null check (author_kind in ('teacher','student')),
  teacher_id uuid references teachers(id) on delete set null,
  trainee_id uuid references trainees(id) on delete cascade,
  author_name text not null default '',
  body text not null check (length(btrim(body)) between 2 and 2000),
  hidden boolean not null default false, accepted boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists forum_posts_topic on forum_posts(topic_id, created_at);
create table if not exists forum_reports (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid references forum_topics(id) on delete cascade,
  post_id uuid references forum_posts(id) on delete cascade,
  trainee_id uuid references trainees(id) on delete cascade,
  teacher_id uuid references teachers(id) on delete set null,
  reason text not null default '' check (length(reason) <= 300),
  created_at timestamptz not null default now(), resolved_at timestamptz, resolution text,
  check ((topic_id is null) <> (post_id is null))
);
create unique index if not exists forum_reports_one on forum_reports(coalesce(topic_id, post_id), coalesce(trainee_id, teacher_id)) where resolved_at is null;

do $$ declare t text; begin
  foreach t in array array['course_units','course_items','content_progress','forum_topics','forum_posts','forum_reports'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I_admin on %I', t, t);
    execute format('create policy %I_admin on %I for select to authenticated using ((select is_admin()))', t, t);
    if t <> 'content_progress' then
      execute format('drop trigger if exists %I_audit on %I', t, t);
      execute format('create trigger %I_audit after insert or update or delete on %I for each row execute function audit_row()', t, t);
    end if;
    if to_regprocedure('sama_internal.signal_data_change()') is not null and not exists (select 1 from pg_trigger where tgname = 'signal_data_change' and tgrelid = ('public.' || t)::regclass) then
      execute format('create trigger signal_data_change after insert or update or delete on public.%I for each row execute function sama_internal.signal_data_change()', t);
    end if;
  end loop;
end $$;

-- ---------- إشعار المحتوى الجديد ↔ unitNotes: عند أول نشر للوحدة، مرة واحدة لكل متدرب ----------
create or replace function course_notify_unit(p_unit uuid) returns int language plpgsql volatile security definer set search_path = public as $$
declare u course_units; n int;
begin
  select * into u from course_units where id = p_unit;
  if u.id is null or not u.published or u.notified_at is not null or (u.release_on is not null and u.release_on > riyadh_now()::date) then return 0; end if;
  insert into notifications(date, sender, "to", trainee_id, kind, text, dedupe_key)
  select riyadh_now()::date, 'system', 'student', x, 'content', format('محتوى جديد في «%s»: %s. افتحه من تبويب «مقرراتي».', course_title(u.course_key), u.title), format('unit:%s:%s', u.id, x)
    from course_trainee_ids(u.course_key) x
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count;
  update course_units set notified_at = now() where id = u.id;
  return n;
end $$;
-- الوحدات المجدولة بتاريخ إتاحة: يُرسل إشعارها في يومها (pg_cron كل ساعة، ومع كل حفظ)
create or replace function course_notify_due() returns int language plpgsql volatile security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from course_units where published and notified_at is null and (release_on is null or release_on <= riyadh_now()::date) loop
    n := n + course_notify_unit(r.id);
  end loop;
  return n;
end $$;

-- ---------- المدرب: الوحدات ----------
create or replace function teacher_save_unit(p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me teachers := me_teacher(); v_id uuid := nullif(p->>'id','')::uuid; v_key text := p->>'course_key'; v_title text := btrim(coalesce(p->>'title',''));
  v_rel date; u course_units;
begin
  if me.id is null then raise exception 'غير مصرح'; end if;
  if v_id is not null then select course_key into v_key from course_units where id = v_id; end if;
  if v_key is null or not course_teacher_ok(v_key) then raise exception 'المقرر خارج نطاقك'; end if;
  if length(v_title) < 3 or length(v_title) > 120 then raise exception 'عنوان الوحدة من 3 إلى 120 حرفًا'; end if;
  begin v_rel := nullif(p->>'release_on','')::date; exception when others then raise exception 'تاريخ الإتاحة غير صحيح'; end;
  if v_id is null then
    insert into course_units(course_key, title, published, release_on, created_by, position)
    values (v_key, v_title, coalesce((p->>'published')::boolean, false), v_rel, me.id, coalesce((select max(position) + 1 from course_units where course_key = v_key), 0)) returning * into u;
  else
    update course_units set title = v_title, published = coalesce((p->>'published')::boolean, published), release_on = v_rel, updated_at = now() where id = v_id returning * into u;
  end if;
  perform course_notify_unit(u.id);
  return jsonb_build_object('ok', true, 'id', u.id);
end $$;
create or replace function teacher_delete_unit(p_id uuid) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare k text;
begin
  if (me_teacher()).id is null then raise exception 'غير مصرح'; end if;
  select course_key into k from course_units where id = p_id;
  if k is null or not course_teacher_ok(k) then raise exception 'غير مصرح'; end if;
  if exists (select 1 from content_progress cp join course_items i on i.id = cp.item_id where i.unit_id = p_id) then
    raise exception 'أتمّ متدربون عناصر في هذه الوحدة؛ أخفِها (إلغاء النشر) بدل حذفها'; end if;
  delete from course_units where id = p_id;
  return jsonb_build_object('ok', true);
end $$;
-- إعادة الترتيب: الوحدات داخل مقرر، أو العناصر داخل وحدة (بالترتيب المرسل)
create or replace function teacher_reorder(p_kind text, p_ids uuid[]) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare i int := 0; x uuid; k text;
begin
  if (me_teacher()).id is null or coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 300 then raise exception 'غير مصرح'; end if;
  foreach x in array p_ids loop
    if p_kind = 'unit' then select course_key into k from course_units where id = x;
    elsif p_kind = 'item' then select u.course_key into k from course_items i join course_units u on u.id = i.unit_id where i.id = x;
    else raise exception 'غير مصرح'; end if;
    if k is null or not course_teacher_ok(k) then raise exception 'غير مصرح'; end if;
    if p_kind = 'unit' then update course_units set position = i, updated_at = now() where id = x; else update course_items set position = i, updated_at = now() where id = x; end if;
    i := i + 1;
  end loop;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- المدرب: العناصر ↔ checkItem ----------
create or replace function teacher_save_item(p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me teachers := me_teacher(); v_id uuid := nullif(p->>'id','')::uuid; v_unit uuid := nullif(p->>'unit_id','')::uuid; v_key text;
  v_kind text := coalesce(p->>'kind',''); v_title text := btrim(coalesce(p->>'title','')); v_body text := btrim(coalesce(p->>'body',''));
  v_url text := btrim(coalesce(p->>'url','')); v_path text := coalesce(p->>'path',''); v_ref uuid := nullif(p->>'ref_id','')::uuid; it course_items;
begin
  if me.id is null then raise exception 'غير مصرح'; end if;
  if v_id is not null then select unit_id into v_unit from course_items where id = v_id; end if;
  select course_key into v_key from course_units where id = v_unit;
  if v_key is null or not course_teacher_ok(v_key) then raise exception 'المقرر خارج نطاقك'; end if;
  if v_kind not in ('text','file','video','link','assignment','lecture') then raise exception 'نوع العنصر غير صحيح'; end if;
  if length(v_title) < 3 or length(v_title) > 120 then raise exception 'عنوان العنصر من 3 إلى 120 حرفًا'; end if;
  if v_kind = 'text' then
    if length(v_body) < 2 then raise exception 'اكتب نص الدرس'; end if;
    if length(v_body) > 8000 then raise exception 'نص الدرس أطول من 8000 حرف'; end if;
    v_url := ''; v_path := ''; v_ref := null;
  else
    if length(v_body) > 1000 then raise exception 'الوصف أطول من 1000 حرف'; end if;
    if v_kind = 'link' then
      if v_url !~ '^https://[^\s<>"]+$' then raise exception 'الرابط يبدأ بـ https://'; end if; v_path := ''; v_ref := null;
    elsif v_kind in ('file','video') and v_path <> '' then
      if v_path !~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{8,40}\.(pdf|jpg|png|webp|mp3|mp4|pptx)$'
         or not exists (select 1 from course_units u where u.id = split_part(v_path, '/', 1)::uuid and course_teacher_ok(u.course_key)) then raise exception 'الملف غير صالح'; end if;
      v_url := ''; v_ref := null;
    elsif v_kind = 'video' then
      if v_url !~ '^(https?://)?(www\.|m\.)?(youtube\.com/(watch\?v=|embed/|shorts/|live/)|youtu\.be/)[A-Za-z0-9_-]{11}' then raise exception 'أرفق ملف فيديو mp4 أو رابط يوتيوب صحيحًا'; end if; v_ref := null;
    elsif v_kind = 'file' then raise exception 'أرفق الملف';
    elsif v_kind = 'assignment' then
      if v_ref is null or not exists (select 1 from assignments a where a.id = v_ref and a.teacher_id = me.id) then raise exception 'اختر الواجب'; end if; v_url := ''; v_path := '';
    else
      if v_ref is null or not exists (select 1 from lectures l where l.id = v_ref and l.teacher_id = me.id) then raise exception 'اختر تسجيل البث'; end if; v_url := ''; v_path := '';
    end if;
  end if;
  if v_id is null then
    insert into course_items(unit_id, kind, title, body, url, path, ref_id, created_by, position)
    values (v_unit, v_kind, v_title, v_body, v_url, v_path, v_ref, me.id, coalesce((select max(position) + 1 from course_items where unit_id = v_unit), 0)) returning * into it;
  else
    update course_items set kind = v_kind, title = v_title, body = v_body, url = v_url, path = v_path, ref_id = v_ref, updated_at = now() where id = v_id returning * into it;
  end if;
  return jsonb_build_object('ok', true, 'id', it.id);
end $$;
create or replace function teacher_delete_item(p_id uuid) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare k text;
begin
  if (me_teacher()).id is null then raise exception 'غير مصرح'; end if;
  select u.course_key into k from course_items i join course_units u on u.id = i.unit_id where i.id = p_id;
  if k is null or not course_teacher_ok(k) then raise exception 'غير مصرح'; end if;
  if exists (select 1 from content_progress where item_id = p_id) then raise exception 'أتمّه متدربون؛ عدّله بدل حذفه'; end if;
  delete from course_items where id = p_id;
  return jsonb_build_object('ok', true);
end $$;
-- نسخ محتوى مقرر إلى مقرر آخر للمدرب (دفعة جديدة مثلًا): الوحدات غير منشورة، والملفات تُشارك المسار نفسه
create or replace function teacher_copy_course(p_from text, p_to text) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me teachers := me_teacher(); r record; nu uuid; n int := 0; base int;
begin
  if me.id is null or p_from = p_to or not course_teacher_ok(p_from) or not course_teacher_ok(p_to) then raise exception 'غير مصرح'; end if;
  select coalesce(max(position) + 1, 0) into base from course_units where course_key = p_to;
  for r in select * from course_units where course_key = p_from order by position, created_at loop
    insert into course_units(course_key, title, position, published, created_by) values (p_to, r.title, base + r.position, false, me.id) returning id into nu;
    insert into course_items(unit_id, kind, title, body, url, path, ref_id, position, created_by)
      select nu, kind, title, body, url, path, case when kind = 'assignment' and not exists (select 1 from assignments a where a.id = ref_id and a.teacher_id = me.id) then null else ref_id end, position, me.id
        from course_items where unit_id = r.id and not (kind = 'assignment' and not exists (select 1 from assignments a where a.id = ref_id and a.teacher_id = me.id));
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'units', n);
end $$;

-- ---------- الملفات: حاوية «course» الخاصة ----------
-- الرفع: مدرب المقرر إلى مجلد وحدته. القراءة: المسؤول، أو مدرب المقرر، أو متدرب في نطاق وحدة منشورة متاحة فيها عنصر بهذا المسار.
create or replace function course_upload_ok(p_name text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_name, '') ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{8,40}\.(pdf|jpg|png|webp|mp3|mp4|pptx)$'
     and exists (select 1 from course_units u where u.id = split_part(p_name, '/', 1)::uuid and course_teacher_ok(u.course_key)) $$;
create or replace function course_object_ok(p_name text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_name, '') <> '' and (is_admin() or exists (
    select 1 from course_items i join course_units u on u.id = i.unit_id where i.path = p_name and (
      course_teacher_ok(u.course_key)
      or (u.published and (u.release_on is null or u.release_on <= riyadh_now()::date) and (course_trainee(u.course_key)).id is not null)))) $$;
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values ('course', 'course', false, 20971520,
      array['application/pdf','image/jpeg','image/png','image/webp','audio/mpeg','video/mp4','application/vnd.openxmlformats-officedocument.presentationml.presentation'])
      on conflict (id) do update set public = false, file_size_limit = 20971520, allowed_mime_types = excluded.allowed_mime_types;
  end if;
  if to_regclass('storage.objects') is not null then
    drop policy if exists course_upload on storage.objects;
    create policy course_upload on storage.objects for insert to authenticated with check (bucket_id = 'course' and public.course_upload_ok(name));
    drop policy if exists course_read on storage.objects;
    create policy course_read on storage.objects for select to authenticated using (bucket_id = 'course' and public.course_object_ok(name));
    drop policy if exists course_delete on storage.objects;
    create policy course_delete on storage.objects for delete to authenticated using (bucket_id = 'course' and public.course_upload_ok(name)
      and not exists (select 1 from public.course_items i where i.path = name));
  end if;
end $$;

-- ---------- xAPI للمرخّص إلكترونيًا ----------
alter table xapi_outbox drop constraint if exists xapi_outbox_verb_check;
alter table xapi_outbox add constraint xapi_outbox_verb_check check (verb in ('registered','initialized','attended','watched','attempted','completed','progressed','earned','rated','experienced','commented'));
-- سياق الترخيص لمتدرب في مقرر: دفعة برنامج مرخّص بتسجيل قائم، أو باقة مرخّصة للمقرر (↔ courseRef في xapiOutboxLocal)
create or replace function xapi_course_ref(p_key text, p_trainee uuid) returns table(kind text, ref uuid)
language sql stable security definer set search_path = public as $$
  select 'program'::text, g.id from cohorts c join programs g on g.id = c.program_id
   where p_key like 'c:%' and course_key_ok(p_key) and c.id = substr(p_key, 3)::uuid and g.elearning_licensed
     and exists (select 1 from enrollments e where e.cohort_id = c.id and e.trainee_id = p_trainee and e.status <> 'ملغى')
  union all
  select 'plan'::text, s.plan_id from subscriptions s join plans p on p.id = s.plan_id
   where p_key not like 'c:%' and s.trainee_id = p_trainee and s.status in ('pending','active')
     and s.section = split_part(p_key, ':', 1) and split_part(p_key, ':', 2) = any(s.subjects) and p.elearning_licensed
  limit 1 $$;
create or replace function xapi_course_event(p_verb text, p_key text, p_trainee uuid, p_ctx uuid) returns void language plpgsql volatile security definer set search_path = public as $$
declare r record;
begin
  begin
    if coalesce((select is_test from trainees where id = p_trainee), false) then return; end if;
    select * into r from xapi_course_ref(p_key, p_trainee);
    if r.ref is not null then
      insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status) values (p_verb, p_trainee, r.kind, r.ref, p_ctx, xapi_initial_status()) on conflict do nothing;
    end if;
  exception when others then null;   -- لا يُعطّل الإتمام أو النشر أبدًا
  end;
end $$;

-- ---------- المتدرب: إتمام عنصر ----------
create or replace function student_content_done(p_item uuid, p_done boolean default true) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare u course_units; t trainees; n int;
begin
  if my_phone() is null then raise exception 'غير مصرح'; end if;
  select u2.* into u from course_items i join course_units u2 on u2.id = i.unit_id where i.id = p_item;
  if u.id is null or not u.published or (u.release_on is not null and u.release_on > riyadh_now()::date) then raise exception 'غير مصرح'; end if;
  t := course_trainee(u.course_key);
  if t.id is null then raise exception 'غير مصرح'; end if;
  if coalesce(p_done, true) then
    insert into content_progress(item_id, trainee_id) values (p_item, t.id) on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then perform xapi_course_event('experienced', u.course_key, t.id, p_item); end if;
  else
    delete from content_progress where item_id = p_item and trainee_id = t.id;
  end if;
  return jsonb_build_object('ok', true, 'done', coalesce(p_done, true));
end $$;

-- ---------- المنتدى ↔ checkTopic / checkReply ----------
create or replace function forum_post(p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me teachers := me_teacher(); v_topic uuid := nullif(p->>'topic_id','')::uuid; v_key text := p->>'course_key'; tp forum_topics; t trainees;
  v_kind text; v_name text; v_title text := btrim(coalesce(p->>'title','')); v_body text := btrim(coalesce(p->>'body','')); v_item uuid := nullif(p->>'item_id','')::uuid;
  v_id uuid; tid uuid;
begin
  if v_topic is not null then select * into tp from forum_topics where id = v_topic; v_key := tp.course_key;
    if tp.id is null or tp.hidden then raise exception 'الموضوع غير متاح'; end if; end if;
  if v_key is null or not course_key_ok(v_key) then raise exception 'غير مصرح'; end if;
  if me.id is not null and course_teacher_ok(v_key) then v_kind := 'teacher'; v_name := split_part(btrim(me.full_name), ' ', 1);
  else t := course_trainee(v_key); if t.id is null then raise exception 'غير مصرح'; end if; v_kind := 'student'; v_name := live_first(t.full_name); end if;
  if length(v_body) < 2 or length(v_body) > 2000 then raise exception '%', case when v_topic is null then 'نص الموضوع من 2 إلى 2000 حرف' else 'الرد من 2 إلى 2000 حرف' end; end if;
  -- حد النشر: 6 في الدقيقة لكل كاتب، و10 مواضيع في اليوم
  if (select count(*) from forum_posts where created_at > now() - interval '1 minute' and ((v_kind = 'student' and trainee_id = t.id) or (v_kind = 'teacher' and teacher_id = me.id)))
   + (select count(*) from forum_topics where created_at > now() - interval '1 minute' and ((v_kind = 'student' and trainee_id = t.id) or (v_kind = 'teacher' and teacher_id = me.id))) >= 6 then
    raise exception 'تمهّل قليلًا قبل النشر مجددًا'; end if;
  if v_topic is null then
    if length(v_title) < 3 or length(v_title) > 120 then raise exception 'عنوان الموضوع من 3 إلى 120 حرفًا'; end if;
    if (select count(*) from forum_topics where created_at > now() - interval '1 day' and ((v_kind = 'student' and trainee_id = t.id) or (v_kind = 'teacher' and teacher_id = me.id))) >= 10 then
      raise exception 'بلغت حد المواضيع اليومي (10)'; end if;
    if v_item is not null and not exists (select 1 from course_items i join course_units u on u.id = i.unit_id where i.id = v_item and u.course_key = v_key) then v_item := null; end if;
    insert into forum_topics(course_key, author_kind, teacher_id, trainee_id, author_name, title, body, item_id)
    values (v_key, v_kind, case when v_kind = 'teacher' then me.id end, t.id, v_name, v_title, v_body, v_item) returning id into v_id;
    if v_kind = 'student' then
      insert into notifications(date, sender, "to", teacher_id, kind, text, dedupe_key)
      select riyadh_now()::date, 'system', 'teacher', x, 'forum', format('سؤال جديد في نقاش «%s» من %s: %s', course_title(v_key), v_name, v_title), format('ftopic:%s:%s', v_id, x)
        from course_teacher_ids(v_key) x on conflict (dedupe_key) do nothing;
      perform xapi_course_event('commented', v_key, t.id, v_id);
    else
      insert into notifications(date, sender, "to", trainee_id, kind, text, dedupe_key)
      select riyadh_now()::date, 'system', 'student', x, 'forum', format('موضوع جديد من المدرب في نقاش «%s»: %s', course_title(v_key), v_title), format('ftopic:%s:%s', v_id, x)
        from course_trainee_ids(v_key) x on conflict (dedupe_key) do nothing;
    end if;
    return jsonb_build_object('ok', true, 'id', v_id, 'kind', 'topic');
  end if;
  if tp.locked and v_kind = 'student' then raise exception 'الموضوع مغلق'; end if;
  insert into forum_posts(topic_id, author_kind, teacher_id, trainee_id, author_name, body)
  values (tp.id, v_kind, case when v_kind = 'teacher' then me.id end, t.id, v_name, v_body) returning id into v_id;
  update forum_topics set last_at = now() where id = tp.id;
  -- إشعار صاحب الموضوع إن كان متدربًا غير الكاتب، ومدربي المقرر حين يرد متدرب (مرة في اليوم لكل موضوع)
  if tp.trainee_id is not null and tp.trainee_id is distinct from t.id then
    insert into notifications(date, sender, "to", trainee_id, kind, text, dedupe_key)
    values (riyadh_now()::date, 'system', 'student', tp.trainee_id, 'forum', format('رد جديد من %s على موضوعك «%s».', v_name, tp.title), format('fpost:%s', v_id))
    on conflict (dedupe_key) do nothing;
  end if;
  if v_kind = 'student' then
    insert into notifications(date, sender, "to", teacher_id, kind, text, dedupe_key)
    select riyadh_now()::date, 'system', 'teacher', x, 'forum', format('ردود جديدة في موضوع «%s» (%s).', tp.title, course_title(v_key)), format('freply:%s:%s:%s', tp.id, x, riyadh_now()::date)
      from course_teacher_ids(v_key) x on conflict (dedupe_key) do nothing;
    perform xapi_course_event('commented', v_key, t.id, v_id);
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'kind', 'post');
end $$;
-- المدرب: تثبيت وإغلاق وإخفاء واعتماد الإجابة
create or replace function teacher_forum_mod(p_kind text, p_id uuid, p_action text) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare k text; tp uuid;
begin
  if (me_teacher()).id is null then raise exception 'غير مصرح'; end if;
  if p_kind = 'topic' then select course_key into k from forum_topics where id = p_id;
  elsif p_kind = 'post' then select t.course_key, t.id into k, tp from forum_posts f join forum_topics t on t.id = f.topic_id where f.id = p_id;
  else raise exception 'غير مصرح'; end if;
  if k is null or not course_teacher_ok(k) then raise exception 'غير مصرح'; end if;
  if p_kind = 'topic' and p_action in ('pin','unpin','lock','unlock','hide','unhide') then
    update forum_topics set pinned = case p_action when 'pin' then true when 'unpin' then false else pinned end,
      locked = case p_action when 'lock' then true when 'unlock' then false else locked end,
      hidden = case p_action when 'hide' then true when 'unhide' then false else hidden end where id = p_id;
  elsif p_kind = 'post' and p_action in ('hide','unhide','accept','unaccept') then
    if p_action = 'accept' then update forum_posts set accepted = false where topic_id = tp and accepted; end if;
    update forum_posts set hidden = case p_action when 'hide' then true when 'unhide' then false else hidden end,
      accepted = case p_action when 'accept' then true when 'unaccept' then false else accepted end where id = p_id;
  else raise exception 'إجراء غير صالح'; end if;
  return jsonb_build_object('ok', true);
end $$;
-- إبلاغ عن موضوع أو رد (متدرب أو مدرب في نطاق المقرر)، مرة لكل مُبلِّغ حتى تبت الإدارة
create or replace function forum_report(p_kind text, p_id uuid, p_reason text default '') returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare k text; me teachers := me_teacher(); t trainees;
begin
  if p_kind = 'topic' then select course_key into k from forum_topics where id = p_id;
  elsif p_kind = 'post' then select t2.course_key into k from forum_posts f join forum_topics t2 on t2.id = f.topic_id where f.id = p_id;
  else raise exception 'غير مصرح'; end if;
  if k is null then raise exception 'غير مصرح'; end if;
  if not (me.id is not null and course_teacher_ok(k)) then t := course_trainee(k); if t.id is null then raise exception 'غير مصرح'; end if; end if;
  insert into forum_reports(topic_id, post_id, trainee_id, teacher_id, reason)
  values (case when p_kind = 'topic' then p_id end, case when p_kind = 'post' then p_id end, t.id, case when t.id is null then me.id end, left(btrim(coalesce(p_reason, '')), 300))
  on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- الإدارة ----------
create or replace function admin_course_overview() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  return jsonb_build_object(
    'courses', coalesce((select jsonb_agg(jsonb_build_object('course_key', k, 'title', course_title(k),
        'units', (select count(*) from course_units where course_key = k), 'published', (select count(*) from course_units where course_key = k and published),
        'items', (select count(*) from course_items i join course_units u on u.id = i.unit_id where u.course_key = k),
        'done', (select count(*) from content_progress cp join course_items i on i.id = cp.item_id join course_units u on u.id = i.unit_id where u.course_key = k),
        'trainees', (select count(*) from course_trainee_ids(k)),
        'topics', (select count(*) from forum_topics where course_key = k), 'posts', (select count(*) from forum_posts f join forum_topics t on t.id = f.topic_id where t.course_key = k)) order by k)
      from (select course_key k from course_units union select course_key from forum_topics) q), '[]'),
    'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'course_key', u.course_key, 'title', u.title, 'published', u.published, 'release_on', u.release_on, 'position', u.position,
        'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'title', i.title, 'path', i.path, 'url', i.url) order by i.position) from course_items i where i.unit_id = u.id), '[]')) order by u.course_key, u.position)
      from course_units u), '[]'),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'created_at', r.created_at, 'reason', r.reason, 'kind', case when r.topic_id is not null then 'topic' else 'post' end,
        'target_id', coalesce(r.topic_id, r.post_id), 'reporter', coalesce(live_first(tr.full_name), te.full_name, ''),
        'course_key', coalesce(t1.course_key, t2.course_key), 'course', course_title(coalesce(t1.course_key, t2.course_key)),
        'author', coalesce(t1.author_name, p.author_name), 'title', coalesce(t1.title, t2.title), 'body', coalesce(t1.body, p.body), 'hidden', coalesce(t1.hidden, p.hidden)) order by r.created_at desc)
      from forum_reports r left join forum_topics t1 on t1.id = r.topic_id left join forum_posts p on p.id = r.post_id left join forum_topics t2 on t2.id = p.topic_id
      left join trainees tr on tr.id = r.trainee_id left join teachers te on te.id = r.teacher_id where r.resolved_at is null), '[]'));
end $$;
create or replace function admin_forum_report(p_id uuid, p_action text) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r forum_reports;
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  select * into r from forum_reports where id = p_id and resolved_at is null;
  if r.id is null then raise exception 'البلاغ غير موجود'; end if;
  if p_action = 'hide' then
    if r.topic_id is not null then update forum_topics set hidden = true where id = r.topic_id; else update forum_posts set hidden = true where id = r.post_id; end if;
  elsif p_action <> 'dismiss' then raise exception 'إجراء غير صالح'; end if;
  update forum_reports set resolved_at = now(), resolution = p_action where coalesce(topic_id, post_id) = coalesce(r.topic_id, r.post_id) and resolved_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- بيانات البوابات ----------
alter function portal_data(text) rename to portal_data_course;
revoke execute on function portal_data_course(text) from public, anon, authenticated;
create or replace function portal_data(p_role text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare base jsonb := portal_data_course(p_role); me teachers; ids uuid[]; keys text[]; today date := riyadh_now()::date;
begin
  if base is null then return base; end if;
  if p_role = 'teacher' then
    me := me_teacher();
    keys := array(select me.section || ':' || x from unnest(me.subjects) x union select 'c:' || c.id from cohorts c where c.teacher_id = me.id);
    return base || jsonb_build_object(
      'course_units', coalesce((select jsonb_agg(to_jsonb(u) - 'notified_at' order by u.course_key, u.position) from course_units u where u.course_key = any(keys)), '[]'),
      'course_items', coalesce((select jsonb_agg(to_jsonb(i) order by i.unit_id, i.position) from course_items i join course_units u on u.id = i.unit_id where u.course_key = any(keys)), '[]'),
      'content_progress', coalesce((select jsonb_agg(jsonb_build_object('item_id', cp.item_id, 'trainee_id', cp.trainee_id, 'done_at', cp.done_at))
          from content_progress cp join course_items i on i.id = cp.item_id join course_units u on u.id = i.unit_id where u.course_key = any(keys)), '[]'),
      'forum_topics', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'course_key', t.course_key, 'author_kind', t.author_kind, 'author_name', t.author_name, 'trainee_id', t.trainee_id,
          'mine', t.teacher_id = me.id, 'title', t.title, 'body', t.body, 'item_id', t.item_id, 'pinned', t.pinned, 'locked', t.locked, 'hidden', t.hidden, 'created_at', t.created_at, 'last_at', t.last_at))
          from forum_topics t where t.course_key = any(keys)), '[]'),
      'forum_posts', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'topic_id', f.topic_id, 'author_kind', f.author_kind, 'author_name', f.author_name, 'trainee_id', f.trainee_id,
          'mine', f.teacher_id = me.id, 'body', f.body, 'hidden', f.hidden, 'accepted', f.accepted, 'created_at', f.created_at) order by f.created_at)
          from forum_posts f join forum_topics t on t.id = f.topic_id where t.course_key = any(keys)), '[]'));
  end if;
  if p_role not in ('student','guardian') then return base; end if;
  ids := array(select (x->>'id')::uuid from jsonb_array_elements(coalesce(base->'trainees', '[]')) x);
  keys := array(select distinct k from unnest(ids) tid, course_keys_of(tid) k);
  base := base || jsonb_build_object(
    'course_units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'course_key', u.course_key, 'title', u.title, 'position', u.position, 'published', true, 'release_on', u.release_on, 'created_at', u.created_at) order by u.course_key, u.position)
        from course_units u where u.course_key = any(keys) and u.published and (u.release_on is null or u.release_on <= today)), '[]'),
    'course_items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'unit_id', i.unit_id, 'kind', i.kind, 'title', i.title, 'body', i.body, 'url', i.url, 'path', i.path, 'ref_id', i.ref_id, 'position', i.position, 'created_at', i.created_at) order by i.unit_id, i.position)
        from course_items i join course_units u on u.id = i.unit_id where u.course_key = any(keys) and u.published and (u.release_on is null or u.release_on <= today)), '[]'),
    'content_progress', coalesce((select jsonb_agg(jsonb_build_object('item_id', cp.item_id, 'trainee_id', cp.trainee_id, 'done_at', cp.done_at)) from content_progress cp where cp.trainee_id = any(ids)), '[]'));
  if p_role = 'guardian' then return base; end if;
  -- النقاش للمتدرب: المواضيع والردود غير المخفية بالاسم الأول، و«mine» لما كتبه هو (بلا معرّفات زملائه)
  return base || jsonb_build_object(
    'forum_topics', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'course_key', t.course_key, 'author_kind', t.author_kind, 'author_name', t.author_name, 'mine', t.trainee_id = any(ids),
        'title', t.title, 'body', t.body, 'item_id', t.item_id, 'pinned', t.pinned, 'locked', t.locked, 'created_at', t.created_at, 'last_at', t.last_at))
        from forum_topics t where t.course_key = any(keys) and not t.hidden), '[]'),
    'forum_posts', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'topic_id', f.topic_id, 'author_kind', f.author_kind, 'author_name', f.author_name, 'mine', f.trainee_id = any(ids),
        'body', f.body, 'accepted', f.accepted, 'created_at', f.created_at) order by f.created_at)
        from forum_posts f join forum_topics t on t.id = f.topic_id where t.course_key = any(keys) and not t.hidden and not f.hidden), '[]'));
end $$;

-- ---------- طابور FutureX: سياق العنصر والمشاركة ----------
alter function admin_xapi_outbox(int) rename to admin_xapi_outbox_cw;
revoke execute on function admin_xapi_outbox_cw(int) from public, anon, authenticated;
create or replace function admin_xapi_outbox(p_limit int default 300) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare base jsonb := admin_xapi_outbox_cw(p_limit); r jsonb; o xapi_outbox; out jsonb := '[]'; k text; te uuid;
begin
  for r in select * from jsonb_array_elements(coalesce(base->'rows', '[]')) loop
    if r->>'verb' in ('experienced','commented') then
      select * into o from xapi_outbox where id = (r->>'id')::uuid;
      if r->>'verb' = 'experienced' then
        select u.course_key, coalesce(i.created_by, u.created_by) into k, te from course_items i join course_units u on u.id = i.unit_id where i.id = o.ctx_id;
        r := r || jsonb_build_object('item', (select jsonb_build_object('id', i.id, 'kind', i.kind, 'title', i.title, 'unit', u.title) from course_items i join course_units u on u.id = i.unit_id where i.id = o.ctx_id));
      else
        select coalesce(t1.course_key, t2.course_key) into k from (select 1) z left join forum_topics t1 on t1.id = o.ctx_id left join forum_posts p on p.id = o.ctx_id left join forum_topics t2 on t2.id = p.topic_id;
        r := r || jsonb_build_object('post', (select jsonb_build_object('id', o.ctx_id, 'topic_id', coalesce(t1.id, t2.id), 'title', coalesce(t1.title, t2.title), 'reply', p.id is not null)
          from (select 1) z left join forum_topics t1 on t1.id = o.ctx_id left join forum_posts p on p.id = o.ctx_id left join forum_topics t2 on t2.id = p.topic_id));
        te := (select x from course_teacher_ids(k) x limit 1);
      end if;
      if (r->'object'->'instructor') is null or jsonb_typeof(r->'object'->'instructor') = 'null' then
        r := jsonb_set(r, '{object,instructor}', coalesce((select jsonb_build_object('name', t.full_name, 'email', coalesce(tc.email, '')) from teachers t left join teacher_contacts tc on tc.teacher_id = t.id where t.id = te), 'null'::jsonb));
      end if;
    end if;
    out := out || jsonb_build_array(r);
  end loop;
  return jsonb_set(base, '{rows}', out);
end $$;

-- ---------- الصلاحيات ----------
revoke execute on function course_key_ok(text), course_teacher_ok(text), course_trainee_ids(text), course_teacher_ids(text), course_keys_of(uuid), course_trainee(text), course_title(text),
  course_notify_unit(uuid), course_notify_due(), course_upload_ok(text), course_object_ok(text), xapi_course_ref(text, uuid), xapi_course_event(text, text, uuid, uuid) from public, anon, authenticated;
-- سياسات التخزين تستدعي فحصي الملفات بصلاحية المتصل
grant execute on function course_upload_ok(text), course_object_ok(text) to authenticated;
revoke execute on function teacher_save_unit(jsonb), teacher_delete_unit(uuid), teacher_reorder(text, uuid[]), teacher_save_item(jsonb), teacher_delete_item(uuid), teacher_copy_course(text, text),
  student_content_done(uuid, boolean), forum_post(jsonb), teacher_forum_mod(text, uuid, text), forum_report(text, uuid, text), admin_course_overview(), admin_forum_report(uuid, text),
  portal_data(text), admin_xapi_outbox(int) from public, anon;
grant execute on function teacher_save_unit(jsonb), teacher_delete_unit(uuid), teacher_reorder(text, uuid[]), teacher_save_item(jsonb), teacher_delete_item(uuid), teacher_copy_course(text, text),
  student_content_done(uuid, boolean), forum_post(jsonb), teacher_forum_mod(text, uuid, text), forum_report(text, uuid, text), admin_course_overview(), admin_forum_report(uuid, text),
  portal_data(text), admin_xapi_outbox(int) to authenticated;

-- إشعارات الوحدات المجدولة كل ساعة
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'course_notify_due';
    perform cron.schedule('course_notify_due', '7 * * * *', 'select public.course_notify_due()');
  end if;
exception when others then null;
end $$;
