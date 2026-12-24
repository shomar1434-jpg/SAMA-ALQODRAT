-- =====================================================================
-- الخطوة DF (طلب المالك 25 ديسمبر): «راجع المدفوعات» — نوع ثالث في ملاحظات المراجعة (plan_reviews).
-- لمن يختلف مدفوعه في النظام عن كشف المركز. لا تغيّر الملاحظة مبلغًا ولا باقة ولا مدة؛ تُغلق بقرار:
-- kept «المدفوع في النظام صحيح» أو changed «صُحّحت المدفوعات» (بعد تغيّر المتبقي فعلًا بعملية فوترة).
-- إضافي فوق plan_reviews وpay_schedule.
-- =====================================================================
alter table plan_reviews drop constraint if exists plan_reviews_kind_check;
alter table plan_reviews add constraint plan_reviews_kind_check check (kind in ('plan','status','payment'));
alter table plan_reviews add column if not exists remaining_at numeric;   -- المتبقي وقت تسجيل الملاحظة

-- المتبقي على طلبات الاشتراك القائمة
create or replace function sub_remaining(p_sub uuid) returns numeric language sql stable set search_path = public as $$
  select coalesce(sum(o.total - o.paid_amount), 0) from orders o where o.subscription_id = p_sub and o.kind = 'plan' and o.cancelled_at is null;
$$;

create or replace function plan_reviews_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.plan_at := (select plan_id from subscriptions where id = new.subscription_id); new.remaining_at := sub_remaining(new.subscription_id); new.status := 'open'; return new;
  end if;
  if tg_op = 'DELETE' then raise exception 'لا تُحذف ملاحظات المراجعة'; end if;
  if old.status <> 'open' then raise exception 'الملاحظة مغلقة'; end if;
  if new.subscription_id <> old.subscription_id or new.kind <> old.kind or new.file_value <> old.file_value or new.source <> old.source or new.note <> old.note
     or new.plan_at is distinct from old.plan_at or new.remaining_at is distinct from old.remaining_at then
    raise exception 'لا تُعدَّل الملاحظة؛ تُغلق فقط';
  end if;
  return new;
end $$;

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
  if p_decision = 'changed' and r.kind = 'payment' and sub_remaining(r.subscription_id) is not distinct from r.remaining_at then
    raise exception 'لم تتغير المدفوعات بعد؛ صحّحها من عمليات البطاقة أولًا';
  end if;
  update plan_reviews set status = p_decision, resolve_note = v_n, resolved_by = auth.uid(), resolved_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function sub_remaining(uuid), plan_reviews_guard() from public, anon, authenticated;
revoke execute on function admin_resolve_plan_review(uuid, text, text) from public, anon;
grant execute on function admin_resolve_plan_review(uuid, text, text) to authenticated;
