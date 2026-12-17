-- الخطوة CX (طلب المالك 17 ديسمبر): مطابقة طابور FutureX لدليل الربط الرسمي وقائمة التحقق الآلي
-- (integration.nelc.gov.sa: integration-guide.html و validation-checklist.html).
-- إضافات وإعادة تعريف دوال الطابور فقط؛ لا إرسال (الوضع preview). لا يمس جداول التشغيل إلا بعمودين جديدين:
--   xapi_outbox.seq/detail، certificates.public_token.
-- 1) seq/detail: كل محاولة اختبار عبارة مستقلة برقمها، ونسبة التقدم ونطاق الإتمام (درس/وحدة/مقرر) في detail.
-- 2) experienced ← completed (درس)، وcommented لا يُرسل (ليس في أفعال الدليل).
-- 3) xapi_followups: registered إن غاب، ثم initialized عند أول نشاط، وإتمام الوحدة، وprogressed المتزايد، وearned للإفادة.
-- 4) الإفادة المرخّصة: رمز عام عشوائي (public_token) وصفحة #cert-<رمز> باسم مقنّع (public_certificate).
-- 5) تقييم البرنامج: program_ratings وstudent_rate_program (rated)، وrating_due في بوابة المتدرب.
-- 6) xapi_row: سياق عبارة واحدة، يستعمله admin_xapi_outbox وطابور الإرسال (xapi_send_batch/xapi_mark لمفتاح الخدمة وحده).

-- ---------- 1) الطابور ----------
alter table xapi_outbox add column if not exists seq int not null default 0;
alter table xapi_outbox add column if not exists detail jsonb not null default '{}'::jsonb;
drop index if exists xapi_outbox_uq;
create unique index if not exists xapi_outbox_uq2 on xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, seq) nulls not distinct;

-- ---------- 2) الأفعال ----------
update xapi_outbox set verb = 'completed', detail = detail || '{"scope":"lesson"}' where verb = 'experienced';
delete from xapi_outbox where verb = 'commented' and status <> 'sent';
alter table xapi_outbox drop constraint if exists xapi_outbox_verb_check;
alter table xapi_outbox add constraint xapi_outbox_verb_check check (verb in ('registered','initialized','attended','watched','attempted','completed','progressed','earned','rated','commented'));

create or replace function xapi_course_event(p_verb text, p_key text, p_trainee uuid, p_ctx uuid) returns void language plpgsql volatile security definer set search_path = public as $$
declare r record;
begin
  begin
    if p_verb = 'commented' then return; end if;     -- النقاش يبقى داخل المنصة (ليس في أفعال الدليل)
    if coalesce((select is_test from trainees where id = p_trainee), false) then return; end if;
    select * into r from xapi_course_ref(p_key, p_trainee);
    if r.ref is not null then
      insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status, detail)
        values (case when p_verb = 'experienced' then 'completed' else p_verb end, p_trainee, r.kind, r.ref, p_ctx, xapi_initial_status(),
                case when p_verb = 'experienced' then '{"scope":"lesson"}'::jsonb else '{}'::jsonb end) on conflict do nothing;
    end if;
  exception when others then null;
  end;
end $$;

-- كل محاولة اختبار برقمها (attempt_no) ودرجتها وقتها، لا أول تصحيح فقط
create or replace function xapi_enqueue_attempt() returns trigger language plpgsql security definer set search_path = public as $$
declare a assignments; pl uuid;
begin
  begin
    if new.status = 'graded' and (tg_op = 'INSERT' or old.status is distinct from 'graded') then
      select * into a from assignments where id = new.assignment_id;
      if a.kind = 'quiz' and not coalesce((select is_test from trainees where id = new.trainee_id), false) then
        select s.plan_id into pl from subscriptions s join plans p on p.id = s.plan_id
         where s.trainee_id = new.trainee_id and s.status in ('pending','active') and s.section = a.section and a.subject = any(s.subjects) and p.elearning_licensed limit 1;
        if pl is not null then
          insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status, seq, detail)
            values ('attempted', new.trainee_id, 'plan', pl, new.id, xapi_initial_status(), coalesce(new.attempt_no, 1),
                    jsonb_build_object('score', coalesce(new.score, 0), 'max_score', a.max_score, 'started_at', new.started_at, 'submitted_at', new.submitted_at, 'attempt_no', coalesce(new.attempt_no, 1)))
            on conflict do nothing;
        end if;
      end if;
    end if;
  exception when others then null;
  end;
  return new;
