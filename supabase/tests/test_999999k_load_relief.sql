-- الخطوة CE: مسودة الاختبار لا ترفع رقم الإصدار، وفتح الإدارة مهلة جديدة يرفع قفل المحاولات، ورسالة القفل بالدقائق
\set ON_ERROR_STOP on
do $$
declare v_admin uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); r jsonb; c text; ph text; nid text; v0 bigint; v1 bigint; i int; msg text;
begin
  -- 1) مشغّل الإصدار
  assert not exists (select 1 from pg_trigger t join pg_class k on k.oid = t.tgrelid where t.tgname = 'signal_data_change' and k.relname = 'notifications'), 'لا مشغّل على الإشعارات';
  assert exists (select 1 from pg_trigger t join pg_class k on k.oid = t.tgrelid where t.tgname = 'signal_data_change' and k.relname = 'device_sessions'), 'جلسات الأجهزة ترفع الإصدار (الخطوة CF)';
  assert exists (select 1 from pg_trigger t join pg_class k on k.oid = t.tgrelid where t.tgname = 'signal_data_change' and k.relname = 'submissions'), 'المشغّل باقٍ على التسليمات';

  -- 2) القفل
  select phone, national_id into ph, nid from trainees t where exists (select 1 from subscriptions s where s.trainee_id = t.id) and phone ~ '^05[0-9]{8}$' and national_id ~ '^[12][0-9]{9}$'
     and not exists (select 1 from trainees x where x.phone = t.phone and x.id <> t.id) order by t.id limit 1 offset 3;
  delete from device_sessions where phone = ph; delete from activation_attempts where phone = ph; delete from activation_windows where phone = ph; delete from login_requests where phone = ph;
  insert into auth.users(id, email) values (v_admin, 'ce-admin@test'); insert into admins(user_id, role) values (v_admin, 'staff');
  perform set_config('app.uid', v_admin::text, true);
  perform admin_open_activation(ph, 'student', 15);
  perform set_config('app.uid', u1::text, true);
  for i in 1..5 loop assert not (activate_device(nid, '000000', 'student')->>'ok')::boolean, 'رمز خاطئ'; end loop;
  r := request_login(nid, 'student'); c := r->>'code';
  begin perform activate_device(nid, c, 'student'); assert false, 'كان يجب القفل';
  exception when others then msg := sqlerrm; end;
  assert msg like 'محاولات كثيرة خاطئة. حاول بعد % دقيقة%', 'رسالة القفل بالدقائق: ' || msg;
  -- مهلة جديدة من الإدارة ترفع القفل
  update activation_attempts set at = at - interval '1 second' where phone = ph;
  perform set_config('app.uid', v_admin::text, true);
  perform admin_open_activation(ph, 'student', 15);
  perform set_config('app.uid', u1::text, true);
  r := request_login(nid, 'student'); c := r->>'code';
  assert c is not null, 'الرمز يصدر بعد المهلة الجديدة رغم كثرة الطلبات السابقة';
  assert (activate_device(nid, c, 'student')->>'ok')::boolean, 'المهلة الجديدة رفعت القفل';
end $$;

-- 3) مسودة الاختبار لا ترفع الإصدار، والتسليم يرفعه (كل جملة معاملة مستقلة)
create temp table _ce(v bigint);
insert into _ce select version from app_data_revision where id = 1;
update submissions set answers = coalesce(answers, '{}'::jsonb) || '{"x":"a"}' where id = (select id from submissions where status = 'draft' limit 1);
do $$ begin assert (select version from app_data_revision where id = 1) = (select v from _ce), 'حفظ المسودة لا يرفع الإصدار'; end $$;
insert into submissions(assignment_id, trainee_id, answer, status) select a.id, t.id, 'x', 'draft' from assignments a, trainees t
 where not exists (select 1 from submissions s where s.assignment_id = a.id and s.trainee_id = t.id) limit 1;
do $$ begin assert (select version from app_data_revision where id = 1) = (select v from _ce), 'بدء المسودة لا يرفع الإصدار'; end $$;
update submissions set status = 'submitted' where id = (select id from submissions where status = 'draft' order by id limit 1);
do $$ begin assert (select version from app_data_revision where id = 1) > (select v from _ce), 'التسليم يرفع الإصدار'; end $$;
