-- الخطوة CF: القفل 10 دقائق مع المحاولات المتبقية، وانتظار تفعيل الإدارة على الجلسة الطالبة وحدها، ونوع الطلب للإدارة
\set ON_ERROR_STOP on
do $$
declare v_admin uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); r jsonb; c text; ph text; nid text; msg text; i int;
begin
  select phone, national_id into ph, nid from trainees t where exists (select 1 from subscriptions s where s.trainee_id = t.id) and phone ~ '^05[0-9]{8}$' and national_id ~ '^[12][0-9]{9}$'
     and not exists (select 1 from trainees x where x.phone = t.phone and x.id <> t.id) order by t.id limit 1 offset 4;
  delete from device_sessions where phone = ph; delete from activation_attempts where phone = ph; delete from activation_windows where phone = ph; delete from login_requests where phone = ph; delete from portal_passwords where phone = ph;
  insert into auth.users(id, email) values (v_admin, 'cf-admin@test'); insert into admins(user_id, role) values (v_admin, 'staff');

  -- طلب بلا مهلة: الجلسة تنتظر، والإدارة ترى «أول دخول» لمدة أطول من 30 دقيقة
  perform set_config('app.uid', u1::text, true);
  assert not (request_login(nid, 'student')->>'open')::boolean, 'لا مهلة';
  r := login_wait_status('student'); assert (r->>'waiting')::boolean and not (r->>'open')::boolean, 'بانتظار التفعيل: ' || r::text;
  assert (select expires_at > now() + interval '23 hours' from login_requests where phone = ph and uid = u1 order by created_at desc limit 1), 'الطلب يبقى 24 ساعة';
  perform set_config('app.uid', u2::text, true);
  assert not (login_wait_status('student')->>'waiting')::boolean, 'جلسة أخرى لا ترى طلب غيرها';
  perform set_config('app.uid', v_admin::text, true);
  assert exists (select 1 from jsonb_array_elements(admin_login_requests()) x where x->>'phone' = ph and x->>'kind' = 'first'), 'نوع الطلب أول دخول';
  perform admin_open_activation(ph, 'student', 15);
  perform set_config('app.uid', u1::text, true);
  assert (login_wait_status('student')->>'open')::boolean, 'الجلسة الطالبة تعرف أن التفعيل فُتح';
  r := request_login(nid, 'student'); c := r->>'code'; assert c is not null, 'الرمز يصدر';
  -- رمز خاطئ: المحاولات المتبقية في الرسالة
  r := activate_device(nid, '000000', 'student');
  assert not (r->>'ok')::boolean and r->>'error' like '%بقيت لك 4 محاولات%', 'المتبقي بعد خطأ: ' || (r->>'error');
  assert (activate_device(nid, c, 'student')->>'ok')::boolean, 'التفعيل';
  perform portal_set_password('student', 'Sama2026x');
  -- كلمة مرور خاطئة حتى 5 (مع خطأ الرمز السابق): قفل 10 دقائق
  perform set_config('app.uid', u2::text, true);
  for i in 1..3 loop r := portal_password_login(nid, 'student', 'bad' || i || 'xxxxx'); end loop;
  assert r->>'error' like '%بقيت لك محاولة واحدة%', 'المحاولة الأخيرة: ' || (r->>'error');
  r := portal_password_login(nid, 'student', 'bad5xxxxx'); assert r->>'error' like '%أُوقفت المحاولات 10 دقائق%', 'الإيقاف: ' || (r->>'error');
  begin perform portal_password_login(nid, 'student', 'Sama2026x'); msg := null; exception when others then msg := sqlerrm; end;
  assert msg like 'محاولات كثيرة خاطئة. حاول بعد % دقيقة%', 'مقفل: ' || coalesce(msg, 'لا خطأ');
  assert (regexp_replace(msg, '\D', '', 'g'))::int <= 10, 'المدة 10 دقائق على الأكثر';
  update activation_attempts set at = at - interval '11 minutes' where phone = ph and not ok;
  update activation_windows set created_at = created_at - interval '20 minutes' where phone = ph;
  assert (portal_password_login(nid, 'student', 'Sama2026x')->>'ok')::boolean, 'بعد 10 دقائق يدخل';
  -- نسيان كلمة المرور: النوع «نسي كلمة المرور»
  perform set_config('app.uid', gen_random_uuid()::text, true);
  perform request_login(nid, 'student');
  perform set_config('app.uid', v_admin::text, true);
  assert exists (select 1 from jsonb_array_elements(admin_login_requests()) x where x->>'phone' = ph and x->>'kind' = 'forgot'), 'نوع الطلب نسي كلمة المرور';
  -- الصلاحيات
  assert not has_function_privilege('anon', 'login_wait_status(text)', 'execute') and has_function_privilege('authenticated', 'login_wait_status(text)', 'execute')
     and not has_function_privilege('authenticated', 'act_left(text, uuid, timestamptz)', 'execute'), 'الصلاحيات';
  delete from device_sessions where phone = ph; delete from activation_attempts where phone = ph; delete from portal_passwords where phone = ph;
end $$;
