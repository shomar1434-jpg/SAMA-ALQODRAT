-- =====================================================================
-- الخطوة DE (قرار المالك 24 ديسمبر): توزيع المتبقي على الشهور.
-- • 300 ريال فأقل دفعة واحدة؛ والأكثر يُوزَّع على الشهور بقسط الباقة المعتمد في plans.installment_amount
--   (الفضية والذهبية والماسية 250 شهريًا، و«خصصناها لك» قسط واحد 400)، والباقي في آخر شهر.
-- • مسؤولة الفوترة تعدّل الشهور والمبالغ لكل متدرب (admin_set_schedule)، ومجموعها = المتبقي.
-- • orders.pay_schedule = {base: المدفوع وقت التوزيع, rows:[{due, amount}]}؛ ما يُدفع بعده يُسقط الدفعات بالترتيب.
-- • التذكير يوم 26 بمبلغ الدفعة المستحقة (وما تأخر قبلها) من التوزيع.
-- لا يمس الاشتراكات ولا مددها. مطابق لـ src/pay_schedule.js.
-- =====================================================================
alter table orders add column if not exists pay_schedule jsonb;

create or replace function pay_chunk(p_inst numeric) returns numeric language sql immutable set search_path = public as $$
  select case when coalesce(p_inst, 0) > 0 then p_inst else 250 end;
$$;
create or replace function pay_auto(p_rem numeric, p_first date, p_chunk numeric) returns jsonb language plpgsql immutable set search_path = public as $$
declare r jsonb := '[]'; m numeric := round(coalesce(p_rem, 0), 2); d date := p_first; a numeric;
begin
  while m > 0.005 loop
    a := case when m <= 300 then m else least(m, p_chunk) end;
    r := r || jsonb_build_array(jsonb_build_object('due', d, 'amount', a));
    m := round(m - a, 2); d := (d + interval '1 month')::date;
  end loop;
  return r;
end $$;
-- الدفعات القائمة للطلب بعد إسقاط ما دُفع، ومجموعها دائمًا = المتبقي (يستوعب الخصم وتغيير الباقة)
create or replace function pay_plan(o orders, p_inst numeric, p_today date) returns jsonb language plpgsql stable set search_path = public as $$
declare rem numeric := round(greatest(o.total - o.paid_amount, 0), 2); used numeric; r jsonb := '[]'; x jsonb; a numeric; s numeric := 0; last date;
begin
  if rem <= 0.005 or o.cancelled_at is not null then return '[]'; end if;
  if o.pay_schedule is null then return pay_auto(rem, inst_due_date(p_today), pay_chunk(p_inst)); end if;
  used := greatest(o.paid_amount - (o.pay_schedule->>'base')::numeric, 0);
  for x in select * from jsonb_array_elements(o.pay_schedule->'rows') loop
    a := (x->>'amount')::numeric; last := (x->>'due')::date;
    if used >= a then used := used - a; continue; end if;
    a := least(a - used, rem - s); used := 0;
    if a > 0.005 then r := r || jsonb_build_array(jsonb_build_object('due', last, 'amount', round(a, 2))); s := s + a; end if;
  end loop;
  if rem - s > 0.005 then r := r || pay_auto(rem - s, greatest((last + interval '1 month')::date, inst_due_date(p_today)), pay_chunk(p_inst)); end if;
  return r;
end $$;

-- أول استلام على طلب بلا توزيع: تبدأ الدفعات من 27 الشهر التالي، فلا يُذكَّر من دفع في الشهر نفسه
create or replace function orders_pay_schedule() returns trigger language plpgsql set search_path = public as $$
declare v_inst numeric;
begin
  if new.kind = 'plan' and new.pay_schedule is null and new.cancelled_at is null and new.paid_amount > old.paid_amount and new.total - new.paid_amount > 0.005 then
    select p.installment_amount into v_inst from subscriptions s join plans p on p.id = s.plan_id where s.id = new.subscription_id;
    new.pay_schedule := jsonb_build_object('base', new.paid_amount, 'rows',
      pay_auto(new.total - new.paid_amount, (date_trunc('month', riyadh_now()) + interval '1 month')::date + 26, pay_chunk(v_inst)));
  end if;
  return new;
end $$;
drop trigger if exists orders_pay_schedule on orders;
create trigger orders_pay_schedule before update of paid_amount on orders for each row execute function orders_pay_schedule();