end $$;

-- ---------- 4) الإفادة: رمز عام للمرخّص ----------
alter table certificates add column if not exists public_token text;
create unique index if not exists certificates_public_token on certificates(public_token) where public_token is not null;
create or replace function cert_public_token() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.public_token is null and exists (select 1 from programs where id = new.program_id and elearning_licensed) then
    new.public_token := replace(gen_random_uuid()::text, '-', '') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  end if;
  return new;
end $$;
drop trigger if exists certificates_public_token on certificates;
create trigger certificates_public_token before insert on certificates for each row execute function cert_public_token();
update certificates c set public_token = replace(gen_random_uuid()::text, '-', '') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)
 where c.public_token is null and exists (select 1 from programs p where p.id = c.program_id and p.elearning_licensed);

-- صفحة التحقق العامة للإفادة المرخّصة وحدها (قائمة التحقق: رابط عام دون دخول، نسخة المتدرب لا القالب)
create or replace function public_certificate(p_token text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('serial', x.serial, 'issued_at', x.issued_at, 'rate', x.rate,
    'name_masked', case when array_length(regexp_split_to_array(trim(t.full_name), '\s+'), 1) <= 2 then trim(t.full_name)
                        else split_part(trim(t.full_name), ' ', 1) || ' ••• ' || (regexp_split_to_array(trim(t.full_name), '\s+'))[array_length(regexp_split_to_array(trim(t.full_name), '\s+'), 1)] end,
    'program', p.name, 'hours', p.hours, 'accreditation_no', p.accreditation_no, 'start_date', c.start_date, 'end_date', c.end_date)
  from certificates x join trainees t on t.id = x.trainee_id join programs p on p.id = x.program_id join cohorts c on c.id = x.cohort_id
  where length(coalesce(p_token, '')) = 40 and x.public_token = p_token and not x.revoked and p.elearning_licensed;
$$;

-- ---------- 5) تقييم البرنامج ----------
create table if not exists program_ratings (
  id uuid primary key default gen_random_uuid(),
  trainee_id uuid not null references trainees(id) on delete cascade,
  ref_kind text not null check (ref_kind in ('program','plan')),
  ref_id uuid not null,
  stars int not null check (stars between 1 and 5),
  review text not null check (char_length(review) between 3 and 1000),
  created_at timestamptz not null default now(),
  unique (trainee_id, ref_kind, ref_id)
);
alter table program_ratings enable row level security;
drop policy if exists program_ratings_admin on program_ratings;
create policy program_ratings_admin on program_ratings for select to authenticated using ((select is_admin()));
drop trigger if exists program_ratings_audit on program_ratings;
create trigger program_ratings_audit after insert or update or delete on program_ratings for each row execute function audit_row();

-- ما يحق للمتدرب تقييمه: برنامج صدرت إفادته أو انتهت دفعته، أو باقة انتهت مدتها؛ ولم يقيّمه بعد
create or replace function rating_due(p_trainee uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]') from (
    select distinct on (e.program_id) jsonb_build_object('trainee_id', e.trainee_id, 'ref_kind', 'program', 'ref_id', e.program_id, 'name', g.name) x
      from enrollments e join programs g on g.id = e.program_id join cohorts c on c.id = e.cohort_id
     where e.trainee_id = p_trainee and e.status <> 'ملغى'
       and (exists (select 1 from certificates ce where ce.enrollment_id = e.id and not ce.revoked) or c.archived_at is not null or c.end_date < riyadh_now()::date)
       and not exists (select 1 from program_ratings r where r.trainee_id = e.trainee_id and r.ref_kind = 'program' and r.ref_id = e.program_id)
    union all
    select distinct on (s.plan_id) jsonb_build_object('trainee_id', s.trainee_id, 'ref_kind', 'plan', 'ref_id', s.plan_id, 'name', p.name)
      from subscriptions s join plans p on p.id = s.plan_id
     where s.trainee_id = p_trainee and s.status <> 'cancelled' and s.start_date is not null
       and coalesce(s.end_date, sub_end(s.plan_id, s.start_date)) < riyadh_now()::date
       and not exists (select 1 from program_ratings r where r.trainee_id = s.trainee_id and r.ref_kind = 'plan' and r.ref_id = s.plan_id)) q;
$$;

