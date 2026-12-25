-- الخطوة DK (قرار المالك 25 ديسمبر): نص تذكير الدفعة باسم المتدرب وتاريخ الاستحقاق ومبلغها، وإيقاف التذكير لمن عليه ملاحظة مراجعة توقفه.
-- الإيقاف (plan_reviews.hold_reminder) ينتهي بإغلاق الملاحظة من بطاقة جدول الفوترة. لا يمس طلبًا ولا اشتراكًا ولا مبلغًا.
alter table plan_reviews add column if not exists hold_reminder boolean not null default false;

create or replace function inst_date_text(p_due date) returns text language sql immutable set search_path = public as $$
  select 'يوم ' || (array['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'])[extract(dow from p_due)::int + 1] || ' ' || extract(day from p_due)::int || ' '
      || (array['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'])[extract(month from p_due)::int] || ' ' || extract(year from p_due)::int;
$$;
-- النص المعتمد من المالك (مطابق لـ instMessage في src/billing_grid_logic.js)
create or replace function inst_message(p_plan text, p_amount numeric, p_name text, p_due date) returns text language sql immutable set search_path = public as $$
  select 'عزيزي ولي الأمر' || E'\n'
      || 'نذكركم بقرب موعد الدفعة المستحقة للمركز ' || inst_date_text(p_due) || E'\n'
      || 'عن المتدرب/ة: (' || btrim(regexp_replace(p_name, '\s+', ' ', 'g')) || ')' || E'\n'
      || 'باقة القدرات (' || p_plan || ')' || E'\n'
      || 'مبلغ الدفعة: (' || trim(to_char(round(p_amount, 2), 'FM999999990.##'), '.') || ' ريال)' || E'\n'
      || 'وإن سبق لكم السداد أو كان لديكم استفسار، نأمل التواصل مع المركز' || E'\n'
      || 'مع جزيل شكرنا وتقديرنا' || E'\n'
      || 'قسم التحصيل - مركز سما القدرات للتدريب';
$$;
create or replace function inst_held(p_order uuid) returns boolean language sql stable set search_path = public as $$
  select exists (select 1 from orders o join plan_reviews v on v.subscription_id = o.subscription_id where o.id = p_order and v.status = 'open' and v.hold_reminder);
$$;

create or replace function run_installment_reminders(p_now timestamp default null) returns int language plpgsql volatile security definer set search_path = public as $$
declare n timestamp := coalesce(p_now, riyadh_now()); d date := n::date; v_due date := d + 1; x int := 0; y int;
begin
  if extract(day from v_due) <> 27 or extract(hour from n) < 9 then return 0; end if;
  insert into notifications(date, sender, "to", trainee_id, kind, text, dedupe_key)
    select d, 'system', 'guardian', r.trainee_id, 'installment', inst_message(r.plan, r.amount, r.full_name, v_due), 'inst:guardian:' || r.order_id || ':' || v_due
    from inst_due_rows(v_due) r
    where not inst_held(r.order_id) and exists (select 1 from guardian_links l where l.status = 'verified' and l.trainee_id = r.trainee_id)
    on conflict (dedupe_key) do nothing;
  get diagnostics x = row_count;
  insert into wa_outbox(order_id, trainee_id, due_date, phone, "to", amount)
    select r.order_id, r.trainee_id, v_due, r.guardian_phone, 'guardian', r.amount from inst_due_rows(v_due) r
    where not inst_held(r.order_id) and r.guardian_phone ~ '^05[0-9]{8}$'
    on conflict do nothing;
  get diagnostics y = row_count;
  return x + y;
end $$;

create or replace function wa_outbox_pending(p_limit int default 200) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'phone', w.phone, 'to', w."to", 'plan', inst_tier_name(p.tier, p.name), 'amount', w.amount,
           'name', btrim(t.full_name), 'due', inst_date_text(w.due_date), 'text', inst_message(inst_tier_name(p.tier, p.name), w.amount, t.full_name, w.due_date))), '[]')
    from (select * from wa_outbox where status = 'pending' and due_date >= riyadh_now()::date order by created_at limit greatest(1, least(p_limit, 500))) w
    join orders o on o.id = w.order_id join subscriptions s on s.id = o.subscription_id join plans p on p.id = s.plan_id join trainees t on t.id = o.trainee_id
   where o.cancelled_at is null and o.total - o.paid_amount > 0.005 and not inst_held(o.id);
$$;
drop function if exists inst_message(text, text, numeric);

create or replace function plan_reviews_data() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_admin() or is_finance()) then raise exception 'غير مصرح'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'subscription_id', r.subscription_id, 'trainee_id', s.trainee_id, 'plan_id', s.plan_id, 'plan_at', r.plan_at,
      'kind', r.kind, 'file_value', r.file_value, 'source', r.source, 'note', r.note, 'status', r.status, 'resolve_note', r.resolve_note, 'hold_reminder', r.hold_reminder,
      'resolved_by', r.resolved_by, 'resolved_at', r.resolved_at, 'created_at', r.created_at) order by r.status <> 'open', r.created_at)
    from plan_reviews r join subscriptions s on s.id = r.subscription_id), '[]');
end $$;

revoke execute on function inst_date_text(date), inst_message(text, numeric, text, date), inst_held(uuid), run_installment_reminders(timestamp), wa_outbox_pending(int) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function wa_outbox_pending(int) to service_role; end if;
end $$;
