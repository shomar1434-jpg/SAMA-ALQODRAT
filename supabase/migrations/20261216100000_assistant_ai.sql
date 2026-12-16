-- الخطوة CW (طلب المالك 16 ديسمبر): طبقة ثانية خلف مكتبة مساعد سما ↔ src/assistant_ai.js و supabase/functions/assistant-ai
-- • المكتبة تجيب أولًا في المتصفح. حين لا تجد ردًّا تستدعي الواجهة الدالة assistant-ai، وهي وحدها تستدعي assistant_ai_begin
--   بمفتاح الخدمة: يتحقق من التفعيل والحدود، ويحفظ السؤال مقنّعًا للمراجعة، ويعيد أقرب مقاطع المحتوى المنشور.
-- • المحتوى المرسل للنموذج: ردود المكتبة المفعّلة، البرامج النشطة، الباقات النشطة، والسياسات المنشورة. لا بيانات متدرب.
-- • معطّل افتراضيًا؛ يفعّله مدير النظام بعد إضافة مفتاح Anthropic في أسرار الدوال.
alter table settings add column if not exists assistant_ai_enabled boolean not null default false;
alter table settings add column if not exists assistant_ai_per_device int not null default 10 check (assistant_ai_per_device between 1 and 100);
alter table settings add column if not exists assistant_ai_per_ip int not null default 60 check (assistant_ai_per_ip between 1 and 2000);
alter table settings add column if not exists assistant_ai_daily_cap int not null default 500 check (assistant_ai_daily_cap between 1 and 20000);

create table if not exists assistant_ai_log (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  device_hash text,
  ip_hash text,
  question text not null,                     -- مقنّع (as_ai_mask): بلا أرقام طويلة ولا بريد
  sources int not null default 0,             -- عدد المقاطع التي وُجدت
  answered boolean,                           -- أجاب النموذج من المصادر؟ (null = لم يكتمل)
  redirect boolean not null default false,    -- حُوِّل إلى المركز
  mood text,
  product_kind text check (product_kind in ('program','plan')),
  product_ref uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists assistant_ai_log_day on assistant_ai_log(day);
alter table assistant_ai_log enable row level security;
revoke all on assistant_ai_log from anon, authenticated;

create or replace function as_ai_norm(t text) returns text language sql immutable set search_path = public as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(translate(lower(coalesce(t, '')), 'أإآٱىة', 'اااايه'),
         '[\u0640\u064b-\u065f]', '', 'g'), '[^0-9a-z\u0621-\u064a\u0660-\u0669\s]', ' ', 'g'), '\s+', ' ', 'g'))
$$;
create or replace function as_ai_mask(t text) returns text language sql immutable set search_path = public as $$
  select btrim(regexp_replace(regexp_replace(left(coalesce(t, ''), 650), '[0-9٠-٩][0-9٠-٩ -]{4,}[0-9٠-٩]', '•••', 'g'), '[^[:space:]@]+@[^[:space:]@]+', '•••', 'g'))
$$;

