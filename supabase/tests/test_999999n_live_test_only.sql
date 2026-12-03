-- الخطوة CI: «بث تجريبي» لا يدخله ولا يُشعَر به ولا يراه إلا الحساب التجريبي
\set ON_ERROR_STOP on
do $$
declare v uuid; d date := riyadh_now()::date; s_real uuid; s_test uuid; x jsonb; n1 text; n2 text;
begin
  insert into teachers(full_name, phone, section, subjects) values ('مدرب تجربة البث', '0501005517', 'boys', '{كمي}');
  loop n1 := '10' || lpad((floor(random() * 1e8))::bigint::text, 8, '0'); exit when saudi_id_valid(n1) and not exists (select 1 from trainees where national_id = n1); end loop;
  loop n2 := '10' || lpad((floor(random() * 1e8))::bigint::text, 8, '0'); exit when n2 <> n1 and saudi_id_valid(n2) and not exists (select 1 from trainees where national_id = n2); end loop;
  perform register_subscription(jsonb_build_object('national_id',n1,'full_name','سعيد فهد علي العمري','phone','0559876611','gender','ذكر','plan_id',(select id from plans where tier='basic' and mode='in_person'),'accepted_policies',(select coalesce(jsonb_agg(id), '[]') from current_policies(d) where requires_acceptance)));
  select id into s_real from trainees where phone = '0559876611';
  perform register_subscription(jsonb_build_object('national_id',n2,'full_name','مكي سالم علي الشهري','phone','0559876612','gender','ذكر','plan_id',(select id from plans where tier='basic' and mode='in_person'),'accepted_policies',(select coalesce(jsonb_agg(id), '[]') from current_policies(d) where requires_acceptance)));
  select id into s_test from trainees where phone = '0559876612'; update trainees set is_test = true where id = s_test;
  update subscriptions set subjects = '{كمي}', status = 'active' where trainee_id in (s_real, s_test);
  perform set_config('app.phone', '0501005517', true);
  v := (teacher_save_lecture(jsonb_build_object('title','تجربة القاعة','subject','كمي','starts_at',now(),'minutes',30,'test_only',true))->>'id')::uuid;
  assert (select test_only from lectures where id = v), 'حُفظ كبث تجريبي';
  perform teacher_live(v, 'start');
  assert exists (select 1 from notifications where trainee_id = s_test and kind = 'live_on' and dedupe_key like 'liveon:' || v || '%'), 'الحساب التجريبي يُشعَر';
  assert not exists (select 1 from notifications where trainee_id = s_real and kind = 'live_on' and dedupe_key like 'liveon:' || v || '%'), 'المتدرب الحقيقي لا يُشعَر';
  perform teacher_save_lecture(jsonb_build_object('id', v, 'title','تجربة القاعة','subject','كمي','starts_at',now(),'minutes',30,'test_only',false));
  assert (select test_only from lectures where id = v), 'لا يُلغى «تجريبي» بعد بدء البث';
  perform set_config('app.phone', '0559876611', true);
  assert live_role(v) is null, 'المتدرب الحقيقي لا يدخل';
  x := portal_data('student')->'lectures';
  assert not exists (select 1 from jsonb_array_elements(coalesce(x, '[]')) e where e->>'id' = v::text), 'ولا يرى المحاضرة';
  perform set_config('app.phone', '0559876612', true);
  assert live_role(v) = 'student', 'الحساب التجريبي يدخل';
  assert exists (select 1 from jsonb_array_elements(portal_data('student')->'lectures') e where e->>'id' = v::text), 'ويراها';
  assert not has_function_privilege('authenticated', 'teacher_save_lecture_base(jsonb)', 'execute'), 'الأصل داخلي';
end $$;
