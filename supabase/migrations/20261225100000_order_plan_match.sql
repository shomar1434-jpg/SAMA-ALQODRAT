-- =====================================================================
-- الخطوة DH (طلب المالك 25 ديسمبر): أمر الشراء مطابق للباقة دائمًا، والتصحيح المالي لإدارة الفوترة والمالك ومدير النظام فقط.
-- 1) orders_match_plan: قيمة أمر شراء الباقة = سعر الباقة − خصم له سبب مكتوب. الأعلى من السعر، أو الأقل بلا سبب، مرفوض.
-- 2) subscriptions_plan_guard: باقة اشتراك له أمر شراء قائم لا تتغير وحدها، بل مع أمره (تغيير الباقة أو التصحيح).
-- 3) admin_fix_order: تصحيح الباقة وأمر الشراء معًا في عملية واحدة؛ المدة تبقى كما هي إلا باختيار صريح، ولا يُعدّ ترقية.
-- الصفوف القديمة غير المطابقة لا تتغير بالترحيل؛ تظهر في المراجعة حتى يصححها المسؤول.
-- =====================================================================
create or replace function plan_price(p_plan uuid) returns numeric language sql stable set search_path = public as $$
  select round(reg_fee + installments * installment_amount, 2) from plans where id = p_plan;
$$;

create or replace function orders_match_plan() returns trigger language plpgsql set search_path = public as $$
declare v numeric;
begin
  if new.kind <> 'plan' or new.subscription_id is null or new.cancelled_at is not null or new.approval = 'rejected' then return new; end if;
  select plan_price(s.plan_id) into v from subscriptions s where s.id = new.subscription_id;
  if v is null then return new; end if;
  if new.total > v + 0.005 then raise exception 'قيمة أمر الشراء (%) أعلى من سعر الباقة (%)؛ صحّح الباقة مع أمر الشراء', trim_scale(new.total), trim_scale(v); end if;
  if new.total < v - 0.005 and length(btrim(coalesce(new.discount_note, ''))) < 3 then
    raise exception 'قيمة أمر الشراء (%) أقل من سعر الباقة (%)؛ اكتب سبب الخصم أو صحّح الباقة', trim_scale(new.total), trim_scale(v); end if;
  new.discount := round(greatest(v - new.total, 0), 2);
  return new;
end $$;
drop trigger if exists orders_match_plan on orders;
create trigger orders_match_plan before insert or update of total, discount, subscription_id on orders for each row execute function orders_match_plan();

create or replace function subscriptions_plan_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if new.plan_id is distinct from old.plan_id and coalesce(current_setting('app.plan_change', true), '') <> '1'
     and exists (select 1 from orders o where o.subscription_id = new.id and o.kind = 'plan' and o.cancelled_at is null and o.approval <> 'rejected') then
    raise exception 'للاشتراك أمر شراء قائم؛ غيّر الباقة من «تغيير الباقة» أو «تصحيح الباقة وأمر الشراء» ليتغيرا معًا';
  end if;
  return new;
end $$;
drop trigger if exists subscriptions_plan_guard on subscriptions;
create trigger subscriptions_plan_guard before update of plan_id on subscriptions for each row execute function subscriptions_plan_guard();