/* أقرب مقاطع المحتوى المنشور لسؤال: عدد كلمات السؤال المميزة الموجودة في المقطع */
create or replace function assistant_ai_sources(p_q text, p_n int default 5) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare toks text[];
begin
  select coalesce(array_agg(distinct w), '{}') into toks from unnest(string_to_array(as_ai_norm(p_q), ' ')) w
   where length(w) > 2 and w not in ('من','الي','عن','في','علي','هل','كيف','ما','ماذا','انا','ابي','اريد','وش','هذا','هذه','متي','كم','لو','عندكم','ممكن','السلام','عليكم');
  if cardinality(toks) = 0 then return '[]'::jsonb; end if;
  return coalesce((
    with docs as (
      select 'response'::text kind, r.id::text ref, r.title, r.answer body, as_ai_norm(r.title || ' ' || r.category || ' ' || array_to_string(r.keywords, ' ') || ' ' || r.answer) n
        from assistant_responses r where r.active and r.id <> 'unknown'
      union all
      select 'program', p.id::text, p.name,
             concat_ws(' · ', 'برنامج تدريبي', p.category, case when p.hours is not null then p.hours || ' ساعة' end,
                       case when p.duration_days is not null then p.duration_days || ' يوم' end,
                       case when p.price is not null then 'السعر ' || p.price || ' ريال' else 'السعر عند التواصل مع المركز' end,
                       case when coalesce(p.accreditation_no, '') <> '' then 'رقم الاعتماد ' || p.accreditation_no end, p.description),
             as_ai_norm(p.name || ' ' || p.category || ' ' || coalesce(p.description, ''))
        from programs p where p.active
      union all
      select 'plan', pl.id::text, pl.name,
             concat_ws(' · ', 'باقة ' || case pl.program when 'tahsili' then 'التحصيلي' else 'القدرات' end,
                       case when pl.mode = 'remote' then 'عن بُعد: قريبًا ولا يُسجَّل فيها الآن' else 'حضوري' end,
                       case pl.status when 'open' then 'التسجيل مفتوح' when 'closed' then 'التسجيل مغلق' else 'قريبًا' end,
                       pl.duration_value || ' ' || case pl.duration_unit when 'week' then 'أسبوع' when 'month' then 'شهر' else 'سنة' end,
                       case when pl.hours is not null then pl.hours || ' ساعة' end,
                       case when pl.reg_fee > 0 then 'الدفعة الأولى ' || pl.reg_fee || ' ريال' end,
                       case when pl.installments > 0 then pl.installments || ' أقساط، القسط ' || pl.installment_amount || ' ريال' end,
                       pl.summary, pl.audience, array_to_string(pl.features, '، '), array_to_string(pl.subjects, '، ')),
             as_ai_norm(pl.name || ' ' || pl.tier || ' باقه باقات ' || coalesce(pl.summary, '') || ' ' || array_to_string(pl.features, ' ') || ' ' || array_to_string(pl.subjects, ' '))
        from plans pl where pl.active
      union all
      select 'policy', po.id::text, po.title, left(po.body, 2500), as_ai_norm(po.title || ' سياسه ' || po.body)
        from current_policies(riyadh_now()::date) po
    ), scored as (
      select d.*, (select count(*) from unnest(toks) t where strpos(d.n, t) > 0) score from docs d
    )
    select jsonb_agg(jsonb_build_object('kind', kind, 'ref', ref, 'title', title, 'text', left(body, 1500)) order by score desc, title)
      from (select * from scored where score > 0 order by score desc, title limit greatest(1, least(p_n, 8))) s
  ), '[]'::jsonb);
end $$;

/* بداية سؤال: للدالة assistant-ai وحدها (مفتاح الخدمة) */
create or replace function assistant_ai_begin(p_q text, p_device text, p_ip text) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare s settings%rowtype; d date := riyadh_now()::date; q text := btrim(coalesce(p_q, ''));
        dv text := left(regexp_replace(coalesce(p_device, ''), '[^A-Za-z0-9_-]', '', 'g'), 64); h_dv text; h_ip text;
        n_dv int; n_ip int; n_all int; src jsonb; v_id uuid;
begin
  select * into s from settings where id = 1;
  if not s.assistant_ai_enabled then return jsonb_build_object('ok', false, 'reason', 'disabled'); end if;
  if length(q) < 2 or length(q) > 650 or length(dv) < 16 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  h_dv := encode(sha256(convert_to('sama-ai:' || s.daily_secret || ':d:' || dv, 'utf8')), 'hex');
  h_ip := case when btrim(coalesce(p_ip, '')) <> '' then encode(sha256(convert_to('sama-ai:' || s.daily_secret || ':' || d || ':' || btrim(p_ip), 'utf8')), 'hex') end;
  perform pg_advisory_xact_lock(hashtext('assistant_ai:' || h_dv));
  select count(*) filter (where device_hash = h_dv), count(*) filter (where h_ip is not null and ip_hash = h_ip), count(*)
    into n_dv, n_ip, n_all from assistant_ai_log where day = d;
  if n_dv >= s.assistant_ai_per_device or n_ip >= s.assistant_ai_per_ip or n_all >= s.assistant_ai_daily_cap then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  src := assistant_ai_sources(q, 5);
  insert into assistant_ai_log(day, device_hash, ip_hash, question, sources) values (d, h_dv, h_ip, as_ai_mask(q), jsonb_array_length(src)) returning id into v_id;
  return jsonb_build_object('ok', true, 'log_id', v_id, 'sources', src);
