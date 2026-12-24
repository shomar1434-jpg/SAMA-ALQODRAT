-- الخطوة DC: المصروفات (نوع وتاريخ ووقت وسبب إلزامي، و«أخرى» تُحفظ)، ورسوم الشهادات المتغيرة، وكلها عبر قسم الفوترة
\set ON_ERROR_STOP on
do $$
declare v_fin uuid := gen_random_uuid(); v_staff uuid := gen_random_uuid(); v_t uuid; r jsonb; ok boolean; v_e uuid; v_o uuid; o orders;
begin
  insert into auth.users(id, email) values (v_fin, 'fin-ledger@test'), (v_staff, 'staff-ledger@test');
  insert into admins(user_id, role, name) values (v_fin, 'finance', 'مسؤولة الفوترة'), (v_staff, 'staff', 'موظف');
  insert into trainees(national_id, full_name, phone, gender) values ('1999999920', 'هند علي محمد السبيعي', '0557779920', 'أنثى') returning id into v_t;
  perform set_config('app.uid', v_fin::text, true);

  -- مباشرة بلا سياق الفوترة: مرفوض
  begin perform admin_save_expense(jsonb_build_object('type', 'إيجار', 'amount', 100, 'reason', 'إيجار ديسمبر')); ok := false; exception when others then ok := true; end;
  assert ok, 'لا تسجيل للمصروف خارج سياق الفوترة';
  -- السبب إلزامي
  begin perform billing_op('admin_save_expense', jsonb_build_object('p', jsonb_build_object('type', 'إيجار', 'amount', 100, 'reason', ''))); ok := false; exception when others then ok := true; end;
  assert ok, 'المصروف بلا سبب مرفوض';
  begin perform billing_op('admin_save_expense', jsonb_build_object('p', jsonb_build_object('type', 'إيجار', 'amount', 0, 'reason', 'إيجار'))); ok := false; exception when others then ok := true; end;
  assert ok, 'المصروف بلا مبلغ مرفوض';
  r := billing_op('admin_save_expense', jsonb_build_object('p', jsonb_build_object('type', 'أجور مدربين', 'amount', 1200, 'method', 'transfer', 'spent_at', '2026-12-20T11:30:00+03:00',
         'reason', 'أجر المدرب عن 8 جلسات كمي للبنين')));
  v_e := (r->>'id')::uuid;
  assert (select amount = 1200 and type = 'أجور مدربين' and created_by = v_fin and number like 'EXP-%' and spent_at = '2026-12-20T08:30:00Z' from expenses where id = v_e), 'المصروف بنوعه ووقته وباسم منفّذه';
  assert exists (select 1 from audit_logs where actor = v_fin and actor_role = 'finance' and action = 'expenses.insert'), 'المصروف في سجل الحركات';
  -- «أخرى» بنوع مكتوب يدويًا يُحفظ
  begin perform billing_op('admin_save_expense', jsonb_build_object('p', jsonb_build_object('type', 'أخرى', 'other_type', '', 'amount', 50, 'reason', 'شراء'))); ok := false; exception when others then ok := true; end;
  assert ok, '«أخرى» تتطلب كتابة النوع';
  perform billing_op('admin_save_expense', jsonb_build_object('p', jsonb_build_object('type', 'أخرى', 'other_type', 'نقل وتوصيل', 'amount', 80, 'reason', 'توصيل ملازم للمقر')));
  assert exists (select 1 from expense_types where name = 'نقل وتوصيل' and not builtin) and exists (select 1 from expenses where type = 'نقل وتوصيل'), 'النوع المكتوب يدويًا يُحفظ للمرات التالية';
  -- لا تعديل ولا حذف؛ الإلغاء بسبب
  begin update expenses set amount = 1 where id = v_e; ok := false; exception when others then ok := true; end;
  assert ok, 'المصروف المسجَّل لا يُعدَّل';
  begin delete from expenses where id = v_e; ok := false; exception when others then ok := true; end;
  assert ok, 'المصروف لا يُحذف';
  begin perform billing_op('admin_void_expense', jsonb_build_object('p_id', v_e, 'p_reason', '')); ok := false; exception when others then ok := true; end;
  assert ok, 'الإلغاء بلا سبب مرفوض';
  perform billing_op('admin_void_expense', jsonb_build_object('p_id', v_e, 'p_reason', 'سُجّل مرتين'));
  assert (select status = 'void' and void_reason = 'سُجّل مرتين' and voided_by = v_fin from expenses where id = v_e), 'الإلغاء بسببه ويبقى السجل';

  -- رسوم الشهادات: البيان والمبلغ متغيران
  begin perform billing_op('admin_cert_fee', jsonb_build_object('p', jsonb_build_object('trainee_id', v_t, 'label', 'إفادة', 'amount', 0))); ok := false; exception when others then ok := true; end;
  assert ok, 'رسم الشهادة بلا مبلغ مرفوض';
  r := billing_op('admin_cert_fee', jsonb_build_object('p', jsonb_build_object('trainee_id', v_t, 'label', 'إفادة حضور برنامج الإسعافات الأولية', 'amount', 75)));
  v_o := (r->>'order_id')::uuid;
  r := billing_op('admin_receive_payment', jsonb_build_object('p_id', v_o, 'p', jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('method', 'cash', 'amount', 75)))));
  select * into o from orders where id = v_o;
  assert o.kind = 'certificate' and o.total = 75 and o.paid_amount = 75 and o.title like '%الإسعافات الأولية%', 'رسم الشهادة طلب مستقل بمبلغه';
  assert exists (select 1 from invoices where order_id = v_o and status = 'issued' and paid = 75 and kind = 'certificate' and issued_by = v_fin), 'فاتورة رسم الشهادة باسم منفّذها';
  r := billing_op('admin_cert_fee', jsonb_build_object('p', jsonb_build_object('trainee_id', v_t, 'label', 'شهادة منار', 'amount', 120)));
  assert (select total from orders where id = (r->>'order_id')::uuid) = 120, 'رسم مختلف في مرة أخرى';

  -- البيانات
  r := finance_ledger();
  assert jsonb_array_length(r->'expenses') >= 2 and jsonb_array_length(r->'expense_types') >= 10, 'المصروفات وأنواعها لقسم الفوترة';

  -- المسؤول العادي لا يسجل مصروفات
  perform set_config('app.uid', v_staff::text, true);
  begin perform admin_save_expense(jsonb_build_object('type', 'إيجار', 'amount', 100, 'reason', 'إيجار ديسمبر')); ok := false; exception when others then ok := true; end;
  assert ok, 'المسؤول العادي لا يسجل مصروفات';
  perform set_config('app.uid', '', true);
  assert not has_function_privilege('anon', 'admin_save_expense(jsonb)', 'execute') and not has_function_privilege('anon', 'finance_ledger()', 'execute'), 'لا وصول للزائر';
end $$;
