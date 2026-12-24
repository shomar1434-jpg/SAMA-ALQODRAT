-- =====================================================================
-- الخطوة DB — دور «مسؤول الفوترة» وجدول الفوترة وتذكير القسط (طلب المالك 24 ديسمبر)
-- • الدور finance: لا يرى من المنصة إلا الفوترة والمدفوعات. is_admin() يستثنيه، فكل سياسات RLS
--   وكل دوال الإدارة ترفضه تلقائيًا. يقرأ ما يلزمه من finance_data() وحدها، وينفّذ عمليات الفوترة
--   عبر billing_op() التي تفتح «سياق الفوترة» داخل المعاملة نفسها لعملية من قائمة ثابتة فقط.
-- • صلاحياته (قرار المالك): تأكيد السداد والاستلام وإصدار الفاتورة، والخصم بالريال مع سبب مكتوب،
--   والإلغاء والاسترداد بسبب مكتوب. كل عملية تُسجَّل باسم منفّذها ودوره في audit_logs (audit_row).
-- • يمنح الدورَ المالكُ وحده بعد إعادة إدخال كلمة المرور.
-- • استحقاق القسط يوم 27 من كل شهر ميلادي، والتذكير يوم 26 (بنص المالك) في البوابة، وتجهيز الإرسال
--   الآلي من رقم المركز (WhatsApp Cloud API) يُفعَّل بأسرار الخادم دون تعديل.
-- مطابق لـ src/billing_grid_logic.js و LocalStore.
-- =====================================================================

-- ---------- الدور ----------
alter table admins drop constraint if exists admins_role_check;
alter table admins add constraint admins_role_check check (role in ('owner','full','staff','finance'));
alter table admin_invites drop constraint if exists admin_invites_role_check;
alter table admin_invites add constraint admin_invites_role_check check (role in ('full','staff','finance'));

-- سياق الفوترة: إعداد محلي للمعاملة يضعه billing_op وحده (لا تصل الواجهة إلى set_config)
create or replace function billing_ctx() returns boolean language sql stable set search_path = public as $$
  select coalesce(current_setting('app.billing_ctx', true), '') = '1';
$$;
create or replace function is_finance() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid() and active and role = 'finance');
$$;
-- مسؤول الفوترة ليس «مسؤولًا» إلا داخل سياق الفوترة
create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid() and active and (role <> 'finance' or billing_ctx()));
$$;
create or replace function is_full_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(admin_role() in ('owner','full') or (admin_role() = 'finance' and billing_ctx()), false);
$$;
-- الإلغاء والاسترداد يعتمدهما المالك، ومسؤول الفوترة داخل سياقها (قرار المالك)
create or replace function is_owner() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(admin_role() = 'owner' or (admin_role() = 'finance' and billing_ctx()), false);
$$;
-- المالك الحقيقي (لا يتأثر بسياق الفوترة) لمنح الأدوار
create or replace function is_true_owner() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(admin_role() = 'owner', false);
$$;

-- الإضافة: «مدير نظام كامل» و«مسؤول الفوترة» يمنحهما المالك وحده بعد إعادة التحقق
create or replace function admin_add(p_email text, p_name text, p_role text default 'staff') returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare e text := lower(btrim(coalesce(p_email,''))); u uuid; r text := coalesce(nullif(p_role,''), 'staff');
begin
  if billing_ctx() or not is_full_admin() then raise exception 'إدارة المسؤولين لمدير النظام فقط'; end if;
  if r not in ('full','staff','finance') then raise exception 'دور غير صالح'; end if;
  if r in ('full','finance') and not is_true_owner() then raise exception 'منح هذا الدور للمالك الأساسي وحده'; end if;
  if r in ('full','finance') and not recent_password_auth() then raise exception 'أعد إدخال كلمة المرور لتأكيد منح الصلاحيات'; end if;
  if e !~ '^\S+@\S+\.\S+$' then raise exception 'اكتب بريدًا صحيحًا'; end if;
  if length(btrim(coalesce(p_name,''))) < 3 then raise exception 'اكتب اسم المسؤول'; end if;
  select id into u from auth.users where lower(email) = e and email_confirmed_at is not null;
  if u is not null and exists (select 1 from admins where user_id = u) then raise exception 'هذا البريد له حساب مسؤول؛ فعّله أو عدّل دوره من القائمة'; end if;
  if u is not null then
    insert into admins(user_id, email, name, role, created_by) values (u, e, btrim(p_name), r, auth.uid());
  else
    insert into admin_invites(email, name, invited_by, role) values (e, btrim(p_name), auth.uid(), r)
      on conflict (email) do update set name = excluded.name, role = excluded.role, invited_by = excluded.invited_by;
  end if;
  return jsonb_build_object('ok', true, 'pending', u is null);