create or replace function student_rate_program(p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare t trainees; v_kind text := p->>'ref_kind'; v_ref uuid := nullif(p->>'ref_id', '')::uuid; v_stars int := nullif(p->>'stars', '')::int;
  v_rev text := trim(coalesce(p->>'review', '')); r program_ratings;
begin
  if my_phone() is null then raise exception 'غير مصرح'; end if;
  select * into t from trainees where id = nullif(p->>'trainee_id', '')::uuid and phone = my_phone();
  if t.id is null then raise exception 'غير مصرح'; end if;
  if v_stars is null or v_stars not between 1 and 5 then raise exception 'اختر تقييمًا من 1 إلى 5'; end if;
  if char_length(v_rev) < 3 or char_length(v_rev) > 1000 then raise exception 'اكتب رأيك في البرنامج (3 إلى 1000 حرف)'; end if;
  if not exists (select 1 from jsonb_array_elements(rating_due(t.id)) x where x->>'ref_kind' = v_kind and (x->>'ref_id')::uuid = v_ref) then
    raise exception 'التقييم متاح بعد إتمام البرنامج أو انتهاء الباقة، ومرة واحدة';
  end if;
  insert into program_ratings(trainee_id, ref_kind, ref_id, stars, review) values (t.id, v_kind, v_ref, v_stars, v_rev) returning * into r;
  begin
    if not t.is_test and ((v_kind = 'program' and exists (select 1 from programs where id = v_ref and elearning_licensed))
                          or (v_kind = 'plan' and exists (select 1 from plans where id = v_ref and elearning_licensed))) then
      insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status, detail)
        values ('rated', t.id, v_kind, v_ref, r.id, xapi_initial_status(), jsonb_build_object('stars', v_stars, 'review', v_rev)) on conflict do nothing;
    end if;
  exception when others then null;
  end;
  return jsonb_build_object('ok', true, 'id', r.id);
end $$;

create or replace function admin_program_ratings() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'ref_kind', r.ref_kind, 'ref_id', r.ref_id, 'stars', r.stars, 'review', r.review, 'created_at', r.created_at,
      'trainee', t.full_name, 'name', coalesce(g.name, pl.name)) order by r.created_at desc)
    from program_ratings r join trainees t on t.id = r.trainee_id left join programs g on r.ref_kind = 'program' and g.id = r.ref_id
    left join plans pl on r.ref_kind = 'plan' and pl.id = r.ref_id), '[]');
end $$;

-- ---------- 3) الأحداث التابعة ----------
-- التقدم: العناصر المتممة ÷ المنشورة المتاحة في مقررات الخدمة (دفعات البرنامج أو مقررات الباقة)
create or replace function xapi_progress(p_trainee uuid, p_kind text, p_ref uuid) returns numeric language sql stable security definer set search_path = public as $$
  with k as (
    select 'c:' || e.cohort_id as key from enrollments e where p_kind = 'program' and e.trainee_id = p_trainee and e.program_id = p_ref and e.status <> 'ملغى'
    union select s.section || ':' || x from subscriptions s, unnest(s.subjects) x where p_kind = 'plan' and s.trainee_id = p_trainee and s.plan_id = p_ref and s.status <> 'cancelled'),
  it as (select i.id from course_items i join course_units u on u.id = i.unit_id join k on k.key = u.course_key
          where u.published and (u.release_on is null or u.release_on <= riyadh_now()::date))
  select case when (select count(*) from it) = 0 then 0
              else round((select count(*) from content_progress cp where cp.trainee_id = p_trainee and cp.item_id in (select id from it))::numeric / (select count(*) from it), 2) end;
$$;

