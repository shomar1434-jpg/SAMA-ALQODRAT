-- الخطوة DJ (قرار المالك 25 ديسمبر): تذكير القسط لولي الأمر وحده، ولا رسالة للمتدرب.
-- إشعار البوابة لولي الأمر الموثّق، وطابور واتساب لجوال ولي الأمر المسجّل (ولو طابق جوال المتدرب). لا يمس طلبًا ولا اشتراكًا ولا مبلغًا.
create or replace function run_installment_reminders(p_now timestamp default null) returns int language plpgsql volatile security definer set search_path = public as $$
declare n timestamp := coalesce(p_now, riyadh_now()); d date := n::date; v_due date := d + 1; x int := 0; y int;
begin
  if extract(day from v_due) <> 27 or extract(hour from n) < 9 then return 0; end if;
  insert into notifications(date, sender, "to", trainee_id, kind, text, dedupe_key)
    select d, 'system', 'guardian', r.trainee_id, 'installment', inst_message('guardian', r.plan, r.amount), 'inst:guardian:' || r.order_id || ':' || v_due
    from inst_due_rows(v_due) r
    where exists (select 1 from guardian_links l where l.status = 'verified' and l.trainee_id = r.trainee_id)
    on conflict (dedupe_key) do nothing;
  get diagnostics x = row_count;
  insert into wa_outbox(order_id, trainee_id, due_date, phone, "to", amount)
    select r.order_id, r.trainee_id, v_due, r.guardian_phone, 'guardian', r.amount from inst_due_rows(v_due) r
    where r.guardian_phone ~ '^05[0-9]{8}$'
    on conflict do nothing;
  get diagnostics y = row_count;
  return x + y;
end $$;
revoke execute on function run_installment_reminders(timestamp) from public, anon, authenticated;
