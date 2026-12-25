-- الخطوة DB: دور «إدارة الفوترة» — لا يرى إلا الفوترة، وينفّذ عملياتها عبر billing_op وحدها، والخصم بسبب، وتذكير القسط يوم 26
\set ON_ERROR_STOP on
do $$
declare v_fin uuid := gen_random_uuid(); v_staff uuid := gen_random_uuid(); v_t uuid; v_s uuid; v_pl uuid; v_o uuid; o orders; r jsonb; ok boolean; n int; v_inst numeric;
begin
  select id, installment_amount into v_pl, v_inst from plans where mode = 'in_person' and active and installments > 0 and coalesce(status, '') <> 'coming_soon' order by sort limit 1;
  insert into trainees(national_id, full_name, phone, guardian_phone, gender) values ('1999999918', 'سارة محمد علي الحربي', '0557779918', '0557779919', 'أنثى') returning id into v_t;
  insert into subscriptions(ref, trainee_id, plan_id, section, subjects, status, start_date, end_date, start_manual, created_at)
    select 'SQ-FIN918', v_t, id, 'girls', subjects, 'active', '2026-10-06', '2027-03-01', true, '2026-10-06' from plans where id = v_pl returning id into v_s;
  insert into orders(number, trainee_id, kind, subscription_id, title, total, due_now, approval)
    values ('SAMA-2026-777918', v_t, 'plan', v_s, 'باقة', 1190, 690, 'approved') returning id into v_o;

  insert into auth.users(id, email) values (v_fin, 'fin@test'), (v_staff, 'fin-staff@test');
  insert into admins(user_id, role, name) values (v_fin, 'finance', 'إدارة الفوترة'), (v_staff, 'staff', 'موظف');

  -- إدارة الفوترة ليس مسؤولًا خارج سياق الفوترة
  perform set_config('app.uid', v_fin::text, true);
  assert is_finance() and not is_admin() and not is_full_admin() and not is_owner(), 'خارج سياق الفوترة: لا صلاحيات إدارة';
  begin perform admin_receive_payment(v_o, jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('method', 'cash', 'amount', 100)))); ok := false; exception when others then ok := true; end;
  assert ok, 'لا يستدعي دوال الإدارة مباشرة';
  begin perform admin_extend_subscription(v_s, 2, 'x'); ok := false; exception when others then ok := true; end;
  assert ok, 'لا يستعمل دوال خارج الفوترة';
  begin perform billing_op('admin_extend_subscription', jsonb_build_object('p_id', v_s, 'p_extra', 2, 'p_reason', 'x')); ok := false; exception when others then ok := true; end;
  assert ok, 'billing_op ترفض ما ليس في قائمة الفوترة';
  begin perform billing_op('admin_add', jsonb_build_object('p_email', 'x@y.z', 'p_name', 'مدير جديد', 'p_role', 'full')); ok := false; exception when others then ok := true; end;
  assert ok, 'لا إدارة للمسؤولين عبر سياق الفوترة';
  begin perform admin_add('x@y.z', 'مدير جديد', 'staff'); ok := false; exception when others then ok := true; end;
  assert ok, 'إدارة الفوترة لا يضيف مسؤولين';
  assert not billing_ctx(), 'لا سياق فوترة خارج billing_op';

  -- البيانات: finance_data فقط وبالحقول اللازمة
  r := finance_data();
  assert jsonb_array_length(r->'orders') >= 1 and r->'trainees'->0 ? 'full_name' and not (r->'trainees'->0 ? 'birth_date'), 'بيانات الفوترة متاحة بلا حقول زائدة';
  assert r ? 'invoices' and not (r ? 'attendance') and not (r ? 'questions'), 'لا حضور ولا بنوك';

  -- الاستلام وإصدار الفاتورة باسم إدارة الفوترة
  r := billing_op('admin_receive_payment', jsonb_build_object('p_id', v_o, 'p', jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('method', 'cash', 'amount', 690)))));
  select * into o from orders where id = v_o;
  assert o.paid_amount = 690 and o.payment = 'confirmed', 'استلم المبلغ وأكد السداد';
  assert exists (select 1 from invoices where order_id = v_o and status = 'issued' and issued_by = v_fin), 'الفاتورة باسم منفّذها';
  assert exists (select 1 from audit_logs where actor = v_fin and actor_role = 'finance' and action like 'invoices.insert'), 'سجل الحركات يوقّع العملية بحساب منفّذها ودوره';
  assert not billing_ctx(), 'السياق يُغلق بعد العملية';

  -- الخصم بالريال مع سبب إلزامي
  begin perform billing_op('admin_set_discount', jsonb_build_object('p_id', v_o, 'p_amount', 100, 'p_reason', '')); ok := false; exception when others then ok := true; end;
  assert ok, 'الخصم بلا سبب مرفوض';
  begin perform billing_op('admin_set_discount', jsonb_build_object('p_id', v_o, 'p_amount', 600, 'p_reason', 'عرض')); ok := false; exception when others then ok := true; end;
  assert ok, 'لا يقل الإجمالي عن المدفوع';
  r := billing_op('admin_set_discount', jsonb_build_object('p_id', v_o, 'p_amount', 100, 'p_reason', 'عرض الإخوة'));
  select * into o from orders where id = v_o;
  assert o.discount = 100 and o.total = 1090 and o.discount_note = 'عرض الإخوة', 'خصم 100 ريال بسببه';
  r := billing_op('admin_set_discount', jsonb_build_object('p_id', v_o, 'p_amount', 50, 'p_reason', 'تعديل العرض'));
  select * into o from orders where id = v_o;
  assert o.discount = 50 and o.total = 1140, 'تعديل الخصم يحسب من الإجمالي قبل الخصم';
  assert exists (select 1 from order_events where order_id = v_o and action = 'discount' and by = v_fin::text), 'الخصم في سجل الطلب باسم منفّذه';
  -- طلب مستورد بخصم سابق (الإجمالي أقل من سعر الباقة بلا عمود خصم): الأساس سعر الباقة فلا يتضاعف
  update orders set total = (select reg_fee + installments * installment_amount from plans where id = v_pl) - 150, discount = 0 where id = v_o;
  r := billing_op('admin_set_discount', jsonb_build_object('p_id', v_o, 'p_amount', 150, 'p_reason', 'عرض الإخوة'));
  select * into o from orders where id = v_o;
  assert o.discount = 150 and o.total = (select reg_fee + installments * installment_amount from plans where id = v_pl) - 150, 'خصم الاستيراد السابق لا يتضاعف';

  -- تذكير القسط: الاستحقاق 27، والتذكير يوم 26 بعد التاسعة صباحًا
  perform set_config('app.uid', '', true);
  assert inst_due_date('2026-12-26') = '2026-12-27' and inst_due_date('2026-12-28') = '2027-01-27' and inst_due_date('2026-12-27') = '2026-12-27', 'الاستحقاق يوم 27';
  update orders set pay_schedule = null where id = v_o;   -- استُلمت الدفعة الأولى اليوم فيبدأ توزيعها الشهر التالي؛ هنا يُختبر الافتراضي
  assert run_installment_reminders('2026-12-25 10:00') = 0, 'لا تذكير قبل يوم 26';
  assert run_installment_reminders('2026-12-26 08:00') = 0, 'لا تذكير قبل التاسعة';
  delete from guardian_links where trainee_id = v_t;
  update trainees set guardian_phone = phone where id = v_t;   -- جوال مشترك: تصل ولي الأمر رسالة واحدة
  insert into guardian_links(trainee_id, guardian_phone, status) values (v_t, '0557779911', 'verified');
  n := run_installment_reminders('2026-12-26 10:00');
  assert not exists (select 1 from notifications where kind = 'installment' and "to" = 'student'), 'لا تذكير للمتدرب (الخطوة DJ)';
  assert exists (select 1 from notifications where trainee_id = v_t and kind = 'installment' and "to" = 'guardian'
    and text = inst_message(inst_tier_name((select tier from plans where id = v_pl), ''), least(v_inst, 450), (select full_name from trainees where id = v_t), '2026-12-27')), 'إشعار القسط لولي الأمر بنص المالك ومبلغه';
  assert (select count(*) from wa_outbox where order_id = v_o and due_date = '2026-12-27') = 1 and not exists (select 1 from wa_outbox where "to" <> 'guardian'), 'طابور واتساب لولي الأمر وحده';
  assert run_installment_reminders('2026-12-26 11:00') = 0, 'لا تكرار في اليوم نفسه';
  assert inst_message('الذهبية', 250, 'سارة  أحمد ', '2026-12-27') = E'عزيزي ولي الأمر\nنذكركم بقرب موعد الدفعة المستحقة للمركز يوم الأحد 27 ديسمبر 2026\nعن المتدرب/ة: (سارة أحمد)\nباقة القدرات (الذهبية)\nمبلغ الدفعة: (250 ريال)\nوإن سبق لكم السداد أو كان لديكم استفسار، نأمل التواصل مع المركز\nمع جزيل شكرنا وتقديرنا\nقسم التحصيل - مركز سما القدرات للتدريب', 'نص التذكير المعتمد حرفيًا';
  -- ملاحظة مراجعة توقف التذكير حتى تُغلق (الخطوة DK)
  delete from notifications where trainee_id = v_t; delete from wa_outbox where order_id = v_o;
  insert into plan_reviews(subscription_id, kind, file_value, source, note, hold_reminder) select subscription_id, 'payment', 'متبقٍ 40', 'اختبار DK', 'تأكد من العرض', true from orders where id = v_o;
  assert inst_held(v_o), 'التذكير موقوف';
  perform run_installment_reminders('2026-12-26 10:00');
  assert not exists (select 1 from wa_outbox where order_id = v_o) and not exists (select 1 from notifications where trainee_id = v_t and kind = 'installment'), 'الموقوف لا يُذكَّر';
  update plan_reviews set status = 'kept', resolve_note = 'صحيح' where source = 'اختبار DK';
  perform run_installment_reminders('2026-12-26 10:00');
  assert exists (select 1 from wa_outbox where order_id = v_o), 'إغلاق الملاحظة يعيد التذكير';
  r := wa_outbox_pending(10);
  -- المسدد بالكامل لا يُذكَّر
  update orders set paid_amount = total where id = v_o;
  assert not exists (select 1 from inst_due_rows('2027-01-27') where order_id = v_o), 'من لا متبقي عليه لا يُذكَّر';

  -- منح الدور: المالك وحده
  perform set_config('app.uid', v_staff::text, true);
  begin perform admin_add('new-fin@test', 'محاسبة جديدة', 'finance'); ok := false; exception when others then ok := true; end;
  assert ok, 'المسؤول العادي لا يمنح دور الفوترة';
  perform set_config('app.uid', '', true);

  assert not has_function_privilege('anon', 'billing_op(text, jsonb)', 'execute') and has_function_privilege('authenticated', 'billing_op(text, jsonb)', 'execute'), 'billing_op للداخلين فقط';
  assert not has_function_privilege('authenticated', 'run_installment_reminders(timestamp)', 'execute'), 'التذكير داخلي';
  assert not has_function_privilege('authenticated', 'wa_outbox_pending(int)', 'execute') and not has_function_privilege('authenticated', 'wa_outbox_mark(uuid, boolean, text)', 'execute'), 'طابور واتساب لمفتاح الخدمة';
  assert not has_function_privilege('authenticated', 'billing_ctx()', 'execute'), 'سياق الفوترة داخلي';

  delete from wa_outbox where order_id = v_o; delete from notifications where trainee_id = v_t;
end $$;