create or replace function admin_change_plan(p_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare o orders; s subscriptions; pl plans; old plans; v_total numeric; v_end date; v_sur numeric; v_reason text := btrim(coalesce(p->>'reason',''));
begin
  if not is_full_admin() then raise exception 'تغيير الباقة لإدارة الفوترة والمالك ومدير النظام'; end if;
  select * into o from orders where id = p_id for update;
  if o.id is null then raise exception 'الطلب غير موجود'; end if;
  if o.kind <> 'plan' or o.subscription_id is null then raise exception 'تغيير الباقة لطلبات الباقات فقط'; end if;
  if o.cancelled_at is not null then raise exception 'الطلب ملغى'; end if;
  if o.approval = 'rejected' then raise exception 'الطلب مرفوض'; end if;
  select * into s from subscriptions where id = o.subscription_id for update;
  if s.id is null or s.status = 'cancelled' then raise exception 'الاشتراك ملغى'; end if;
  select * into pl from plans where id = nullif(p->>'plan_id','')::uuid and active;
  if pl.id is null then raise exception 'اختر الباقة'; end if;
  if pl.mode = 'remote' or pl.status = 'coming_soon' then raise exception 'هذه الباقة غير متاحة بعد'; end if;
  if pl.id = s.plan_id then raise exception 'هذه باقته الحالية'; end if;
  if length(v_reason) < 3 then raise exception 'اكتب سبب تغيير الباقة'; end if;
  if exists (select 1 from subscriptions x where x.id <> s.id and x.trainee_id = s.trainee_id and x.plan_id = pl.id and x.status in ('pending','active')) then raise exception 'للمتدرب اشتراك قائم في هذه الباقة'; end if;
  v_total := round(coalesce(nullif(p->>'total','')::numeric, pl.reg_fee + pl.installments * pl.installment_amount), 2);
  if v_total < 0 then raise exception 'اكتب الإجمالي الجديد'; end if;
  select * into old from plans where id = s.plan_id;
  v_end := case when s.start_date is null then null else shift_sessions(s.section, sub_end(pl.id, s.start_date), coalesce(s.extra_sessions, 0)) end;
  perform set_config('app.plan_change', '1', true);
  update subscriptions set plan_id = pl.id, subjects = pl.subjects, end_date = v_end, upgraded_at = now(), prev_plan_id = old.id,
    status = case when s.start_date is null then 'pending' when v_end < riyadh_now()::date then 'ended' else 'active' end where id = s.id;
  perform set_config('app.plan_change', '', true);
  update orders set title = plan_title(pl), total = v_total, due_now = least(due_now, v_total),
    discount_note = case when v_total >= plan_price(pl.id) then '' when btrim(coalesce(discount_note, '')) = '' then left(v_reason, 200) else discount_note end where id = p_id;
  v_sur := greatest(0, o.paid_amount - v_total);
  perform order_event(p_id, 'plan_changed', auth.uid()::text, 'من ' || plan_title(old) || ' إلى ' || plan_title(pl) || ' · الإجمالي ' || trim_scale(v_total)::text || ' ريال'
    || case when v_sur > 0 then ' · فائض ' || trim_scale(v_sur)::text || ' ريال' else '' end || ' · ' || left(v_reason, 200));
  return jsonb_build_object('ok', true, 'surplus', v_sur);
end $$;

-- p: {plan_id, discount, discount_note, dates:'keep'|'plan', reason}
create or replace function admin_fix_order(p_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare o orders; s subscriptions; pl plans; old plans; v_price numeric; v_disc numeric := round(coalesce(nullif(p->>'discount','')::numeric, 0), 2); v_total numeric; v_sur numeric; v_end date;
  v_reason text := left(btrim(coalesce(p->>'reason','')), 200); v_note text := left(btrim(coalesce(p->>'discount_note','')), 200); v_closed int;
begin
  if not is_full_admin() then raise exception 'التصحيح المالي لإدارة الفوترة والمالك ومدير النظام'; end if;
  select * into o from orders where id = p_id for update;
  if o.id is null then raise exception 'الطلب غير موجود'; end if;
  if o.kind <> 'plan' or o.subscription_id is null then raise exception 'التصحيح لطلبات الباقات فقط'; end if;
  if o.cancelled_at is not null or o.approval = 'rejected' then raise exception 'الطلب ملغى أو مرفوض'; end if;
  select * into s from subscriptions where id = o.subscription_id for update;
  if s.id is null or s.status = 'cancelled' then raise exception 'الاشتراك ملغى'; end if;
  select * into pl from plans where id = nullif(p->>'plan_id','')::uuid;
  if pl.id is null then raise exception 'اختر الباقة الصحيحة'; end if;
  if pl.id <> s.plan_id and (not pl.active or pl.mode = 'remote' or pl.status = 'coming_soon') then raise exception 'هذه الباقة غير متاحة بعد'; end if;
  if length(v_reason) < 3 then raise exception 'اكتب سبب التصحيح'; end if;
  if pl.id <> s.plan_id and exists (select 1 from subscriptions x where x.id <> s.id and x.trainee_id = s.trainee_id and x.plan_id = pl.id and x.status in ('pending','active')) then raise exception 'للمتدرب اشتراك قائم في هذه الباقة'; end if;
  v_price := plan_price(pl.id);
  if v_disc < 0 or v_disc >= v_price then raise exception 'الخصم من صفر إلى أقل من سعر الباقة'; end if;
  if v_disc > 0 and length(v_note) < 3 then raise exception 'اكتب سبب الخصم'; end if;
  v_total := round(v_price - v_disc, 2);
  select * into old from plans where id = s.plan_id;
  v_end := s.end_date;
  if p->>'dates' = 'plan' and s.start_date is not null then v_end := shift_sessions(s.section, sub_end(pl.id, s.start_date), coalesce(s.extra_sessions, 0)); end if;
  if pl.id <> s.plan_id or v_end is distinct from s.end_date then
    perform set_config('app.plan_change', '1', true);
    update subscriptions set plan_id = pl.id, subjects = pl.subjects, end_date = v_end,
      status = case when v_end is not distinct from s.end_date then s.status when v_end < riyadh_now()::date then 'ended' else 'active' end where id = s.id;
    perform set_config('app.plan_change', '', true);
  end if;
  update orders set title = plan_title(pl), total = v_total, due_now = least(due_now, v_total), discount_note = case when v_disc > 0 then v_note else '' end where id = p_id;
  v_sur := greatest(0, o.paid_amount - v_total);
  perform order_event(p_id, 'plan_corrected', auth.uid()::text, case when pl.id <> old.id then 'من ' || plan_title(old) || ' إلى ' || plan_title(pl) else plan_title(pl) end
    || ' · الإجمالي من ' || trim_scale(o.total) || ' إلى ' || trim_scale(v_total) || ' ريال' || case when v_disc > 0 then ' · خصم ' || trim_scale(v_disc) || ' (' || v_note || ')' else '' end
    || case when v_end is distinct from s.end_date then ' · النهاية من ' || coalesce(s.end_date::text, '—') || ' إلى ' || v_end else '' end
    || case when v_sur > 0 then ' · فائض ' || trim_scale(v_sur) || ' ريال' else '' end || ' · ' || v_reason);
  update plan_reviews set status = case when plan_at is distinct from pl.id then 'changed' else 'kept' end, resolve_note = v_reason, resolved_by = auth.uid(), resolved_at = now()
    where subscription_id = s.id and kind = 'plan' and status = 'open';
  get diagnostics v_closed = row_count;
  return jsonb_build_object('ok', true, 'total', v_total, 'surplus', v_sur, 'end_date', v_end, 'closed', v_closed);
end $$;

create or replace function admin_save_order_meta(p_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare o orders; v_total numeric := round(coalesce((p->>'total')::numeric, 0), 2); v_note text := left(btrim(coalesce(p->>'discount_note','')), 200);
begin
  if not is_full_admin() then raise exception 'تعديل الرسوم لإدارة الفوترة والمالك ومدير النظام'; end if;
  select * into o from orders where id = p_id for update;
  if o.id is null then raise exception 'الطلب غير موجود'; end if;
  if v_total <= 0 then raise exception 'اكتب إجمالي الرسوم'; end if;
  if v_total < o.paid_amount then raise exception 'الإجمالي أقل من المدفوع'; end if;
  update orders set total = v_total, due_now = least(due_now, v_total), discount_note = v_note where id = p_id;
  perform order_event(p_id, 'edited', auth.uid()::text, v_total::text || ' ريال' || case when v_note <> '' then ' · ' || v_note else '' end);
  return jsonb_build_object('ok', true);
end $$;

create or replace function admin_resolve_plan_review(p_id uuid, p_decision text, p_note text) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r plan_reviews; v_n text := left(btrim(coalesce(p_note, '')), 300); s subscriptions;
begin
  if not is_full_admin() then raise exception 'إغلاق المراجعة لإدارة الفوترة والمالك ومدير النظام'; end if;
  if p_decision not in ('kept','changed') then raise exception 'قرار غير صالح'; end if;
  select * into r from plan_reviews where id = p_id for update;
  if r.id is null then raise exception 'الملاحظة غير موجودة'; end if;
  if r.status <> 'open' then raise exception 'الملاحظة مغلقة'; end if;
  if length(v_n) < 3 then raise exception 'اكتب ملاحظة المراجعة'; end if;
  select * into s from subscriptions where id = r.subscription_id;
  if r.kind = 'plan' and s.status <> 'cancelled' and exists (select 1 from orders o where o.subscription_id = s.id and o.kind = 'plan' and o.cancelled_at is null and o.approval <> 'rejected'
      and (o.total > plan_price(s.plan_id) + 0.005 or (o.total < plan_price(s.plan_id) - 0.005 and length(btrim(coalesce(o.discount_note, ''))) < 3))) then
    raise exception 'أمر الشراء لا يطابق الباقة؛ صحّحه من «تصحيح الباقة وأمر الشراء» فتُغلق الملاحظة معه';
  end if;
  if p_decision = 'changed' and r.kind = 'plan' and s.plan_id is not distinct from r.plan_at then
    raise exception 'لم تتغير الباقة بعد؛ غيّرها من «تصحيح الباقة وأمر الشراء» أولًا';
  end if;
  if p_decision = 'changed' and r.kind = 'payment' and sub_remaining(r.subscription_id) is not distinct from r.remaining_at then
    raise exception 'لم تتغير المدفوعات بعد؛ صحّحها من عمليات البطاقة أولًا';
  end if;
  update plan_reviews set status = p_decision, resolve_note = v_n, resolved_by = auth.uid(), resolved_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- الخصم يُحسب من سعر الباقة نفسه
create or replace function admin_set_discount(p_id uuid, p_amount numeric, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare o orders; v_amt numeric := round(coalesce(p_amount, -1), 2); v_base numeric; v_total numeric; v_reason text := left(btrim(coalesce(p_reason,'')), 200);
begin
  if not is_full_admin() then raise exception 'الخصم لإدارة الفوترة ومدير النظام'; end if;
  select * into o from orders where id = p_id for update;
  if o.id is null then raise exception 'الطلب غير موجود'; end if;
  if o.cancelled_at is not null or o.approval = 'rejected' then raise exception 'الطلب ملغى أو مرفوض'; end if;
  if v_amt < 0 then raise exception 'اكتب مبلغ الخصم بالريال (صفر لإلغائه)'; end if;
  if length(v_reason) < 3 then raise exception 'اكتب سبب الخصم'; end if;
  -- الإجمالي قبل الخصم: سعر الباقة (أو الإجمالي + الخصم المسجّل إن كان أكبر)، فيشمل خصم الاستيراد السابق ولا يتضاعف
  v_base := coalesce((select plan_price(s.plan_id) from subscriptions s where s.id = o.subscription_id and o.kind = 'plan'), round(o.total + o.discount, 2));
  if v_amt >= v_base then raise exception 'الخصم يساوي الرسوم أو يتجاوزها'; end if;
  v_total := round(v_base - v_amt, 2);
  if v_total < o.paid_amount then raise exception 'الإجمالي بعد الخصم أقل من المدفوع (%)', o.paid_amount; end if;
  update orders set discount = v_amt, total = v_total, due_now = least(due_now, v_total), discount_note = case when v_amt > 0 then v_reason else '' end where id = p_id;
  perform order_event(p_id, 'discount', auth.uid()::text, 'خصم ' || v_amt || ' ريال · ' || v_reason);
  return jsonb_build_object('ok', true, 'total', v_total, 'discount', v_amt);
end $$;

-- الاستيراد: الصف الذي لا يطابق إجماليه سعر باقته (بلا سبب خصم) يُتخطى بسببه ولا يوقف بقية الصفوف
create or replace function admin_import_legacy(p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare q jsonb;
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 then raise exception 'لا صفوف للاستيراد؛ اختر الملف من جديد'; end if;
  select jsonb_agg(case when v.price is not null and nullif(r->>'total','') is not null
      and ((r->>'total')::numeric > v.price + 0.005 or ((r->>'total')::numeric < v.price - 0.005 and length(btrim(coalesce(r->>'discount_note', ''))) < 3))
    then jsonb_set(r, '{errors}', coalesce(nullif(r->'errors', 'null'), '[]') || to_jsonb('إجمالي الرسوم لا يطابق سعر الباقة (' || trim_scale(v.price) || ')؛ اكتب سبب الخصم أو صحّح الباقة'::text)) else r end order by i)
  into q from jsonb_array_elements(p) with ordinality e(r, i) left join lateral (select plan_price(nullif(r->>'plan_id','')::uuid) price) v on true;
  return admin_import_legacy_base(q);
end $$;

create or replace function billing_ops() returns text[] language sql immutable set search_path = public as $$
  select array['admin_receive_payment','admin_confirm_payment','admin_add_payment','admin_change_plan','admin_cancel_order','admin_refund','admin_void_refund',
    'admin_set_discount','admin_save_order_meta','admin_save_trainee','admin_save_subscription','admin_import_legacy','admin_review_order',
    'admin_attach_receipt','admin_invoice_receipt','admin_order_provisional',
    'admin_save_expense','admin_void_expense','admin_expense_receipt','admin_cert_fee','admin_resolve_plan_review','admin_set_schedule','admin_fix_order'];
$$;

revoke execute on function plan_price(uuid), orders_match_plan(), subscriptions_plan_guard(), billing_ops() from public, anon, authenticated;
revoke execute on function admin_fix_order(uuid, jsonb), admin_change_plan(uuid, jsonb), admin_save_order_meta(uuid, jsonb), admin_resolve_plan_review(uuid, text, text), admin_import_legacy(jsonb) from public, anon;
grant execute on function admin_fix_order(uuid, jsonb), admin_change_plan(uuid, jsonb), admin_save_order_meta(uuid, jsonb), admin_resolve_plan_review(uuid, text, text), admin_import_legacy(jsonb) to authenticated;

-- تسمية الدور «إدارة الفوترة والمدفوعات» (تصلح للجنسين): تصحيح نص الرفض فقط في دوال سابقة، والصلاحيات تبقى كما هي
do $do$
declare r record;
begin
  for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('admin_save_expense','admin_void_expense','admin_cert_fee','admin_set_schedule') and p.prosrc like '%لمسؤول الفوترة%' loop
    execute replace(pg_get_functiondef(r.oid), 'لمسؤول الفوترة', 'لإدارة الفوترة');
  end loop;
end $do$;
