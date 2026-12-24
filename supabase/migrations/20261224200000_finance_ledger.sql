-- =====================================================================
-- الخطوة DC — المصروفات ورسوم الشهادات وتقارير الإيرادات والمصروفات (طلب المالك 24 ديسمبر)
-- • كل مبلغ يخرج من المركز يُسجَّل: النوع، والتاريخ والوقت، والمبلغ، وطريقة الدفع، وسبب مكتوب إلزامي
--   («لماذا خرج المبلغ»)، والارتباط الاختياري بباقة أو دفعة برنامج، والإيصال اختياريًا، وباسم من أدخله.
--   لا حد اعتماد (قرار المالك). السجل لا يُحذف ولا يُعدَّل؛ الخطأ يُلغى بسبب مكتوب ويبقى ظاهرًا.
-- • أنواع المصروفات قائمة ثابتة، و«أخرى» تسمح بكتابة النوع يدويًا ويُحفظ للمرات التالية (قرار المالك).
-- • رسوم إصدار الشهادات متغيرة كل مرة: طلب من نوع certificate بالبيان والمبلغ المكتوبين، ثم يُستلم
--   ويُصدر بفاتورته عبر admin_receive_payment كبقية الطلبات.
-- • المدخلات غير خاضعة للضريبة حاليًا (قرار المالك): الفواتير مستند داخلي.
-- مطابق لـ src/ledger_logic.js و LocalStore.
-- =====================================================================

-- ---------- أنواع المصروفات ----------
create table if not exists expense_types (
  name text primary key check (length(btrim(name)) between 2 and 60),
  builtin boolean not null default false,
  sort int not null default 100,
  created_by uuid,
  created_at timestamptz not null default now()
);
alter table expense_types enable row level security;
drop policy if exists expense_types_admin on expense_types;
create policy expense_types_admin on expense_types for select to authenticated using (is_admin());
insert into expense_types(name, builtin, sort) values
  ('إيجار', true, 1), ('كهرباء وماء', true, 2), ('أجور مدربين', true, 3), ('رواتب', true, 4), ('تسويق', true, 5),
  ('أدوات ومطبوعات', true, 6), ('صيانة', true, 7), ('رسوم حكومية', true, 8), ('ضيافة', true, 9)
on conflict (name) do nothing;

-- ---------- المصروفات ----------
create sequence if not exists expense_number_seq;
create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  spent_at timestamptz not null,
  amount numeric(12,2) not null check (amount > 0),
  type text not null check (length(btrim(type)) between 2 and 60),
  reason text not null check (length(btrim(reason)) >= 3),
  method text not null default 'cash' check (method in ('transfer','pos','cash','other')),
  ref text not null default '',
  link_kind text not null default 'general' check (link_kind in ('general','plan','cohort')),
  link_id uuid,
  has_receipt boolean not null default false,
  status text not null default 'active' check (status in ('active','void')),
  void_reason text not null default '',
  voided_at timestamptz,
  voided_by uuid,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists expenses_spent_idx on expenses(spent_at);
create table if not exists expense_receipts (
  expense_id uuid primary key references expenses(id) on delete restrict,
  data text not null check (length(data) <= 1500000),
  created_at timestamptz not null default now()
);
alter table expenses enable row level security;
alter table expense_receipts enable row level security;
drop policy if exists expenses_admin on expenses;
create policy expenses_admin on expenses for select to authenticated using (is_admin());
-- لا حذف، ولا تعديل إلا الإلغاء بسببه
create or replace function expenses_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then raise exception 'سجل المصروفات لا يُحذف؛ ألغِ المصروف بسبب مكتوب'; end if;
  if (to_jsonb(new) - array['status','void_reason','voided_at','voided_by','has_receipt']) <> (to_jsonb(old) - array['status','void_reason','voided_at','voided_by','has_receipt']) then
    raise exception 'المصروف المسجَّل لا يُعدَّل؛ ألغِه وسجّل الصحيح'; end if;
  if old.status = 'void' and new.status <> 'void' then raise exception 'المصروف الملغى لا يُعاد'; end if;
  return new;