create or replace function xapi_followups() returns trigger language plpgsql security definer set search_path = public as $$
declare v_ctx uuid; v_at timestamptz; v numeric; v_prev numeric; u course_units; ce certificates;
begin
  begin
    if new.verb in ('registered','initialized') then return null; end if;
    -- registered إن غاب (مثلًا رُخّص البرنامج بعد التسجيل)، بتاريخ التسجيل الفعلي
    if not exists (select 1 from xapi_outbox where verb = 'registered' and trainee_id = new.trainee_id and ref_kind = new.ref_kind and ref_id = new.ref_id) then
      if new.ref_kind = 'program' then
        select e.id, e.created_at into v_ctx, v_at from enrollments e where e.trainee_id = new.trainee_id and e.program_id = new.ref_id and e.status <> 'ملغى' order by e.created_at desc limit 1;
      else
        select s.id, s.created_at into v_ctx, v_at from subscriptions s where s.trainee_id = new.trainee_id and s.plan_id = new.ref_id and s.status <> 'cancelled' order by s.created_at desc limit 1;
      end if;
      insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status, occurred_at)
        values ('registered', new.trainee_id, new.ref_kind, new.ref_id, v_ctx, new.status, least(coalesce(v_at, now()), new.occurred_at - interval '2 seconds')) on conflict do nothing;
    end if;
    if new.verb in ('progressed','rated','earned') or (new.verb = 'completed' and coalesce(new.detail->>'scope', 'course') = 'course' and new.ref_kind = 'plan') then return null; end if;
    -- initialized عند أول نشاط تعلّم، بعد التسجيل وليس معه
    if not exists (select 1 from xapi_outbox where verb = 'initialized' and trainee_id = new.trainee_id and ref_kind = new.ref_kind and ref_id = new.ref_id) then
      select occurred_at into v_at from xapi_outbox where verb = 'registered' and trainee_id = new.trainee_id and ref_kind = new.ref_kind and ref_id = new.ref_id;
      insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status, occurred_at)
        values ('initialized', new.trainee_id, new.ref_kind, new.ref_id, null, new.status, greatest(new.occurred_at - interval '1 second', coalesce(v_at, new.occurred_at) + interval '1 second')) on conflict do nothing;
    end if;
    -- إتمام المقرر للبرنامج: earned لنسخة الإفادة إن كان لها رابط عام
    if new.verb = 'completed' and coalesce(new.detail->>'scope', 'course') = 'course' then
      select * into ce from certificates where enrollment_id = new.ctx_id and not revoked;
      if ce.public_token is not null then
        insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status, occurred_at)
          values ('earned', new.trainee_id, new.ref_kind, new.ref_id, ce.id, new.status, new.occurred_at + interval '1 second') on conflict do nothing;
      end if;
      return null;
    end if;
    -- إتمام الوحدة عند إتمام كل عناصرها
    if new.verb = 'completed' and new.detail->>'scope' = 'lesson' then
      select u2.* into u from course_items i join course_units u2 on u2.id = i.unit_id where i.id = new.ctx_id;
      if u.id is not null and not exists (select 1 from course_items i where i.unit_id = u.id
           and not exists (select 1 from content_progress cp where cp.item_id = i.id and cp.trainee_id = new.trainee_id)) then
        insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status, detail, occurred_at)
          values ('completed', new.trainee_id, new.ref_kind, new.ref_id, u.id, new.status, '{"scope":"module"}', new.occurred_at) on conflict do nothing;
      end if;
    end if;
    -- progressed: يُرسل عند الزيادة فقط (قائمة التحقق: قيم متزايدة)
    v := xapi_progress(new.trainee_id, new.ref_kind, new.ref_id);
    select coalesce(max((detail->>'scaled')::numeric), 0) into v_prev from xapi_outbox where verb = 'progressed' and trainee_id = new.trainee_id and ref_kind = new.ref_kind and ref_id = new.ref_id;
    if v > v_prev then
      insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status, detail, occurred_at)
        values ('progressed', new.trainee_id, new.ref_kind, new.ref_id, new.id, new.status, jsonb_build_object('scaled', v), new.occurred_at + interval '1 second') on conflict do nothing;
    end if;
  exception when others then null;   -- لا يُعطّل أي عملية تشغيل
  end;
  return null;
end $$;
drop trigger if exists xapi_outbox_followups on xapi_outbox;
create trigger xapi_outbox_followups after insert on xapi_outbox for each row execute function xapi_followups();