end $$;

create or replace function assistant_ai_finish(p_log uuid, p jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  update assistant_ai_log set answered = coalesce((p->>'answered')::boolean, false), redirect = coalesce((p->>'redirect')::boolean, false),
         mood = left(p->>'mood', 20),
         product_kind = case when p->>'product_kind' in ('program','plan') then p->>'product_kind' end,
         product_ref = case when coalesce(p->>'product_ref', '') ~ '^[0-9a-f-]{36}$' then (p->>'product_ref')::uuid end
   where id = p_log and answered is null;
end $$;

/* هل الطبقة مفعّلة؟ (للواجهة، بلا تفاصيل) */
create or replace function assistant_ai_status() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('enabled', assistant_ai_enabled) from settings where id = 1
$$;

/* الإدارة: الأسئلة التي لم تُجب أو حُوِّلت في آخر 60 يومًا، والإعدادات */
create or replace function admin_assistant_ai_data() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  return jsonb_build_object(
    'settings', (select jsonb_build_object('assistant_ai_enabled', assistant_ai_enabled, 'assistant_ai_per_device', assistant_ai_per_device,
                        'assistant_ai_per_ip', assistant_ai_per_ip, 'assistant_ai_daily_cap', assistant_ai_daily_cap) from settings where id = 1),
    'today', (select count(*) from assistant_ai_log where day = riyadh_now()::date),
    'total', (select count(*) from assistant_ai_log),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'question', question, 'answered', answered, 'redirect', redirect, 'mood', mood,
                        'sources', sources, 'reviewed_at', reviewed_at, 'created_at', created_at) order by created_at desc)
                 from (select * from assistant_ai_log where (answered is not true or redirect) and reviewed_at is null order by created_at desc limit 200) x), '[]'::jsonb));
end $$;
create or replace function admin_assistant_ai_review(p_id uuid) returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  update assistant_ai_log set reviewed_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;
create or replace function admin_assistant_ai_settings(p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_dev int := (p->>'assistant_ai_per_device')::int; v_ip int := (p->>'assistant_ai_per_ip')::int; v_cap int := (p->>'assistant_ai_daily_cap')::int;
begin
  if not is_full_admin() then raise exception 'غير مصرح'; end if;
  if not (v_dev between 1 and 100) then raise exception 'أسئلة الجهاز في اليوم بين 1 و100'; end if;
  if not (v_ip between 1 and 2000) then raise exception 'أسئلة الشبكة في اليوم بين 1 و2000'; end if;
  if not (v_cap between 1 and 20000) then raise exception 'السقف اليومي العام بين 1 و20000'; end if;
  update settings set assistant_ai_enabled = coalesce((p->>'assistant_ai_enabled')::boolean, false), assistant_ai_per_device = v_dev,
         assistant_ai_per_ip = v_ip, assistant_ai_daily_cap = v_cap where id = 1;
  return (select jsonb_build_object('assistant_ai_enabled', assistant_ai_enabled, 'assistant_ai_per_device', assistant_ai_per_device,
                 'assistant_ai_per_ip', assistant_ai_per_ip, 'assistant_ai_daily_cap', assistant_ai_daily_cap) from settings where id = 1);
end $$;

create or replace function assistant_ai_purge() returns int language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  delete from assistant_ai_log where created_at < now() - interval '60 days';
  get diagnostics n = row_count; return n;
end $$;

revoke execute on function as_ai_norm(text), as_ai_mask(text), assistant_ai_sources(text, int), assistant_ai_begin(text, text, text),
  assistant_ai_finish(uuid, jsonb), assistant_ai_purge(), assistant_ai_status(), admin_assistant_ai_data(), admin_assistant_ai_review(uuid),
  admin_assistant_ai_settings(jsonb) from public, anon, authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then
  execute 'grant execute on function assistant_ai_begin(text, text, text), assistant_ai_finish(uuid, jsonb) to service_role'; end if; end $$;
grant execute on function assistant_ai_status() to anon, authenticated;
grant execute on function admin_assistant_ai_data(), admin_assistant_ai_review(uuid), admin_assistant_ai_settings(jsonb) to authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sama-assistant-ai-purge', '20 1 * * *', 'select public.assistant_ai_purge()');
  end if;
end $$;
