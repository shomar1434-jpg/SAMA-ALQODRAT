-- الخطوة DS: قفل تخمين كلمة المرور الحالية، وحد المراسلة
\set ON_ERROR_STOP on
do $$
declare u uuid := gen_random_uuid(); r jsonb; ok boolean; ph text; i int; v_t uuid; v_teacher uuid;
begin
  select phone into ph from trainees t where exists (select 1 from subscriptions s where s.trainee_id = t.id) and phone ~ '^05[0-9]{8}$' order by t.id limit 1;
  delete from device_sessions where phone = ph; delete from activation_attempts where phone = ph; delete from portal_passwords where phone = ph;
  insert into device_sessions(uid, phone, role, label) values (u, ph, 'student', '');
  insert into portal_passwords(phone, role, pass_hash, set_at) values (ph, 'student', crypt('Sama2026x', gen_salt('bf', 4)), now());
  perform set_config('app.uid', u::text, true);
  for i in 1..5 loop r := portal_set_password('student', 'Other2026y', 'wrong' || i || 'x');
    assert not (r->>'ok')::boolean, 'الخاطئة ترد ok:false'; end loop;
  assert (select count(*) from activation_attempts where phone = ph and not activation_attempts.ok) = 5, 'المحاولات محفوظة';
  begin perform portal_set_password('student', 'Other2026y', 'Sama2026x'); ok := false; exception when others then ok := sqlerrm like '%محاولات كثيرة%'; end;
  assert ok, 'القفل بعد 5 حتى مع الصحيحة';
  delete from activation_attempts where phone = ph;
  r := portal_set_password('student', 'Other2026y', 'Sama2026x'); assert (r->>'ok')::boolean, 'الصحيحة تُقبل بعد زوال القفل';
  select id into v_t from trainees where phone = ph limit 1; select id into v_teacher from teachers limit 1;
  delete from messages where trainee_id = v_t;
  for i in 1..10 loop insert into messages(trainee_id, teacher_id, "from", text) values (v_t, v_teacher, 'student', 'س' || i); end loop;
  begin insert into messages(trainee_id, teacher_id, "from", text) values (v_t, v_teacher, 'student', 'س11'); ok := false; exception when others then ok := sqlerrm like '%رسائل كثيرة%'; end;
  assert ok, 'الرسالة الحادية عشرة في الدقيقة تُرفض';
  insert into messages(trainee_id, teacher_id, "from", text) values (v_t, v_teacher, 'teacher', 'رد');
  assert not has_function_privilege('anon', 'portal_set_password(text, text, text)', 'execute'), 'الزائر لا ينفّذ';
  raise exception 'rollback_ok';
exception when others then if sqlerrm <> 'rollback_ok' then raise; end if;
end $$;
