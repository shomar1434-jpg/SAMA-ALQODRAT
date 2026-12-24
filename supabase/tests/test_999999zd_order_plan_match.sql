-- الخطوة DH: أمر الشراء = سعر الباقة − خصم بسبب، والتصحيح للفوترة والمالك ومدير النظام فقط
\set ON_ERROR_STOP on
do $$
declare v_fin uuid := gen_random_uuid(); v_staff uuid := gen_random_uuid(); v_t uuid; v_s uuid; v_o uuid; v_r uuid; ok boolean; g plans; b plans; s subscriptions; o orders; j jsonb;
begin
  select * into g from plans where tier = 'gold' and mode = 'in_person'; select * into b from plans where tier = 'silver' and mode = 'in_person';
  insert into trainees(national_id, full_name, phone, gender) values ('1999999951', 'ريم سعد علي الزهراني', '0557779951', 'أنثى') returning id into v_t;
  insert into subscriptions(ref, trainee_id, plan_id, section, subjects, status, start_date, end_date, start_manual) values ('SQ-MT951', v_t, g.id, 'girls', g.subjects, 'active', '2026-10-06', '2027-03-01', true) returning id into v_s;
  -- صف قديم غير مطابق (أُدخل قبل الحارس)
  alter table orders disable trigger orders_match_plan;
  insert into orders(number, trainee_id, kind, subscription_id, title, total, due_now, approval, payment, paid_amount) values ('SAMA-2026-999951', v_t, 'plan', v_s, 'باقة', 1190, 0, 'approved', 'confirmed', 940) returning id into v_o;
  alter table orders enable trigger orders_match_plan;
  insert into plan_reviews(subscription_id, kind, source) values (v_s, 'plan', 'كشف') returning id into v_r;
  insert into auth.users(id, email) values (v_fin, 'fin-mt@test'), (v_staff, 'staff-mt@test');
  insert into admins(user_id, role, name) values (v_fin, 'finance', 'مسؤولة الفوترة'), (v_staff, 'staff', 'موظف');
  -- المسؤول العادي ممنوع
  perform set_config('app.uid', v_staff::text, true);
  begin perform admin_fix_order(v_o, jsonb_build_object('plan_id', b.id, 'reason', 'تصحيح')); ok := false; exception when others then ok := sqlerrm like '%لمسؤول الفوترة%'; end; assert ok, 'التصحيح ليس للمسؤول العادي';
  begin perform admin_change_plan(v_o, jsonb_build_object('plan_id', b.id, 'reason', 'تغيير')); ok := false; exception when others then ok := sqlerrm like '%لمسؤول الفوترة%'; end; assert ok, 'تغيير الباقة ليس للمسؤول العادي';
  begin perform admin_save_subscription(jsonb_build_object('id', v_s, 'plan_id', b.id, 'start_date', '2026-10-06')); ok := false; exception when others then ok := sqlerrm like '%أمر شراء قائم%'; end; assert ok, 'الباقة لا تتغير وحدها دون أمر الشراء';
  perform set_config('app.uid', v_fin::text, true);
  begin perform admin_fix_order(v_o, jsonb_build_object('plan_id', b.id, 'reason', 'تصحيح')); ok := false; exception when others then ok := true; end; assert ok, 'مسؤول الفوترة عبر billing_op فقط';
  begin perform billing_op('admin_resolve_plan_review', jsonb_build_object('p_id', v_r, 'p_decision', 'kept', 'p_note', 'صحيحة')); ok := false; exception when others then ok := sqlerrm like '%لا يطابق الباقة%'; end; assert ok, 'لا تُغلق المراجعة وأمر الشراء مخالف';
  begin perform billing_op('admin_save_order_meta', jsonb_build_object('p_id', v_o, 'p', jsonb_build_object('total', 1800, 'discount_note', ''))); ok := false; exception when others then ok := sqlerrm like '%أعلى من سعر الباقة%'; end; assert ok, 'أعلى من السعر مرفوض';
  begin perform billing_op('admin_save_order_meta', jsonb_build_object('p_id', v_o, 'p', jsonb_build_object('total', 1500, 'discount_note', ''))); ok := false; exception when others then ok := sqlerrm like '%سبب الخصم%'; end; assert ok, 'أقل من السعر بلا سبب مرفوض';
  -- التصحيح: الباقة الفضية، والمدة باقية، وتُغلق الملاحظة
  j := billing_op('admin_fix_order', jsonb_build_object('p_id', v_o, 'p', jsonb_build_object('plan_id', b.id, 'dates', 'keep', 'reason', 'الإيصال يثبت الفضية')));
  select * into s from subscriptions where id = v_s; select * into o from orders where id = v_o;
  assert s.plan_id = b.id and s.end_date = '2027-03-01' and s.upgraded_at is null and o.total = plan_price(b.id) and o.discount = 0 and o.paid_amount = 940, 'الباقة وأمر الشراء متطابقان، والمدة والمدفوع كما هما';
  assert (select status = 'changed' and resolved_by = v_fin from plan_reviews where id = v_r), 'أُغلقت الملاحظة باسم مسؤولة الفوترة';
  assert exists (select 1 from order_events where order_id = v_o and action = 'plan_corrected' and by = v_fin::text), 'سُجّل التصحيح';
  -- خصم بسبب، وتعديل النهاية باختيار صريح
  begin perform billing_op('admin_fix_order', jsonb_build_object('p_id', v_o, 'p', jsonb_build_object('plan_id', b.id, 'discount', 40, 'reason', 'عرض'))); ok := false; exception when others then ok := sqlerrm like '%سبب الخصم%'; end; assert ok, 'الخصم بسبب إلزامي';
  perform billing_op('admin_fix_order', jsonb_build_object('p_id', v_o, 'p', jsonb_build_object('plan_id', g.id, 'discount', 40, 'discount_note', 'عرض اليوم الوطني', 'dates', 'plan', 'reason', 'الإيصال يثبت الذهبية')));
  select * into s from subscriptions where id = v_s; select * into o from orders where id = v_o;
  assert s.end_date = sub_end(g.id, '2026-10-06') and o.total = plan_price(g.id) - 40 and o.discount = 40, 'النهاية من الباقة عند اختيارها، والخصم محفوظ';
  perform set_config('app.uid', '', true);
  assert not has_function_privilege('anon', 'admin_fix_order(uuid, jsonb)', 'execute') and not has_function_privilege('authenticated', 'plan_price(uuid)', 'execute'), 'الصلاحيات';
end $$;
