-- الخطوة DE: توزيع المتبقي على الشهور؛ لا يمس الاشتراك، والتذكير بمبلغ الدفعة
\set ON_ERROR_STOP on
do $$
declare v_fin uuid := gen_random_uuid(); v_staff uuid := gen_random_uuid(); v_t uuid; v_s uuid; v_pl uuid; v_o uuid; o orders; r jsonb; ok boolean; h0 text; f date := inst_due_date(riyadh_now()::date); f2 date := (inst_due_date(riyadh_now()::date) + interval '1 month')::date;
begin
  -- القاعدة: 300 فأقل دفعة، والأكثر 250 شهريًا والباقي أخيرًا
  assert pay_auto(290, '2026-12-27', 250) = '[{"due":"2026-12-27","amount":290}]' and jsonb_array_length(pay_auto(300, '2026-12-27', 250)) = 1, '300 فأقل دفعة واحدة';
  assert pay_auto(790, '2026-12-27', 250) = '[{"due":"2026-12-27","amount":250},{"due":"2027-01-27","amount":250},{"due":"2027-02-27","amount":290}]', '790 على ثلاثة شهور';
  assert jsonb_array_length(pay_auto(400, '2026-12-27', pay_chunk(400))) = 1 and pay_chunk(250) = 250 and pay_chunk(null) = 250, 'قسط الشهر';
  select id into v_pl from plans where mode = 'in_person' and tier = 'gold';
  insert into trainees(national_id, full_name, phone, gender) values ('1999999940', 'هدى علي محمد السبيعي', '0557779940', 'أنثى') returning id into v_t;
  insert into subscriptions(ref, trainee_id, plan_id, section, subjects, status, start_date, end_date, start_manual, created_at)
    select 'SQ-SCH940', v_t, id, 'girls', subjects, 'active', '2026-10-06', '2027-10-06', true, '2026-10-06' from plans where id = v_pl returning id into v_s;
  insert into orders(number, trainee_id, kind, subscription_id, title, total, due_now, approval) values ('SAMA-2026-777940', v_t, 'plan', v_s, 'باقة', 1690, 690, 'approved') returning id into v_o;
  select md5(s::text) into h0 from subscriptions s where id = v_s;
  insert into auth.users(id, email) values (v_fin, 'fin-sch@test'), (v_staff, 'st-sch@test');
  insert into admins(user_id, role, name) values (v_fin, 'finance', 'مسؤولة الفوترة'), (v_staff, 'staff', 'موظف');
  perform set_config('app.uid', v_fin::text, true);
  perform billing_op('admin_receive_payment', jsonb_build_object('p_id', v_o, 'p', '{"lines":[{"method":"cash","amount":690}]}'::jsonb));
  select * into o from orders where id = v_o;
  assert jsonb_array_length(o.pay_schedule->'rows') = 4 and (o.pay_schedule->'rows'->0->>'due')::date = (date_trunc('month', riyadh_now()) + interval '1 month')::date + 26, 'أول استلام يوزّع الباقي من الشهر التالي';
  -- اليدوي
  begin perform admin_set_schedule(v_o, null); ok := false; exception when others then ok := true; end; assert ok, 'خارج سياق الفوترة مرفوض';
  begin perform billing_op('admin_set_schedule', jsonb_build_object('p_id', v_o, 'p_rows', jsonb_build_array(jsonb_build_object('due', f, 'amount', 900)))); ok := false; exception when others then ok := sqlerrm like 'مجموع الدفعات%'; end; assert ok, 'المجموع يجب أن يساوي المتبقي';
  begin perform billing_op('admin_set_schedule', jsonb_build_object('p_id', v_o, 'p_rows', jsonb_build_array(jsonb_build_object('due', f, 'amount', 500), jsonb_build_object('due', f, 'amount', 500)))); ok := false; exception when others then ok := true; end; assert ok, 'الشهر لا يتكرر';
  begin perform billing_op('admin_set_schedule', jsonb_build_object('p_id', v_o, 'p_rows', jsonb_build_array(jsonb_build_object('due', f + 1, 'amount', 1000)))); ok := false; exception when others then ok := true; end; assert ok, 'الاستحقاق يوم 27';
  perform billing_op('admin_set_schedule', jsonb_build_object('p_id', v_o, 'p_rows', jsonb_build_array(jsonb_build_object('due', f, 'amount', 600), jsonb_build_object('due', f2, 'amount', 400))));
  assert (select amount from inst_due_rows(f) where order_id = v_o) = 600, 'المستحق بمبلغ الدفعة الموزعة';
  assert (select amount from inst_due_rows(f2) where order_id = v_o) = 1000, 'المتأخر يُضاف لما بعده';
  assert exists (select 1 from order_events where order_id = v_o and action = 'schedule' and by = v_fin::text), 'التوزيع باسم منفّذه';
  -- دفع الأولى يُسقطها فلا تذكير بها
  perform billing_op('admin_receive_payment', jsonb_build_object('p_id', v_o, 'p', '{"lines":[{"method":"cash","amount":700}]}'::jsonb));
  assert not exists (select 1 from inst_due_rows(f) where order_id = v_o) and (select amount from inst_due_rows(f2) where order_id = v_o) = 300, 'المدفوع يُسقط الدفعات بالترتيب';
  assert (select md5(s::text) from subscriptions s where id = v_s) = h0, 'الاشتراك ومدته لم يتغيرا';
  perform set_config('app.uid', v_staff::text, true);
  begin perform admin_set_schedule(v_o, null); ok := false; exception when others then ok := true; end; assert ok, 'المسؤول العادي لا يوزّع';
  perform set_config('app.uid', '', true);
  assert not has_function_privilege('anon', 'admin_set_schedule(uuid,jsonb)', 'execute') and not has_function_privilege('authenticated', 'pay_plan(orders,numeric,date)', 'execute'), 'الصلاحيات';
end $$;