-- ---------- 6) سياق العبارة ----------
create or replace function xapi_row(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o xapi_outbox; t trainees; r jsonb; ins jsonb; te uuid; k text;
begin
  select * into o from xapi_outbox where id = p_id; if o.id is null then return null; end if;
  select * into t from trainees where id = o.trainee_id;
  -- المدرب: الدفعة، ثم المحاضرة، ثم الاختبار، ثم المقرر
  if o.ref_kind = 'program' then
    select coalesce(c.teacher_id, null) into te from enrollments en join cohorts c on c.id = en.cohort_id where en.id = o.ctx_id;
    if te is null then select c.teacher_id into te from enrollments en join cohorts c on c.id = en.cohort_id
      where en.trainee_id = o.trainee_id and en.program_id = o.ref_id and en.status <> 'ملغى' order by en.created_at desc limit 1; end if;
  end if;
  if te is null then select lx.teacher_id into te from lectures lx where lx.id = o.ctx_id; end if;
  if te is null then select a.teacher_id into te from submissions sb join assignments a on a.id = sb.assignment_id where sb.id = o.ctx_id; end if;
  if te is null then select u.course_key, coalesce(i.created_by, u.created_by) into k, te from course_items i join course_units u on u.id = i.unit_id where i.id = o.ctx_id;
    if k is null then select u.course_key, u.created_by into k, te from course_units u where u.id = o.ctx_id; end if;
    if te is null and k is not null then te := (select x from course_teacher_ids(k) x limit 1); end if; end if;
  select jsonb_build_object('name', coalesce(x.full_name, ''), 'email', coalesce(tc.email, '')) into ins from teachers x left join teacher_contacts tc on tc.teacher_id = x.id where x.id = te;
  if ins is null and o.ref_kind = 'program' then
    select jsonb_build_object('name', coalesce(c.trainer, ''), 'email', '') into ins from enrollments en join cohorts c on c.id = en.cohort_id where en.id = o.ctx_id and coalesce(c.trainer, '') <> '';
  end if;
  r := jsonb_build_object('id', o.id, 'verb', o.verb, 'seq', o.seq, 'detail', o.detail, 'status', o.status, 'attempts', o.attempts, 'last_error', o.last_error,
         'occurred_at', o.occurred_at, 'created_at', o.created_at, 'sent_at', o.sent_at, 'ref_kind', o.ref_kind,
         'trainee', jsonb_build_object('id', t.id, 'national_id', t.national_id, 'full_name', t.full_name, 'phone', t.phone, 'email', t.email, 'nationality', t.nationality, 'birth_date', t.birth_date),
         'object', case when o.ref_kind = 'program'
             then (select jsonb_build_object('id', g.id, 'code', g.code, 'name', g.name, 'description', g.description, 'hours', g.hours, 'instructor', ins) from programs g where g.id = o.ref_id)
             else (select jsonb_build_object('id', pl.id, 'code', pl.id::text, 'name', pl.name, 'description', pl.summary, 'hours', pl.hours, 'instructor', ins) from plans pl where pl.id = o.ref_id) end);
  if o.verb in ('attended','watched') then
    r := r || (select jsonb_build_object('module', jsonb_build_object('key', coalesce(lx.cohort_id::text, lx.subject, '')),
      'lecture', jsonb_build_object('id', lx.id, 'title', lx.title, 'starts_at', lx.starts_at, 'minutes', lx.minutes,
        'seconds', case when o.verb = 'watched' then (select v.seconds from recording_views v where v.lecture_id = lx.id and v.trainee_id = o.trainee_id)
                        else live_attended_seconds(lx.id, o.trainee_id) end,
        'total', (select coalesce(sum(p.seconds), 0)::int from lecture_parts p where p.lecture_id = lx.id))) from lectures lx where lx.id = o.ctx_id);
  elsif o.verb = 'attempted' then
    r := r || (select jsonb_build_object('module', jsonb_build_object('key', coalesce(a.subject, '')),
      'result', jsonb_build_object('id', sb.id, 'assignment_id', a.id, 'title', a.title,
        'score', coalesce((o.detail->>'score')::numeric, sb.score, sb.best_score), 'max_score', a.max_score,
        'started_at', coalesce(o.detail->>'started_at', sb.started_at::text), 'submitted_at', coalesce(o.detail->>'submitted_at', sb.submitted_at::text),
        'attempt_no', greatest(o.seq, 1))) from submissions sb join assignments a on a.id = sb.assignment_id where sb.id = o.ctx_id);
  elsif o.verb = 'completed' and o.detail->>'scope' = 'lesson' then
    r := r || (select jsonb_build_object('item', jsonb_build_object('id', i.id, 'unit_id', u.id, 'kind', i.kind, 'title', i.title, 'unit', u.title))
      from course_items i join course_units u on u.id = i.unit_id where i.id = o.ctx_id);
  elsif o.verb = 'completed' and o.detail->>'scope' = 'module' then
    r := r || (select jsonb_build_object('unit', jsonb_build_object('id', u.id, 'title', u.title)) from course_units u where u.id = o.ctx_id);
  elsif o.verb = 'completed' then
    r := r || coalesce((select jsonb_build_object('completion', jsonb_build_object('rate', ce.rate, 'serial', ce.serial, 'issued_at', ce.issued_at)) from certificates ce where ce.enrollment_id = o.ctx_id), '{}');
  elsif o.verb = 'earned' then
    r := r || (select jsonb_build_object('certificate', jsonb_build_object('id', ce.id, 'serial', ce.serial, 'token', ce.public_token)) from certificates ce where ce.id = o.ctx_id);
  elsif o.verb = 'rated' then
    r := r || jsonb_build_object('rating', jsonb_build_object('id', o.ctx_id, 'stars', (o.detail->>'stars')::int, 'review', o.detail->>'review'));
  end if;
  return r;
end $$;

create or replace function admin_xapi_outbox(p_limit int default 300) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s settings;
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  select * into s from settings where id = 1;
  return jsonb_build_object('futurex', s.futurex, 'lms_url', coalesce(s.futurex->>'lms_url', s.checkin_url, ''),
    'rows', coalesce((select jsonb_agg(xapi_row(q.id) order by q.created_at desc) from (
      select id, created_at from xapi_outbox order by created_at desc limit greatest(1, least(coalesce(p_limit, 300), 2000))) q), '[]'::jsonb));
end $$;

-- طابور الإرسال (مفتاح الخدمة وحده، من دالة xapi-send): التسجيل أولًا ثم بترتيب وقوع الأحداث
create or replace function xapi_send_batch(p_limit int default 50) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s settings;
begin
  select * into s from settings where id = 1;
  return jsonb_build_object('futurex', s.futurex, 'lms_url', coalesce(s.futurex->>'lms_url', s.checkin_url, ''),
    'rows', coalesce((select jsonb_agg(xapi_row(q.id) order by q.ord, q.occurred_at, q.created_at) from (
      select id, occurred_at, created_at, case verb when 'registered' then 0 when 'initialized' then 1 else 2 end ord
        from xapi_outbox where status = 'pending' and attempts < 5
       order by ord, occurred_at, created_at limit greatest(1, least(coalesce(p_limit, 50), 200))) q), '[]'::jsonb));
end $$;
create or replace function xapi_mark(p_id uuid, p_status text, p_error text default null, p_statement jsonb default null) returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if p_status not in ('sent','failed','pending','skipped') then raise exception 'حالة غير صحيحة'; end if;
  update xapi_outbox set status = p_status, attempts = attempts + case when p_status in ('failed','pending') then 1 else 0 end,
    last_error = left(p_error, 500), sent_statement = coalesce(p_statement, sent_statement), sent_at = case when p_status = 'sent' then now() else sent_at end
   where id = p_id;
end $$;

-- ---------- بوابة المتدرب: ما يستحق التقييم، وتقييماته ----------
alter function portal_data(text) rename to portal_data_cx;
revoke execute on function portal_data_cx(text) from public, anon, authenticated;
create or replace function portal_data(p_role text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare base jsonb := portal_data_cx(p_role); ids uuid[];
begin
  if base is null or p_role <> 'student' then return base; end if;
  ids := array(select (x->>'id')::uuid from jsonb_array_elements(coalesce(base->'trainees', '[]')) x);
  return base || jsonb_build_object(
    'rating_due', coalesce((select jsonb_agg(d) from unnest(ids) tid, jsonb_array_elements(rating_due(tid)) d), '[]'),
    'program_ratings', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'trainee_id', r.trainee_id, 'ref_kind', r.ref_kind, 'ref_id', r.ref_id, 'stars', r.stars, 'review', r.review, 'created_at', r.created_at))
      from program_ratings r where r.trainee_id = any(ids)), '[]'));
end $$;

-- ---------- الصلاحيات ----------
revoke execute on function xapi_course_event(text, text, uuid, uuid), xapi_enqueue_attempt(), cert_public_token(), rating_due(uuid), xapi_progress(uuid, text, uuid),
  xapi_followups(), xapi_row(uuid), xapi_send_batch(int), xapi_mark(uuid, text, text, jsonb) from public, anon, authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function xapi_send_batch(int), xapi_mark(uuid, text, text, jsonb), xapi_row(uuid) to service_role'; end if; end $$;
revoke execute on function student_rate_program(jsonb), admin_program_ratings(), admin_xapi_outbox(int), portal_data(text) from public, anon;
grant execute on function student_rate_program(jsonb), admin_program_ratings(), admin_xapi_outbox(int), portal_data(text) to authenticated;
revoke execute on function public_certificate(text) from public;
grant execute on function public_certificate(text) to anon, authenticated;
