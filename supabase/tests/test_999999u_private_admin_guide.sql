-- الخطوة CU: دليل المالك ومدير النظام في حاوية خاصة
\set ON_ERROR_STOP on
do $$
declare v_own uuid := gen_random_uuid(); v_full uuid := gen_random_uuid(); v_staff uuid := gen_random_uuid(); v_dev uuid := gen_random_uuid();
begin
  perform set_config('app.uid', '', true);
  assert not guide_object_ok('admin.html'), 'الزائر لا يقرأ الدليل';
  insert into device_sessions(uid, phone, role) values (v_dev, '0550000998', 'teacher');
  perform set_config('app.uid', v_dev::text, true);
  assert not guide_object_ok('admin.html'), 'حساب البوابة لا يقرأ الدليل';
  insert into auth.users(id, email) values (v_staff, 'g-staff@test'), (v_full, 'g-full@test');
  insert into admins(user_id, role, name) values (v_staff, 'staff', 'عادي'), (v_full, 'full', 'كامل');
  perform set_config('app.uid', v_staff::text, true);
  assert not guide_object_ok('admin.html'), 'المسؤول العادي لا يقرأ الدليل';
  assert not guide_upload_ok('admin.html'), 'المسؤول العادي لا يرفع';
  perform set_config('app.uid', v_full::text, true);
  assert guide_object_ok('admin.html'), 'مدير النظام الكامل يقرأ الدليل';
  assert not guide_object_ok('other.html'), 'لا ملفات أخرى';
  assert not guide_upload_ok('admin.html'), 'مدير النظام الكامل لا يرفع';
  select user_id into v_own from admins where role = 'owner' limit 1;
  if v_own is null then
    v_own := gen_random_uuid();
    insert into auth.users(id, email) values (v_own, 'g-own@test'); insert into admins(user_id, role, name) values (v_own, 'owner', 'المالك');
  end if;
  perform set_config('app.uid', v_own::text, true);
  assert guide_object_ok('admin.html'), 'المالك يقرأ الدليل';
  assert guide_upload_ok('admin.html'), 'المالك يرفع الدليل';
  assert not guide_upload_ok('x/admin.html'), 'مسار واحد فقط';
  perform set_config('app.uid', '', true);
  assert not has_function_privilege('anon', 'guide_object_ok(text)', 'execute'), 'الدالة ليست للزائر';
end $$;
\echo 'PASS private admin guide'