end $$;

create or replace function admin_set_role(p_id uuid, p_role text, p_reason text default '') returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare t admins;
begin
  if not is_true_owner() then raise exception 'تغيير الأدوار للمالك الأساسي وحده'; end if;
  if p_role not in ('full','staff','finance') then raise exception 'دور غير صالح'; end if;
  select * into t from admins where user_id = p_id;
  if t.user_id is null then raise exception 'الحساب غير موجود'; end if;
  if t.user_id = auth.uid() or t.role = 'owner' then raise exception 'لا يُغيَّر دور المالك الأساسي'; end if;
  if length(btrim(coalesce(p_reason,''))) < 3 then raise exception 'اكتب سبب التغيير'; end if;
  if p_role in ('full','finance') and not recent_password_auth() then raise exception 'أعد إدخال كلمة المرور لتأكيد منح الصلاحيات'; end if;
  update admins set role = p_role, role_reason = btrim(p_reason), updated_at = now() where user_id = t.user_id;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- الخصم بالريال مع سبب مكتوب ----------
alter table orders add column if not exists discount numeric(12,2) not null default 0 check (discount >= 0);

-- p_amount = إجمالي الخصم الجديد للطلب؛ الإجمالي = (سعر الباقة أو الإجمالي قبل الخصم) − الخصم، ولا يقل عن المدفوع
create or replace function admin_set_discount(p_id uuid, p_amount numeric, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare o orders; v_amt numeric := round(coalesce(p_amount, -1), 2); v_base numeric; v_total numeric; v_reason text := left(btrim(coalesce(p_reason,'')), 200);
begin
  if not is_full_admin() then raise exception 'الخصم لمسؤول الفوترة ومدير النظام'; end if;
  select * into o from orders where id = p_id for update;
  if o.id is null then raise exception 'الطلب غير موجود'; end if;
  if o.cancelled_at is not null or o.approval = 'rejected' then raise exception 'الطلب ملغى أو مرفوض'; end if;
  if v_amt < 0 then raise exception 'اكتب مبلغ الخصم بالريال (صفر لإلغائه)'; end if;
  if length(v_reason) < 3 then raise exception 'اكتب سبب الخصم'; end if;
  -- الإجمالي قبل الخصم: سعر الباقة (أو الإجمالي + الخصم المسجّل إن كان أكبر)، فيشمل خصم الاستيراد السابق ولا يتضاعف
  v_base := round(greatest(o.total + o.discount, coalesce((select p.reg_fee + p.installments * p.installment_amount from subscriptions s join plans p on p.id = s.plan_id where s.id = o.subscription_id), 0)), 2);
  if v_amt >= v_base then raise exception 'الخصم يساوي الرسوم أو يتجاوزها'; end if;
  v_total := round(v_base - v_amt, 2);
  if v_total < o.paid_amount then raise exception 'الإجمالي بعد الخصم أقل من المدفوع (%)', o.paid_amount; end if;
  update orders set discount = v_amt, total = v_total, due_now = least(due_now, v_total), discount_note = case when v_amt > 0 then v_reason else '' end where id = p_id;
  perform order_event(p_id, 'discount', auth.uid()::text, 'خصم ' || v_amt || ' ريال · ' || v_reason);
  return jsonb_build_object('ok', true, 'total', v_total, 'discount', v_amt);
end $$;

-- ---------- تنفيذ عمليات الفوترة (قائمة ثابتة) ----------
create or replace function billing_ops() returns text[] language sql immutable set search_path = public as $$
  select array['admin_receive_payment','admin_confirm_payment','admin_add_payment','admin_change_plan','admin_cancel_order','admin_refund','admin_void_refund',
               'admin_set_discount','admin_save_order_meta','admin_save_trainee','admin_save_subscription','admin_import_legacy','admin_review_order',
               'admin_attach_receipt','admin_invoice_receipt','admin_order_provisional'];
$$;
create or replace function billing_op(p_op text, p_args jsonb default '{}') returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_oid oid; v_ret oid; parts text[] := '{}'; a record; r jsonb;
begin
  if not (is_admin() or is_finance()) then raise exception 'غير مصرح بهذه العملية'; end if;
  if p_op is null or not (p_op = any(billing_ops())) then raise exception 'عملية غير متاحة لقسم الفوترة'; end if;
  if p_args is null or jsonb_typeof(p_args) <> 'object' then raise exception 'مدخلات غير صالحة'; end if;
  select p.oid, p.prorettype into v_oid, v_ret from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_op;
  if v_oid is null then raise exception 'العملية غير موجودة'; end if;
  for a in select n.nm, format_type(t.ty, null) ty from unnest((select proargnames from pg_proc where oid = v_oid)) with ordinality n(nm, i)
             join unnest((select proargtypes::oid[] from pg_proc where oid = v_oid)) with ordinality t(ty, j) on t.j = n.i loop
    if p_args ? a.nm then
      parts := parts || case when a.ty = 'jsonb' then format('%I => $1->%L', a.nm, a.nm) else format('%I => ($1->>%L)::%s', a.nm, a.nm, a.ty) end;
    end if;
  end loop;
  perform set_config('app.billing_ctx', '1', true);
  execute format('select to_jsonb(public.%I(%s))', p_op, array_to_string(parts, ', ')) into r using p_args;
  perform set_config('app.billing_ctx', '', true);
  return r;
end $$;

-- ---------- بيانات قسم الفوترة (ما يلزم الفوترة فقط) ----------
create or replace function finance_data() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_admin() or is_finance()) then raise exception 'غير مصرح'; end if;
  return jsonb_build_object(
    'trainees', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'national_id', national_id, 'full_name', full_name, 'phone', phone, 'guardian_phone', guardian_phone,
                  'email', email, 'gender', gender, 'is_test', is_test, 'created_at', created_at)) from trainees), '[]'),
    'plans', coalesce((select jsonb_agg(to_jsonb(p) order by p.sort) from plans p), '[]'),
    'subscriptions', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'ref', ref, 'trainee_id', trainee_id, 'plan_id', plan_id, 'section', section, 'status', status,
                  'start_date', start_date, 'end_date', end_date, 'created_at', created_at, 'track_from', track_from,
                  'extra_sessions', to_jsonb(s)->'extra_sessions', 'upgraded_at', to_jsonb(s)->'upgraded_at', 'prev_plan_id', to_jsonb(s)->'prev_plan_id')) from subscriptions s), '[]'),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) order by o.created_at desc) from orders o), '[]'),
    'order_events', coalesce((select jsonb_agg(to_jsonb(e) order by e.at) from order_events e), '[]'),
    'invoices', coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at desc) from invoices i), '[]'),
    'programs', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'code', code, 'category', category, 'price', price)) from programs), '[]'),
    'cohorts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'program_id', program_id, 'number', number)) from cohorts), '[]'),
    'enrollments', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'trainee_id', trainee_id, 'cohort_id', cohort_id, 'status', status, 'created_at', created_at)) from enrollments), '[]'),
    'settings', coalesce((select jsonb_build_object('id', 1, 'bank', s.bank, 'require_order_approval', s.require_order_approval) from settings s where id = 1), '{}'),
    'actors', coalesce((select jsonb_agg(jsonb_build_object('id', user_id, 'name', name, 'role', role)) from admins), '[]'),
    'notifications', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'date', date, 'to', "to", 'trainee_id', trainee_id, 'kind', kind, 'dedupe_key', dedupe_key, 'read_at', read_at))
                  from notifications where kind = 'installment' and date >= riyadh_now()::date - 70), '[]'),
    'wa_outbox', coalesce((select jsonb_agg(to_jsonb(w)) from wa_outbox w where w.due_date >= riyadh_now()::date - 70), '[]'));
