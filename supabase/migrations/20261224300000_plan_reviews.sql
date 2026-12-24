-- =====================================================================
-- الخطوة DD (طلب المالك 24 ديسمبر): «تأكد من الباقة» — مراجعة لا تغيّر شيئًا.
-- عند مطابقة كشف خارجي مع النظام تُسجَّل الفروق في الباقة أو حالة الاشتراك ملاحظاتٍ للمراجعة،
-- تظهر لمسؤول الفوترة والمالك ومدير النظام. لا يتغير الاشتراك ولا الباقة ولا المدة:
-- المراجِع يؤكد «الباقة في النظام صحيحة» أو يغيّرها بالطريق المعتاد (تغيير الباقة) ثم يغلق الملاحظة.
-- لا حذف؛ الإغلاق بملاحظة ومنفّذ ووقت. إضافي فوق finance_ledger.
-- =====================================================================

create table if not exists plan_reviews (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references subscriptions(id) on delete cascade,
  kind text not null default 'plan' check (kind in ('plan','status')),
  file_value text not null default '',          -- ما ورد في الكشف (اسم الباقة أو «قائم»)
  source text not null default '',              -- مصدر الكشف، مثل «ملخص المبالغ المتبقية ديسمبر 2026»
  note text not null default '',
  plan_at uuid,                                 -- الباقة في النظام وقت تسجيل الملاحظة
  status text not null default 'open' check (status in ('open','kept','changed')),
  resolve_note text not null default '',
  resolved_by uuid, resolved_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  unique (subscription_id, kind, source)
);
create index if not exists plan_reviews_open on plan_reviews (status) where status = 'open';
alter table plan_reviews enable row level security;
revoke all on plan_reviews from anon, authenticated;

create or replace function plan_reviews_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.plan_at := (select plan_id from subscriptions where id = new.subscription_id); new.status := 'open'; return new; end if;
  if tg_op = 'DELETE' then raise exception 'لا تُحذف ملاحظات المراجعة'; end if;
  if old.status <> 'open' then raise exception 'الملاحظة مغلقة'; end if;
  if new.subscription_id <> old.subscription_id or new.kind <> old.kind or new.file_value <> old.file_value or new.source <> old.source or new.note <> old.note or new.plan_at is distinct from old.plan_at then
    raise exception 'لا تُعدَّل الملاحظة؛ تُغلق فقط';
  end if;
  return new;
end $$;
drop trigger if exists plan_reviews_guard on plan_reviews;
create trigger plan_reviews_guard before insert or update or delete on plan_reviews for each row execute function plan_reviews_guard();

do $$ begin
  if exists (select 1 from pg_proc where proname = 'audit_row') then
    drop trigger if exists audit_plan_reviews on plan_reviews;
    create trigger audit_plan_reviews after insert or update on plan_reviews for each row execute function audit_row();
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'sama_internal' and p.proname = 'signal_data_change') then
    drop trigger if exists signal_data_change on plan_reviews;
    create trigger signal_data_change after insert or update or delete on public.plan_reviews for each row execute function sama_internal.signal_data_change();
  end if;
end $$;

-- القراءة: المسؤول (ومسؤول الفوترة) — بلا هوية ولا جوال؛ تُربط بالاشتراك في الواجهة
create or replace function plan_reviews_data() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_admin() or is_finance()) then raise exception 'غير مصرح'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'subscription_id', r.subscription_id, 'trainee_id', s.trainee_id, 'plan_id', s.plan_id, 'plan_at', r.plan_at,
      'kind', r.kind, 'file_value', r.file_value, 'source', r.source, 'note', r.note, 'status', r.status, 'resolve_note', r.resolve_note,
      'resolved_by', r.resolved_by, 'resolved_at', r.resolved_at, 'created_at', r.created_at) order by r.status <> 'open', r.created_at)
    from plan_reviews r join subscriptions s on s.id = r.subscription_id), '[]');
end $$;

-- الإغلاق: kept = الباقة في النظام صحيحة؛ changed = غُيّرت بالطريق المعتاد (يُتحقق أن الباقة تغيّرت بعد الملاحظة)
create or replace function admin_resolve_plan_review(p_id uuid, p_decision text, p_note text) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r plan_reviews; v_n text := left(btrim(coalesce(p_note, '')), 300); s subscriptions;
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  if p_decision not in ('kept','changed') then raise exception 'قرار غير صالح'; end if;
  select * into r from plan_reviews where id = p_id for update;
  if r.id is null then raise exception 'الملاحظة غير موجودة'; end if;
  if r.status <> 'open' then raise exception 'الملاحظة مغلقة'; end if;
  if length(v_n) < 3 then raise exception 'اكتب ملاحظة المراجعة'; end if;
  select * into s from subscriptions where id = r.subscription_id;
  if p_decision = 'changed' and r.kind = 'plan' and s.plan_id is not distinct from r.plan_at then
    raise exception 'لم تتغير الباقة بعد؛ غيّرها من «تغيير الباقة» أولًا';
  end if;
  update plan_reviews set status = p_decision, resolve_note = v_n, resolved_by = auth.uid(), resolved_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function billing_ops() returns text[] language sql immutable set search_path = public as $$
  select array['admin_receive_payment','admin_confirm_payment','admin_add_payment','admin_change_plan','admin_cancel_order','admin_refund','admin_void_refund',
               'admin_set_discount','admin_save_order_meta','admin_save_trainee','admin_save_subscription','admin_import_legacy','admin_review_order',
               'admin_attach_receipt','admin_invoice_receipt','admin_order_provisional',
               'admin_save_expense','admin_void_expense','admin_expense_receipt','admin_cert_fee','admin_resolve_plan_review'];
$$;

revoke execute on function plan_reviews_data(), admin_resolve_plan_review(uuid, text, text) from public, anon;
grant execute on function plan_reviews_data(), admin_resolve_plan_review(uuid, text, text) to authenticated;
revoke execute on function plan_reviews_guard() from public, anon, authenticated;
revoke execute on function billing_ops() from public, anon, authenticated;