-- التوزيع اليدوي: p_rows = [{due, amount}] يوم 27 من كل شهر؛ null يعيد التوزيع التلقائي
create or replace function admin_set_schedule(p_id uuid, p_rows jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare o orders; rem numeric; x jsonb; d date; a numeric; prev date; s numeric := 0; r jsonb := '[]'; t date := riyadh_now()::date; txt text := ''; v_inst numeric;
begin
  if not is_full_admin() then raise exception 'توزيع الدفعات لمسؤول الفوترة ومدير النظام'; end if;
  select * into o from orders where id = p_id for update;
  if o.id is null then raise exception 'الطلب غير موجود'; end if;
  if o.kind <> 'plan' then raise exception 'التوزيع للباقات فقط'; end if;
  if o.cancelled_at is not null or o.approval = 'rejected' then raise exception 'الطلب ملغى أو مرفوض'; end if;
  rem := round(o.total - o.paid_amount, 2);
  if rem <= 0.005 then raise exception 'لا متبقي على الطلب'; end if;
  if p_rows is null or jsonb_typeof(p_rows) = 'null' then
    select p.installment_amount into v_inst from subscriptions su join plans p on p.id = su.plan_id where su.id = o.subscription_id;
    r := pay_auto(rem, inst_due_date(t), pay_chunk(v_inst));
  else
    if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 24 then raise exception 'أضف دفعة واحدة على الأقل'; end if;
    for x in select * from jsonb_array_elements(p_rows) loop
      begin d := (x->>'due')::date; a := round((x->>'amount')::numeric, 2); exception when others then raise exception 'اكتب شهر كل دفعة ومبلغها'; end;
      if d is null or a is null or a <= 0 then raise exception 'اكتب شهر كل دفعة ومبلغها'; end if;
      if extract(day from d) <> 27 or d < date_trunc('month', t)::date or d > t + 740 then raise exception 'الاستحقاق يوم 27 من شهر قادم'; end if;
      if prev is not null and d <= prev then raise exception 'رتّب الشهور دون تكرار'; end if;
      prev := d; s := s + a; r := r || jsonb_build_array(jsonb_build_object('due', d, 'amount', a));
    end loop;
    if abs(s - rem) > 0.005 then raise exception 'مجموع الدفعات (%) لا يساوي المتبقي (%)', trim_scale(s), trim_scale(rem); end if;
  end if;
  update orders set pay_schedule = jsonb_build_object('base', o.paid_amount, 'rows', r) where id = p_id;
  select string_agg(to_char((e->>'due')::date, 'YYYY-MM') || ': ' || trim_scale((e->>'amount')::numeric), ' · ' order by e->>'due') into txt from jsonb_array_elements(r) e;
  perform order_event(p_id, 'schedule', auth.uid()::text, txt);
  return jsonb_build_object('ok', true, 'rows', r);
end $$;

-- من عليه دفعة تستحق في p_due: مبلغها وما تأخر قبلها
create or replace function inst_due_rows(p_due date) returns table(order_id uuid, trainee_id uuid, full_name text, phone text, guardian_phone text, plan text, amount numeric)
language sql stable security definer set search_path = public as $$
  select o.id, t.id, t.full_name, t.phone, t.guardian_phone, inst_tier_name(p.tier, p.name), round(x.amt, 2)
    from orders o join subscriptions s on s.id = o.subscription_id join plans p on p.id = s.plan_id join trainees t on t.id = o.trainee_id
    cross join lateral (select sum((e->>'amount')::numeric) amt from jsonb_array_elements(pay_plan(o, p.installment_amount, p_due)) e where (e->>'due')::date <= p_due) x
   where o.kind = 'plan' and o.approval = 'approved' and s.status <> 'cancelled' and x.amt > 0.005
     and not coalesce(t.is_test, false) and s.created_at::date <= p_due;
$$;

create or replace function billing_ops() returns text[] language sql immutable set search_path = public as $$
  select array['admin_receive_payment','admin_confirm_payment','admin_add_payment','admin_change_plan','admin_cancel_order','admin_refund','admin_void_refund',
               'admin_set_discount','admin_save_order_meta','admin_save_trainee','admin_save_subscription','admin_import_legacy','admin_review_order',
               'admin_attach_receipt','admin_invoice_receipt','admin_order_provisional',
               'admin_save_expense','admin_void_expense','admin_expense_receipt','admin_cert_fee','admin_resolve_plan_review','admin_set_schedule'];
$$;

-- تثبيت توزيع الطلبات القائمة ابتداءً من القسط القادم
update orders o set pay_schedule = jsonb_build_object('base', o.paid_amount, 'rows', pay_auto(o.total - o.paid_amount, inst_due_date(riyadh_now()::date), pay_chunk(p.installment_amount)))
  from subscriptions s join plans p on p.id = s.plan_id
 where s.id = o.subscription_id and o.kind = 'plan' and o.approval = 'approved' and o.cancelled_at is null and s.status <> 'cancelled'
   and o.total - o.paid_amount > 0.005 and o.paid_amount > 0 and o.pay_schedule is null;

revoke execute on function pay_chunk(numeric), pay_auto(numeric, date, numeric), pay_plan(orders, numeric, date), orders_pay_schedule(), billing_ops(), inst_due_rows(date) from public, anon, authenticated;
revoke execute on function admin_set_schedule(uuid, jsonb) from public, anon;
grant execute on function admin_set_schedule(uuid, jsonb) to authenticated;