end $$;

-- أسماء المسؤولين لعرض «نُفّذت بواسطة» في سجل الطلب وجدول الفوترة
create or replace function admin_actor_names() returns jsonb language sql stable security definer set search_path = public as $$
  select case when is_admin() or is_finance() then coalesce((select jsonb_agg(jsonb_build_object('id', user_id, 'name', name, 'role', role)) from admins), '[]') else '[]'::jsonb end;
$$;

-- ---------- تذكير القسط: الاستحقاق يوم 27 من كل شهر، والتذكير يوم 26 ----------
create table if not exists wa_outbox (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  trainee_id uuid,
  due_date date not null,
  phone text not null,
  "to" text not null check ("to" in ('trainee','guardian')),
  amount numeric(12,2) not null,
  status text not null default 'pending' check (status in ('pending','sent','failed')),
  error text not null default '',
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (order_id, phone, due_date)
);
alter table wa_outbox enable row level security;
drop policy if exists wa_outbox_admin on wa_outbox;
create policy wa_outbox_admin on wa_outbox for select to authenticated using (is_admin());

create or replace function inst_due_date(d date) returns date language sql immutable set search_path = public as $$
  select case when extract(day from d) <= 27 then date_trunc('month', d)::date + 26 else (date_trunc('month', d) + interval '1 month')::date + 26 end;
