-- الخطوة CC: الدخول بكلمة المرور يُغلق مهلة التفعيل المفتوحة، وحالة الإدارة تعرف من عيّن كلمة مرور (بلا بصمتها)
\set ON_ERROR_STOP on
do $$
declare v_admin uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); r jsonb; c text; ph text; nid text;
begin
  select phone, national_id into ph, nid from trainees t where exists (select 1 from subscriptions s where s.trainee_id = t.id) and phone ~ '^05[0-9]{8}$' and national_id ~ '^[12][0-9]{9}$'
     and not exists (select 1 from trainees x where x.phone = t.phone and x.id <> t.id) order by t.id limit 1 offset 2;
  delete from device_sessions where phone = ph; delete from activation_attempts where phone = ph; delete from portal_passwords where phone = ph; delete from activation_windows where phone = ph;
  insert into auth.users(id, email) values (v_admin, 'cc-admin@test'); insert into admins(user_id, role) values (v_admin, 'staff');
  perform set_config('app.uid', v_admin::text, true);
  assert not exists (select 1 from jsonb_array_elements(admin_access_status()->'passwords') x where x->>'phone' = ph), 'قبل التعيين: لا كلمة مرور';
  perform admin_open_activation(ph, 'student', 15);
  perform set_config('app.uid', u1::text, true);
  r := request_login(nid, 'student'); c := r->>'code';
  assert (activate_device(nid, c, 'student')->>'ok')::boolean, 'التفعيل الأول';
  perform portal_set_password('student', 'Sama2026x');
  perform set_config('app.uid', v_admin::text, true);
  r := admin_access_status();
  assert exists (select 1 from jsonb_array_elements(r->'passwords') x where x->>'phone' = ph and x->>'role' = 'student'), 'الإدارة ترى أن له كلمة مرور';
  assert not exists (select 1 from jsonb_array_elements(r->'passwords') x where x ? 'pass_hash' or x ? 'set_at'), 'بلا بصمة كلمة المرور';
  -- مهلة مفتوحة ثم دخول بكلمة المرور من جهاز آخر: تُغلق المهلة
  perform admin_open_activation(ph, 'student', 60);
  assert exists (select 1 from activation_windows where phone = ph and role = 'student' and not revoked and used_at is null and expires_at > now()), 'المهلة مفتوحة';
  perform set_config('app.uid', u2::text, true);
  assert (portal_password_login(nid, 'student', 'Sama2026x')->>'ok')::boolean, 'الدخول بكلمة المرور';
  assert not exists (select 1 from activation_windows where phone = ph and role = 'student' and not revoked and used_at is null and expires_at > now()), 'الدخول بكلمة المرور أغلق المهلة المفتوحة';
  -- كلمة مرور خاطئة لا تُغلق مهلة
  perform set_config('app.uid', v_admin::text, true); perform admin_open_activation(ph, 'student', 15);
  perform set_config('app.uid', gen_random_uuid()::text, true);
  assert not (portal_password_login(nid, 'student', 'Wrong2026z')->>'ok')::boolean, 'كلمة خاطئة';
  assert exists (select 1 from activation_windows where phone = ph and role = 'student' and not revoked and used_at is null and expires_at > now()), 'الكلمة الخاطئة لا تمس المهلة';
  -- غير المسؤول لا يقرأ الحالة
  perform set_config('app.uid', u2::text, true);
  begin perform admin_access_status(); assert false, 'لغير المسؤول'; exception when others then if sqlerrm like '%لغير المسؤول%' then raise; end if; end;
end $$;
