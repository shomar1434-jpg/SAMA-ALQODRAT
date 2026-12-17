-- الخطوة CQ (طلب المالك 11 ديسمبر): التجهيز للربط مع المنصة الوطنية للتعليم الإلكتروني FutureX بمعيار xAPI — البيانات والطابور بوضع المعاينة.
-- كل ما هنا إضافي ولا يغيّر سلوكًا قائمًا: الحقول الجديدة لا تُطلب إلا في برنامج أو باقة تعلّمها الإدارة «مرخّص إلكترونيًا»،
-- والطابور لا يرسل شيئًا (الإرسال في خطوة لاحقة عبر Edge Function بعد حصول المركز على بيانات الربط).
-- ↔ src/xapi_logic.js (needsElearning، checkElearning، xapiOutboxLocal، buildRegistered)

-- 1) الحقول
alter table trainees add column if not exists nationality text check (nationality is null or length(nationality) <= 40);
alter table programs add column if not exists elearning_licensed boolean not null default false;
alter table plans    add column if not exists elearning_licensed boolean not null default false;
alter table settings add column if not exists futurex jsonb not null default '{"mode":"preview"}'::jsonb;
alter table settings drop constraint if exists settings_futurex_mode;
alter table settings add constraint settings_futurex_mode check (coalesce(futurex->>'mode','preview') in ('preview','sandbox','production'));

-- بريد المدرب في جدول مستقل للإدارة وحدها، فلا يصل إلى بيانات البوابات التي تعرض المدربين للمتدربين
create table if not exists teacher_contacts (
  teacher_id uuid primary key references teachers(id) on delete cascade,
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  updated_at timestamptz not null default now()
);
alter table teacher_contacts enable row level security;
drop policy if exists teacher_contacts_admin on teacher_contacts;
create policy teacher_contacts_admin on teacher_contacts for all to authenticated using ((select is_admin())) with check ((select is_admin()));

-- 2) تحقق التسجيل في البرامج المرخّصة إلكترونيًا: الجنسية والبريد وتاريخ الميلاد إلزامية ↔ checkElearning
create or replace function reg_elearning_check(p jsonb) returns boolean language plpgsql stable set search_path = public, extensions as $$
declare el boolean := false; b date; e text := lower(btrim(coalesce(p->>'email','')));
begin
  begin
    if coalesce(p->>'plan_id','') <> '' then
      select elearning_licensed into el from plans where id = (p->>'plan_id')::uuid;
    elsif coalesce(p->>'package_id','') <> '' then
      select exists (select 1 from packages k join programs g on g.id = any(k.program_ids) where k.id = (p->>'package_id')::uuid and g.elearning_licensed) into el;
    elsif coalesce(p->>'program_id','') <> '' then
      select elearning_licensed into el from programs where id = (p->>'program_id')::uuid;
    end if;
  exception when others then el := false;     -- معرّف غير صالح: تتولاه دالة التسجيل نفسها برسالتها
  end;
  if not coalesce(el, false) then return false; end if;
  if btrim(coalesce(p->>'nationality','')) = '' then raise exception 'الجنسية مطلوبة للتسجيل في هذا البرنامج'; end if;
  if length(btrim(p->>'nationality')) > 40 then raise exception 'الجنسية غير صحيحة'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'البريد الإلكتروني مطلوب للتسجيل في هذا البرنامج'; end if;
  begin b := nullif(p->>'birth_date','')::date; exception when others then b := null; end;
  if b is null then raise exception 'تاريخ الميلاد مطلوب للتسجيل في هذا البرنامج'; end if;
  return true;
end $$;
revoke execute on function reg_elearning_check(jsonb) from public, anon, authenticated;