$$;
create or replace function inst_tier_name(p_tier text, p_name text) returns text language sql immutable set search_path = public as $$
  select case p_tier when 'basic' then 'الأساسية' when 'silver' then 'الفضية' when 'gold' then 'الذهبية' when 'diamond' then 'الماسية' when 'custom' then 'خصصناها لك' else coalesce(p_name, '') end;
$$;
-- نص المالك حرفيًا (مطابق لـ instMessage في src/billing_grid_logic.js)
create or replace function inst_message(p_to text, p_plan text, p_amount numeric) returns text language sql immutable set search_path = public as $$
  select case when p_to = 'guardian' then 'عزيزي ولي الأمر' else 'عزيزي المتدرب' end || E'\n'
      || 'نذكرك بقرب موعد الدفعة المستحقة عليكم للمركز' || E'\n'
      || 'عن باقة القدرات (' || p_plan || ')' || E'\n'
      || 'بمبلغ القسط (' || trim(to_char(round(p_amount, 2), 'FM999999990.##'), '.') || ' ريال) للدفعة المستحقة' || E'\n'
      || 'مع جزيل شكرنا و تقديرنا' || E'\n'
      || 'قسم التحصيل - مركز سما القدرات للتدريب';
$$;
-- من عليه قسط يستحق في تاريخ p_due: طلب باقة موافق عليه، غير ملغى، عليه متبقٍ، وليس حسابًا تجريبيًا
create or replace function inst_due_rows(p_due date) returns table(order_id uuid, trainee_id uuid, full_name text, phone text, guardian_phone text, plan text, amount numeric)
language sql stable security definer set search_path = public as $$
  select o.id, t.id, t.full_name, t.phone, t.guardian_phone, inst_tier_name(p.tier, p.name),
         round(least(greatest(o.total - o.paid_amount, 0), case when coalesce(p.installment_amount, 0) > 0 then p.installment_amount else o.total - o.paid_amount end), 2)
    from orders o join subscriptions s on s.id = o.subscription_id join plans p on p.id = s.plan_id join trainees t on t.id = o.trainee_id
   where o.kind = 'plan' and o.approval = 'approved' and o.cancelled_at is null and s.status <> 'cancelled'
     and o.total - o.paid_amount > 0.005 and not coalesce(t.is_test, false)
     and (s.created_at::date <= p_due);
