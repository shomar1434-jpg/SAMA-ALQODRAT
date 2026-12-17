-- الخطوة CR (طلب المالك 11 ديسمبر): سجل حضور قاعة البث الداخلية، والحضور من البث للبرامج المرخّصة إلكترونيًا،
-- وجدولة محاضرات دفعات البرامج المرخّصة تلقائيًا، وحدث attended في طابور xAPI (بوضع المعاينة، لا إرسال).
-- لا تغيير في القاعة نفسها: السجل يُبنى من نبضة الحضور القائمة (live_join كل 25ث ← live_presence) بمشغّل.
-- ↔ src/live_attendance.js (logPresence، attendedSeconds، attendanceSheet، cohortLectures) و src/xapi_logic.js

-- 1) السجل: فترة لكل دخول متصل؛ انقطاع أطول من 70 ثانية يبدأ فترة جديدة
create table if not exists live_attendance (
  id bigserial primary key,
  lecture_id uuid not null references lectures(id) on delete cascade,
  trainee_id uuid not null references trainees(id) on delete cascade,
  joined_at timestamptz not null, left_at timestamptz not null, check (left_at >= joined_at)
);
create index if not exists live_attendance_lt on live_attendance(lecture_id, trainee_id, joined_at desc);
alter table live_attendance enable row level security;
drop policy if exists live_attendance_admin on live_attendance;
create policy live_attendance_admin on live_attendance for select to authenticated using ((select is_admin()));

-- نسبة مدة المحاضرة التي يُحتسب بها المتدرب حاضرًا (الافتراضي 50٪، يعدّلها مدير النظام)
alter table settings add column if not exists live_att_min_pct int not null default 50 check (live_att_min_pct between 1 and 100);

create or replace function live_attended_seconds(p_lecture uuid, p_trainee uuid) returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(extract(epoch from (left_at - joined_at)))::int, 0) from live_attendance where lecture_id = p_lecture and trainee_id = p_trainee;
$$;

-- 2) طابور xAPI: الحدث نفسه يتكرر لكل محاضرة (ctx_id)، فالتفرّد يشمله
alter table xapi_outbox drop constraint if exists xapi_outbox_verb_trainee_id_ref_kind_ref_id_key;
create unique index if not exists xapi_outbox_uq on xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id) nulls not distinct;
create or replace function xapi_enqueue_enrollment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from programs where id = new.program_id and elearning_licensed)
     and not coalesce((select is_test from trainees where id = new.trainee_id), false)
     and not exists (select 1 from xapi_outbox where verb = 'registered' and trainee_id = new.trainee_id and ref_kind = 'program' and ref_id = new.program_id) then
    insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status)
      values ('registered', new.trainee_id, 'program', new.program_id, new.id, xapi_initial_status()) on conflict do nothing;
  end if;
  return new;
end $$;
create or replace function xapi_enqueue_subscription() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from plans where id = new.plan_id and elearning_licensed)
     and not coalesce((select is_test from trainees where id = new.trainee_id), false)
     and not exists (select 1 from xapi_outbox where verb = 'registered' and trainee_id = new.trainee_id and ref_kind = 'plan' and ref_id = new.plan_id) then
    insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status)
      values ('registered', new.trainee_id, 'plan', new.plan_id, new.id, xapi_initial_status()) on conflict do nothing;
  end if;
  return new;
end $$;

-- 3) الاحتساب: عند بلوغ النسبة في محاضرة دفعة برنامج مرخّص يُسجَّل حضور اليوم (مرة واحدة، كالتحضير بالباركود)،
--    ويُضاف attended للطابور (برنامج مرخّص أو باقة مرخّصة، لغير الحسابات التجريبية)
create or replace function live_credit(p_lecture uuid, p_trainee uuid) returns void language plpgsql volatile security definer set search_path = public as $$
declare l lectures; secs int; need int; en enrollments; g programs; d date; pl uuid; t trainees;
begin
  select * into l from lectures where id = p_lecture;
  if l.id is null or l.test_only then return; end if;
  secs := live_attended_seconds(p_lecture, p_trainee);
  need := ceil(l.minutes * 60 * coalesce((select live_att_min_pct from settings where id = 1), 50) / 100.0);
  if secs < need then return; end if;
  select * into t from trainees where id = p_trainee;
  d := (l.starts_at at time zone 'Asia/Riyadh')::date;
  if l.cohort_id is not null then
    select * into g from programs where id = (select program_id from cohorts where id = l.cohort_id);
    if not coalesce(g.elearning_licensed, false) then return; end if;
    select * into en from enrollments where cohort_id = l.cohort_id and trainee_id = p_trainee and status <> 'ملغى' limit 1;
    if en.id is null then return; end if;
    insert into attendance(enrollment_id, cohort_id, program_id, trainee_id, att_date, status, manual)
      values (en.id, en.cohort_id, en.program_id, en.trainee_id, d, 'حاضر', false) on conflict (enrollment_id, att_date) do nothing;
    if not coalesce(t.is_test, false) then
      insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status) values ('attended', p_trainee, 'program', g.id, p_lecture, xapi_initial_status()) on conflict do nothing;
    end if;
  elsif l.subject is not null and not coalesce(t.is_test, false) then
    select s.plan_id into pl from subscriptions s join plans p on p.id = s.plan_id
      where s.trainee_id = p_trainee and s.status in ('pending','active') and s.section = l.section and l.subject = any(s.subjects) and p.elearning_licensed limit 1;
    if pl is not null then
      insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status) values ('attended', p_trainee, 'plan', pl, p_lecture, xapi_initial_status()) on conflict do nothing;
    end if;
  end if;