-- أغلفة التسجيل: الجسم نفسه في …_reg_daily_limit.sql مع سطر التحقق وحفظ الجنسية (تُكمَّل إن كانت فارغة فقط، كحماية الهوية)
CREATE OR REPLACE FUNCTION public.register_trainee(p jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions'
AS $function$
declare v boolean := reg_minor_consent(p); el boolean := reg_elearning_check(p); r jsonb;
begin
  perform reg_rate_gate(p, 'program');
  r := register_trainee_noconsent(p);
  if v then update trainees set guardian_consent_at = coalesce(guardian_consent_at, now())
            where national_id = translate(trim(coalesce(p->>'national_id','')), '٠١٢٣٤٥٦٧٨٩', '0123456789'); end if;
  if el then update trainees set nationality = coalesce(nullif(nationality,''), btrim(p->>'nationality'))
            where national_id = translate(trim(coalesce(p->>'national_id','')), '٠١٢٣٤٥٦٧٨٩', '0123456789'); end if;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.register_subscription(p jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions'
AS $function$
declare v boolean := reg_minor_consent(p); el boolean := reg_elearning_check(p); r jsonb;
begin
  perform reg_rate_gate(p, 'plan');
  r := register_subscription_noconsent(p);
  if v then update trainees set guardian_consent_at = coalesce(guardian_consent_at, now())
            where national_id = translate(trim(coalesce(p->>'national_id','')), '٠١٢٣٤٥٦٧٨٩', '0123456789'); end if;
  if el then update trainees set nationality = coalesce(nullif(nationality,''), btrim(p->>'nationality'))
            where national_id = translate(trim(coalesce(p->>'national_id','')), '٠١٢٣٤٥٦٧٨٩', '0123456789'); end if;
  perform pl_link(p);
  return r;
end $function$;
grant execute on function register_trainee(jsonb), register_subscription(jsonb) to anon, authenticated;

-- 3) الإدارة: الجنسية (admin_save_trainee لا يعرفها) وبريد المدرب
create or replace function admin_set_nationality(p_id uuid, p_value text) returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  if length(btrim(coalesce(p_value,''))) > 40 then raise exception 'الجنسية غير صحيحة'; end if;
  update trainees set nationality = nullif(btrim(coalesce(p_value,'')), '') where id = p_id;
  if not found then raise exception 'المتدرب غير موجود'; end if;
  return jsonb_build_object('ok', true);
end $$;
create or replace function admin_set_teacher_email(p_id uuid, p_email text) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare e text := lower(btrim(coalesce(p_email,'')));
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  if not exists (select 1 from teachers where id = p_id) then raise exception 'المدرب غير موجود'; end if;
  if e = '' then delete from teacher_contacts where teacher_id = p_id; return jsonb_build_object('ok', true); end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'بريد المدرب غير صحيح'; end if;
  insert into teacher_contacts(teacher_id, email) values (p_id, e)
    on conflict (teacher_id) do update set email = excluded.email, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function admin_set_nationality(uuid, text), admin_set_teacher_email(uuid, text) from public, anon;
grant execute on function admin_set_nationality(uuid, text), admin_set_teacher_email(uuid, text) to authenticated;

-- 4) طابور xAPI: حدث لكل تسجيل في برنامج أو باقة مرخّصة إلكترونيًا (لغير الحسابات التجريبية).
-- العبارة نفسها تُبنى عند العرض أو الإرسال من سياق الحدث، فما تكمله الإدارة لاحقًا (بريد، جنسية) يظهر فيها.
create table if not exists xapi_outbox (
  id uuid primary key default gen_random_uuid(),           -- يصبح معرّف العبارة عند الإرسال فلا تتكرر
  verb text not null check (verb in ('registered','initialized','attended','watched','attempted','completed','progressed','earned','rated')),
  trainee_id uuid not null references trainees(id) on delete cascade,
  ref_kind text not null check (ref_kind in ('program','plan')),
  ref_id uuid not null,                                     -- البرنامج أو الباقة
  ctx_id uuid,                                              -- التسجيل أو الاشتراك
  status text not null default 'preview' check (status in ('preview','pending','sent','failed','skipped')),
  attempts int not null default 0, last_error text, sent_statement jsonb, sent_at timestamptz,
  occurred_at timestamptz not null default now(), created_at timestamptz not null default now(),
  unique (verb, trainee_id, ref_kind, ref_id)
);
create index if not exists xapi_outbox_status on xapi_outbox(status, created_at);
alter table xapi_outbox enable row level security;
drop policy if exists xapi_outbox_admin on xapi_outbox;
create policy xapi_outbox_admin on xapi_outbox for select to authenticated using ((select is_admin()));

create or replace function xapi_initial_status() returns text language sql stable security definer set search_path = public as $$
  select case when coalesce((select futurex->>'mode' from settings where id = 1), 'preview') = 'preview' then 'preview' else 'pending' end;
$$;
create or replace function xapi_enqueue_enrollment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from programs where id = new.program_id and elearning_licensed)
     and not coalesce((select is_test from trainees where id = new.trainee_id), false) then
    insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status)
      values ('registered', new.trainee_id, 'program', new.program_id, new.id, xapi_initial_status())
      on conflict (verb, trainee_id, ref_kind, ref_id) do nothing;
  end if;
  return new;
end $$;
create or replace function xapi_enqueue_subscription() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from plans where id = new.plan_id and elearning_licensed)
     and not coalesce((select is_test from trainees where id = new.trainee_id), false) then
    insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status)
      values ('registered', new.trainee_id, 'plan', new.plan_id, new.id, xapi_initial_status())
      on conflict (verb, trainee_id, ref_kind, ref_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists xapi_enrollment_registered on enrollments;
create trigger xapi_enrollment_registered after insert on enrollments for each row execute function xapi_enqueue_enrollment();
drop trigger if exists xapi_subscription_registered on subscriptions;
create trigger xapi_subscription_registered after insert on subscriptions for each row execute function xapi_enqueue_subscription();
revoke execute on function xapi_initial_status(), xapi_enqueue_enrollment(), xapi_enqueue_subscription() from public, anon, authenticated;

-- سياق كل حدث للعرض في لوحة الإدارة وبناء العبارة (↔ xapiOutboxLocal)؛ لا يُعاد السجل المدني للمدرب ولا جواله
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
                      'instructor', (select jsonb_build_object('name', coalesce(te.full_name, c.trainer, ''), 'email', coalesce(tc.email, ''))
                                       from enrollments en join cohorts c on c.id = en.cohort_id
                                       left join teachers te on te.id = c.teacher_id left join teacher_contacts tc on tc.teacher_id = te.id
                                      where en.id = o.ctx_id))
                      from programs g where g.id = o.ref_id)
                 else (select jsonb_build_object('id', pl.id, 'code', pl.id::text, 'name', pl.name, 'description', pl.summary, 'hours', pl.hours, 'instructor', null)
                         from plans pl where pl.id = o.ref_id) end) r
      from xapi_outbox o join trainees t on t.id = o.trainee_id
      order by o.created_at desc limit greatest(1, least(coalesce(p_limit, 300), 2000))) q), '[]'::jsonb));
end $$;
revoke execute on function admin_xapi_outbox(int) from public, anon;
grant execute on function admin_xapi_outbox(int) to authenticated;
