-- الخطوة CY: الجلسات المضافة وترقية الباقة لأي مسؤول، وحفظ الاشتراك لا يضيّع الجلسات المضافة
\set ON_ERROR_STOP on
do $$
declare v_staff uuid := gen_random_uuid(); v_t uuid; v_s uuid; v_pl uuid; v_up uuid; v_o uuid; s subscriptions; r jsonb; v_end date; v_exp date; c int; d date; ok boolean;
begin
  -- جدول البنين لهذا الاختبار: الأحد والثلاثاء والخميس
  delete from schedule_templates where section = 'boys';
  insert into schedule_templates(section, dow, start_time, end_time) values ('boys', 0, '16:00', '18:00'), ('boys', 2, '16:00', '18:00'), ('boys', 4, '16:00', '18:00');
  delete from schedule_exceptions where section = 'boys' and date between '2027-01-01' and '2027-03-01';
  -- التحريك للأمام والخلف
  assert shift_sessions('boys', '2027-01-03', 3) = '2027-01-10', 'ثلاث جلسات بعد الأحد 3 يناير = الأحد 10 يناير';
  assert shift_sessions('boys', '2027-01-10', -1) = '2027-01-07', 'الرجوع جلسة واحدة';
  assert shift_sessions('boys', '2027-01-09', -1) = '2027-01-05', 'الرجوع من يوم بلا جلسة يبدأ من آخر جلسة قبله';
  assert shift_sessions('boys', '2027-01-03', 0) = '2027-01-03', 'صفر لا يغيّر';

  select id into v_pl from plans where mode = 'in_person' and active and coalesce(status, '') <> 'coming_soon' order by reg_fee + installments * installment_amount limit 1;
  select id into v_up from plans where mode = 'in_person' and active and coalesce(status, '') <> 'coming_soon' and id <> v_pl order by reg_fee + installments * installment_amount desc limit 1;
  insert into trainees(national_id, full_name, phone, gender) values ('1999999917', 'فهد سالم علي الزهراني', '0557779917', 'ذكر') returning id into v_t;
  insert into subscriptions(ref, trainee_id, plan_id, section, subjects, status, start_date, end_date, start_manual)
    select 'SQ-EXT917', v_t, id, 'boys', subjects, 'active', '2026-10-06', '2027-01-03', true from plans where id = v_pl returning id into v_s;
  insert into orders(number, trainee_id, kind, subscription_id, title, total, due_now, approval)
    values ('SAMA-2026-777917', v_t, 'plan', v_s, 'باقة', 690, 690, 'approved') returning id into v_o;

  -- الزائر لا يستعمل الدالة، والمسؤول العادي يستعملها
  perform set_config('app.uid', '', true);
  begin perform admin_extend_subscription(v_s, 3, ''); ok := false; exception when others then ok := true; end;
  assert ok, 'غير المسؤول مرفوض';
  insert into auth.users(id, email) values (v_staff, 'ext-staff@test'); insert into admins(user_id, role, name) values (v_staff, 'staff', 'موظف');
  perform set_config('app.uid', v_staff::text, true);
  r := admin_extend_subscription(v_s, 3, 'تعويض');
  select * into s from subscriptions where id = v_s;
  assert s.extra_sessions = 3 and s.end_date = '2027-01-10', 'المسؤول العادي يضيف 3 جلسات حسب جدول القسم';
  assert exists (select 1 from sub_extensions where subscription_id = v_s and sessions_before = 0 and sessions_after = 3 and old_end = '2027-01-03' and new_end = '2027-01-10' and reason = 'تعويض'), 'تُسجَّل الإضافة';
  r := admin_extend_subscription(v_s, 2, '');
  select * into s from subscriptions where id = v_s;
  assert s.extra_sessions = 2 and s.end_date = '2027-01-07', 'الإنقاص يرجع النهاية بالفرق';
  begin perform admin_extend_subscription(v_s, 2, ''); ok := false; exception when others then ok := true; end;
  assert ok, 'العدد نفسه مرفوض';
  begin perform admin_extend_subscription(v_s, 61, ''); ok := false; exception when others then ok := true; end;
  assert ok, 'الحد الأعلى 60';

  -- حفظ «تعديل الاشتراك» بلا نهاية: النهاية من الباقة + الجلسات المضافة
  r := admin_save_subscription(jsonb_build_object('id', v_s, 'trainee_id', v_t, 'plan_id', v_pl, 'section', 'boys', 'start_date', '2026-10-06', 'prior_absences', 0));
  select * into s from subscriptions where id = v_s;
  assert s.end_date = shift_sessions('boys', sub_end(v_pl, '2026-10-06'), 2) and s.extra_sessions = 2, 'الحفظ يبقي الجلسات المضافة';

  -- الترقية لإدارة الفوترة والمالك ومدير النظام (الخطوة DH) تبقي الجلسات المضافة وتحفظ الوسم
  begin perform admin_change_plan(v_o, jsonb_build_object('plan_id', v_up, 'reason', 'رغبة المتدرب')); ok := false; exception when others then ok := true; end;
  assert ok, 'المسؤول العادي لا يغيّر الباقة';
  update admins set role = 'full' where user_id = v_staff;
  r := admin_change_plan(v_o, jsonb_build_object('plan_id', v_up, 'reason', 'رغبة المتدرب'));
  select * into s from subscriptions where id = v_s;
  assert s.plan_id = v_up and s.prev_plan_id = v_pl and s.upgraded_at is not null, 'مدير النظام يرقّي ويُحفظ الوسم';
  assert s.end_date = shift_sessions('boys', sub_end(v_up, '2026-10-06'), 2), 'النهاية الجديدة تحمل الجلسات المضافة';
  assert exists (select 1 from order_events where order_id = v_o and action = 'plan_changed'), 'تُسجَّل الترقية في سجل الطلب';
  -- تأكيد السداد يبقى لمدير النظام
  update admins set role = 'staff' where user_id = v_staff;
  begin perform admin_receive_payment(v_o, jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('method', 'cash', 'amount', 10)))); ok := false; exception when others then ok := true; end;
  assert ok, 'المسؤول العادي لا يستلم المبالغ';

  perform set_config('app.uid', '', true);
  assert not has_function_privilege('anon', 'admin_extend_subscription(uuid, int, text)', 'execute'), 'ليست للزائر';
  assert not has_function_privilege('authenticated', 'shift_sessions(text, date, int)', 'execute'), 'الدالة الداخلية مسحوبة';
  assert not has_function_privilege('authenticated', 'admin_save_subscription_noextra(jsonb)', 'execute'), 'الطبقة الداخلية للحفظ مسحوبة';
end $$;
\echo 'PASS sub extend & upgrade'