end $$;
drop trigger if exists expenses_guard on expenses;
create trigger expenses_guard before update or delete on expenses for each row execute function expenses_guard();
drop trigger if exists expense_receipts_no_delete on expense_receipts;
create trigger expense_receipts_no_delete before delete on expense_receipts for each row execute function orders_no_delete();

do $$ begin
  if exists (select 1 from pg_proc where proname = 'audit_row') then
    drop trigger if exists audit_expenses on expenses;
    create trigger audit_expenses after insert or update on expenses for each row execute function audit_row();
    drop trigger if exists audit_expense_types on expense_types;
    create trigger audit_expense_types after insert or update or delete on expense_types for each row execute function audit_row();
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'sama_internal' and p.proname = 'signal_data_change') then
    drop trigger if exists signal_data_change on expenses;
    create trigger signal_data_change after insert or update or delete on public.expenses for each row execute function sama_internal.signal_data_change();
  end if;
end $$;

-- p: {spent_at, amount, type, other_type?, reason, method, ref, link_kind, link_id, receipt?}
create or replace function admin_save_expense(p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_type text := btrim(coalesce(p->>'type', '')); v_amt numeric := round(coalesce(nullif(p->>'amount', '')::numeric, 0), 2);
        v_reason text := left(btrim(coalesce(p->>'reason', '')), 500); v_at timestamptz; v_kind text := coalesce(nullif(p->>'link_kind', ''), 'general');
        v_link uuid := nullif(p->>'link_id', '')::uuid; v_rc text := nullif(p->>'receipt', ''); e expenses;
begin
  if not is_full_admin() then raise exception 'تسجيل المصروفات لمسؤول الفوترة ومدير النظام'; end if;
  if v_type = 'أخرى' then v_type := btrim(coalesce(p->>'other_type', '')); end if;
  if length(v_type) < 2 or length(v_type) > 60 then raise exception 'اكتب نوع المصروف'; end if;
  if v_amt <= 0 then raise exception 'اكتب مبلغ المصروف'; end if;
  if v_amt > 10000000 then raise exception 'المبلغ غير منطقي'; end if;
  if length(v_reason) < 3 then raise exception 'اكتب لماذا خرج المبلغ'; end if;
  v_at := coalesce(nullif(p->>'spent_at', '')::timestamptz, now());
  if v_at > now() + interval '10 minutes' then raise exception 'تاريخ المصروف في المستقبل'; end if;
  if v_at < now() - interval '3 years' then raise exception 'تاريخ المصروف قديم جدًا'; end if;
  if coalesce(p->>'method', 'cash') not in ('transfer','pos','cash','other') then raise exception 'طريقة دفع غير صالحة'; end if;
  if v_kind not in ('general','plan','cohort') then raise exception 'ارتباط غير صالح'; end if;
  if v_kind = 'general' then v_link := null;
  elsif v_kind = 'plan' and not exists (select 1 from plans where id = v_link) then raise exception 'الباقة غير موجودة';
  elsif v_kind = 'cohort' and not exists (select 1 from cohorts where id = v_link) then raise exception 'الدفعة غير موجودة'; end if;
  if v_rc is not null and (v_rc !~ '^data:image/(jpeg|png|webp);base64,' or length(v_rc) > 1500000) then raise exception 'صورة الإيصال غير صالحة'; end if;
  insert into expense_types(name, builtin, created_by) values (v_type, false, auth.uid()) on conflict (name) do nothing;
  insert into expenses(number, spent_at, amount, type, reason, method, ref, link_kind, link_id, has_receipt, created_by)
    values ('EXP-' || to_char(riyadh_now(), 'YYYY') || '-' || lpad(nextval('expense_number_seq')::text, 6, '0'), v_at, v_amt, v_type, v_reason,
            coalesce(p->>'method', 'cash'), left(btrim(coalesce(p->>'ref', '')), 80), v_kind, v_link, v_rc is not null, auth.uid())
    returning * into e;
  if v_rc is not null then insert into expense_receipts(expense_id, data) values (e.id, v_rc); end if;
  return jsonb_build_object('ok', true, 'id', e.id, 'number', e.number);
end $$;

create or replace function admin_void_expense(p_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare e expenses; v_r text := left(btrim(coalesce(p_reason, '')), 300);
begin
  if not is_full_admin() then raise exception 'إلغاء المصروف لمسؤول الفوترة ومدير النظام'; end if;
  select * into e from expenses where id = p_id for update;
  if e.id is null then raise exception 'المصروف غير موجود'; end if;
  if e.status = 'void' then raise exception 'المصروف ملغى مسبقًا'; end if;
  if length(v_r) < 3 then raise exception 'اكتب سبب الإلغاء'; end if;
  update expenses set status = 'void', void_reason = v_r, voided_at = now(), voided_by = auth.uid() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function admin_expense_receipt(p_id uuid) returns text language plpgsql stable security definer set search_path = public as $$
begin
  if not is_full_admin() then raise exception 'غير مصرح'; end if;
  return (select data from expense_receipts where expense_id = p_id);
end $$;

-- ---------- رسوم إصدار الشهادات (متغيرة كل مرة) ----------
alter table orders drop constraint if exists orders_kind_check;
alter table orders add constraint orders_kind_check check (kind in ('program','plan','certificate'));

-- p: {trainee_id, label, amount}: ينشئ طلبًا موافقًا عليه بالبيان والمبلغ، ثم يُستلم من admin_receive_payment
create or replace function admin_cert_fee(p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_t uuid := nullif(p->>'trainee_id', '')::uuid; v_label text := left(btrim(coalesce(p->>'label', '')), 120);
        v_amt numeric := round(coalesce(nullif(p->>'amount', '')::numeric, 0), 2); v_id uuid; v_no text;
begin
  if not is_full_admin() then raise exception 'رسوم الشهادات لمسؤول الفوترة ومدير النظام'; end if;
  if v_t is null or not exists (select 1 from trainees where id = v_t) then raise exception 'اختر المتدرب'; end if;
  if length(v_label) < 3 then raise exception 'اكتب بيان الشهادة'; end if;
  if v_amt <= 0 or v_amt > 100000 then raise exception 'اكتب رسم الإصدار بالريال'; end if;
  v_no := 'SAMA-' || to_char(riyadh_now(), 'YYYY') || '-' || lpad(nextval('order_number_seq')::text, 6, '0');
  insert into orders(number, trainee_id, kind, title, total, due_now, approval)
    values (v_no, v_t, 'certificate', 'رسوم إصدار شهادة: ' || v_label, v_amt, v_amt, 'approved') returning id into v_id;
  perform order_event(v_id, 'created', auth.uid()::text, 'رسوم إصدار شهادة');
  return jsonb_build_object('ok', true, 'order_id', v_id, 'number', v_no);
end $$;

-- ---------- قائمة عمليات قسم الفوترة وبياناته ----------
create or replace function billing_ops() returns text[] language sql immutable set search_path = public as $$
  select array['admin_receive_payment','admin_confirm_payment','admin_add_payment','admin_change_plan','admin_cancel_order','admin_refund','admin_void_refund',
               'admin_set_discount','admin_save_order_meta','admin_save_trainee','admin_save_subscription','admin_import_legacy','admin_review_order',
               'admin_attach_receipt','admin_invoice_receipt','admin_order_provisional',
               'admin_save_expense','admin_void_expense','admin_expense_receipt','admin_cert_fee'];
$$;

create or replace function finance_ledger() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_admin() or is_finance()) then raise exception 'غير مصرح'; end if;
  return jsonb_build_object(
    'expenses', coalesce((select jsonb_agg(to_jsonb(e) order by e.spent_at desc) from expenses e), '[]'),
    'expense_types', coalesce((select jsonb_agg(to_jsonb(t) order by t.sort, t.name) from expense_types t), '[]'));
end $$;

revoke execute on function admin_save_expense(jsonb), admin_void_expense(uuid, text), admin_expense_receipt(uuid), admin_cert_fee(jsonb), finance_ledger() from public, anon;
grant execute on function admin_save_expense(jsonb), admin_void_expense(uuid, text), admin_expense_receipt(uuid), admin_cert_fee(jsonb), finance_ledger() to authenticated;
revoke execute on function expenses_guard() from public, anon, authenticated;
revoke execute on function billing_ops() from public, anon, authenticated;