$$;
create or replace function run_installment_reminders(p_now timestamp default null) returns int language plpgsql volatile security definer set search_path = public as $$
declare n timestamp := coalesce(p_now, riyadh_now()); d date := n::date; v_due date := d + 1; x int := 0; y int;
begin
  if extract(day from v_due) <> 27 or extract(hour from n) < 9 then return 0; end if;
  insert into notifications(date, sender, "to", trainee_id, kind, text, dedupe_key)
    select d, 'system', w.rcp, r.trainee_id, 'installment', inst_message(w.rcp, r.plan, r.amount), 'inst:' || w.rcp || ':' || r.order_id || ':' || v_due
      from inst_due_rows(v_due) r cross join (values ('student'), ('guardian')) w(rcp)
     where w.rcp = 'student' or exists (select 1 from guardian_links l where l.status = 'verified' and l.trainee_id = r.trainee_id)
    on conflict (dedupe_key) do nothing;
  get diagnostics x = row_count;
  -- طابور الإرسال من رقم المركز (يرسله Edge Function wa-remind حين تُضبط أسرار واتساب)
  insert into wa_outbox(order_id, trainee_id, due_date, phone, "to", amount)
    select r.order_id, r.trainee_id, v_due, ph.phone, ph.rcp, r.amount from inst_due_rows(v_due) r
      cross join lateral (values (r.phone, 'trainee'), (r.guardian_phone, 'guardian')) ph(phone, rcp)
     where ph.phone ~ '^05[0-9]{8}$' and (ph.rcp = 'trainee' or ph.phone is distinct from r.phone)
    on conflict do nothing;
  get diagnostics y = row_count;
  return x + y;
end $$;

-- للدالة الخادمية wa-remind (مفتاح الخدمة وحده): الطابور المعلّق والنص
create or replace function wa_outbox_pending(p_limit int default 200) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'phone', w.phone, 'to', w."to", 'plan', inst_tier_name(p.tier, p.name), 'amount', w.amount,
           'text', inst_message(w."to", inst_tier_name(p.tier, p.name), w.amount))), '[]')
    from (select * from wa_outbox where status = 'pending' and due_date >= riyadh_now()::date order by created_at limit greatest(1, least(p_limit, 500))) w
    join orders o on o.id = w.order_id join subscriptions s on s.id = o.subscription_id join plans p on p.id = s.plan_id
   where o.cancelled_at is null and o.total - o.paid_amount > 0.005;
$$;
create or replace function wa_outbox_mark(p_id uuid, p_ok boolean, p_error text default '') returns void language sql volatile security definer set search_path = public as $$
  update wa_outbox set status = case when p_ok then 'sent' else 'failed' end, sent_at = case when p_ok then now() end, error = left(coalesce(p_error, ''), 300) where id = p_id;
$$;

do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'sama-installment-reminders';
    perform cron.schedule('sama-installment-reminders', '12 * 26 * *', 'select public.run_installment_reminders()');
  end if;
end $$;

-- ---------- الصلاحيات ----------
revoke execute on function billing_ctx(), billing_ops(), is_true_owner(), inst_due_rows(date), run_installment_reminders(timestamp),
  wa_outbox_pending(int), wa_outbox_mark(uuid, boolean, text), inst_due_date(date), inst_tier_name(text, text), inst_message(text, text, numeric) from public, anon, authenticated;
revoke execute on function admin_set_discount(uuid, numeric, text), billing_op(text, jsonb), finance_data(), is_finance(), admin_actor_names() from public, anon;
grant execute on function admin_set_discount(uuid, numeric, text), billing_op(text, jsonb), finance_data(), is_finance(), admin_actor_names() to authenticated;
grant execute on function is_admin(), is_full_admin(), is_owner() to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function wa_outbox_pending(int), wa_outbox_mark(uuid, boolean, text) to service_role;
  end if;
end $$;