end $$;

-- 4) المشغّل على نبضة الحضور
create or replace function live_presence_log() returns trigger language plpgsql security definer set search_path = public as $$
declare s live_attendance; at timestamptz := coalesce(new.seen_at, now());
begin
  if new.trainee_id is null then return new; end if;
  select * into s from live_attendance where lecture_id = new.lecture_id and trainee_id = new.trainee_id order by joined_at desc limit 1 for update;
  if s.id is not null and at - s.left_at <= interval '70 seconds' then
    if at > s.left_at then update live_attendance set left_at = at where id = s.id; end if;
  else
    insert into live_attendance(lecture_id, trainee_id, joined_at, left_at) values (new.lecture_id, new.trainee_id, at, at);
  end if;
  perform live_credit(new.lecture_id, new.trainee_id);
  return new;
end $$;
drop trigger if exists live_presence_log on live_presence;
create trigger live_presence_log after insert or update of seen_at on live_presence for each row execute function live_presence_log();
revoke execute on function live_attended_seconds(uuid, uuid), live_credit(uuid, uuid), live_presence_log() from public, anon, authenticated;

-- 5) كشف حضور البث: لمدرب المحاضرة أو المسؤول؛ بالأسماء فقط (لا هوية ولا جوال)
create or replace function teacher_live_attendance(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare l lectures; pct int := coalesce((select live_att_min_pct from settings where id = 1), 50);
begin
  select * into l from lectures where id = p_id;
  if l.id is null or not (is_admin() or coalesce(l.teacher_id = (me_teacher()).id, false)) then raise exception 'غير مصرح'; end if;
  return jsonb_build_object('lecture', jsonb_build_object('id', l.id, 'title', l.title, 'starts_at', l.starts_at, 'minutes', l.minutes,
      'live_started_at', l.live_started_at, 'live_ended_at', l.live_ended_at, 'cohort_id', l.cohort_id), 'min_pct', pct,
    'rows', coalesce((select jsonb_agg(r order by r->>'name') from (
      select jsonb_build_object('trainee_id', t.id, 'name', t.full_name, 'segments', count(a.id), 'first', min(a.joined_at), 'last', max(a.left_at),
               'seconds', coalesce(sum(extract(epoch from (a.left_at - a.joined_at)))::int, 0)) r
        from trainees t left join live_attendance a on a.trainee_id = t.id and a.lecture_id = p_id
       where t.id in (select lecture_trainee_ids(p_id)) or t.id in (select trainee_id from live_attendance where lecture_id = p_id)
       group by t.id, t.full_name) q), '[]'::jsonb));
end $$;
revoke execute on function teacher_live_attendance(uuid) from public, anon;
grant execute on function teacher_live_attendance(uuid) to authenticated;

-- 6) جدولة محاضرات دفعات البرامج المرخّصة إلكترونيًا من أيام الدفعة وموعدها (مدرب الدفعة)، لليوم والأيام السبعة التالية،
--    وما لم يبدأ بثه يتبع الدفعة (المنقول والمحذوف يومه أو مدربه أو ترخيصه يُلغى). ↔ cohortLectures
create or replace function ensure_cohort_lectures(p_days int default 8) returns int
language plpgsql volatile security definer set search_path = public as $$
declare d0 date := riyadh_now()::date; n int := 0; k int; c record; dd date; key text; ok boolean; mins int; at timestamptz;
begin
  for c in select co.*, g.name pname, g.elearning_licensed lic from cohorts co join programs g on g.id = co.program_id where co.archived_at is null loop
    mins := least(300, greatest(15, (extract(epoch from (c.end_time - c.start_time)) / 60)::int));
    for dd in select generate_series(d0, d0 + greatest(1, least(p_days, 14)) - 1, interval '1 day')::date loop
      key := 'coh:' || c.id || ':' || dd; at := (dd + c.start_time) at time zone 'Asia/Riyadh';
      ok := coalesce(c.lic, false) and c.teacher_id is not null and dd between c.start_date and c.end_date and extract(dow from dd)::int = any(c.days);
      if not ok then
        update lectures set status = 'cancelled', updated_at = now() where pkg_key = key and live_started_at is null and status = 'scheduled';
        continue;
      end if;
      insert into lectures(teacher_id, section, cohort_id, title, starts_at, minutes, youtube_id, recording, status, pkg_key)
        values (c.teacher_id, 'all', c.id, left(c.pname, 100) || ' · الدفعة ' || c.number, at, mins, '', true, 'scheduled', key)
        on conflict (pkg_key) where pkg_key is not null do nothing;
      get diagnostics k = row_count; n := n + k;
      update lectures set starts_at = at, minutes = mins, teacher_id = c.teacher_id, status = 'scheduled', updated_at = now()
        where pkg_key = key and live_started_at is null and status <> 'ended'
          and (starts_at <> at or minutes <> mins or teacher_id <> c.teacher_id or status = 'cancelled');
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function ensure_cohort_lectures(int) from public, anon, authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function ensure_cohort_lectures(int) to service_role'; end if; end $$;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sama-cohort-lectures', '9 * * * *', 'select public.ensure_cohort_lectures()');
  end if;
end $$;
select ensure_cohort_lectures();

-- 7) سياق الطابور: يضيف المحاضرة ومدة الحضور لحدث attended (↔ xapiOutboxLocal)
create or replace function admin_xapi_outbox(p_limit int default 300) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s settings;
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  select * into s from settings where id = 1;
  return jsonb_build_object(
    'futurex', s.futurex, 'lms_url', coalesce(s.futurex->>'lms_url', s.checkin_url, ''),
    'rows', coalesce((select jsonb_agg(r order by (r->>'created_at') desc) from (
      select jsonb_build_object('id', o.id, 'verb', o.verb, 'status', o.status, 'attempts', o.attempts, 'last_error', o.last_error,
               'occurred_at', o.occurred_at, 'created_at', o.created_at, 'sent_at', o.sent_at, 'ref_kind', o.ref_kind,
               'trainee', jsonb_build_object('id', t.id, 'national_id', t.national_id, 'full_name', t.full_name, 'phone', t.phone,
                                             'email', t.email, 'nationality', t.nationality, 'birth_date', t.birth_date),
               'object', case when o.ref_kind = 'program' then
                   (select jsonb_build_object('id', g.id, 'code', g.code, 'name', g.name, 'description', g.description, 'hours', g.hours,
                      'instructor', coalesce(
                        (select jsonb_build_object('name', coalesce(te.full_name, c.trainer, ''), 'email', coalesce(tc.email, ''))
                           from enrollments en join cohorts c on c.id = en.cohort_id
                           left join teachers te on te.id = c.teacher_id left join teacher_contacts tc on tc.teacher_id = te.id
                          where en.id = o.ctx_id),
                        (select jsonb_build_object('name', te.full_name, 'email', coalesce(tc.email, ''))
                           from lectures lx join teachers te on te.id = lx.teacher_id left join teacher_contacts tc on tc.teacher_id = te.id
                          where lx.id = o.ctx_id)))
                      from programs g where g.id = o.ref_id)
                 else (select jsonb_build_object('id', pl.id, 'code', pl.id::text, 'name', pl.name, 'description', pl.summary, 'hours', pl.hours,
                        'instructor', (select jsonb_build_object('name', te.full_name, 'email', coalesce(tc.email, ''))
                           from lectures lx join teachers te on te.id = lx.teacher_id left join teacher_contacts tc on tc.teacher_id = te.id where lx.id = o.ctx_id))
                         from plans pl where pl.id = o.ref_id) end,
               'lecture', case when o.verb = 'attended' then
                   (select jsonb_build_object('id', lx.id, 'title', lx.title, 'starts_at', lx.starts_at, 'minutes', lx.minutes,
                      'seconds', live_attended_seconds(lx.id, o.trainee_id)) from lectures lx where lx.id = o.ctx_id) end) r
      from xapi_outbox o join trainees t on t.id = o.trainee_id
      order by o.created_at desc limit greatest(1, least(coalesce(p_limit, 300), 2000))) q), '[]'::jsonb));
end $$;
revoke execute on function admin_xapi_outbox(int) from public, anon;
grant execute on function admin_xapi_outbox(int) to authenticated;
