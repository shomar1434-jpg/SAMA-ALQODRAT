-- الخطوة CH: قاعة البث الداخلية — البدء عند مشاركة الشاشة يشعر متدربي النطاق، والمحادثة والأيدي والمايكات بصلاحيات الخادم، والتسجيل
\set ON_ERROR_STOP on
do $$
declare t1 uuid; t2 uuid; ok boolean; d date := riyadh_now()::date; v uuid; v_far uuid; r jsonb; s1 uuid; s2 uuid; i int; msg text;
begin
  insert into teachers(full_name, phone, section, subjects) values ('خالد قاعة البث', '0501004441', 'boys', '{كمي}') returning id into t1;
  insert into teachers(full_name, phone, section, subjects) values ('مدرب آخر', '0501004442', 'boys', '{كمي}') returning id into t2;
  perform register_subscription(jsonb_build_object('national_id','1059262712','full_name','ماجد سالم علي الشهري','phone','0559871101','gender','ذكر','plan_id',(select id from plans where tier='basic' and mode='in_person'),'accepted_policies',(select coalesce(jsonb_agg(id), '[]') from current_policies(d) where requires_acceptance)));
  perform register_subscription(jsonb_build_object('national_id','1048293716','full_name','نوف سالم علي الشهري','phone','0559871102','gender','أنثى','plan_id',(select id from plans where tier='basic' and mode='in_person'),'accepted_policies',(select coalesce(jsonb_agg(id), '[]') from current_policies(d) where requires_acceptance)));
  update subscriptions set subjects = '{كمي,لفظي}' where trainee_id in (select id from trainees where phone in ('0559871101','0559871102'));
  select id into s1 from trainees where phone = '0559871101'; select id into s2 from trainees where phone = '0559871102';
  perform set_config('app.phone', '0501004441', true);
  v := (teacher_save_lecture(jsonb_build_object('title','شرح النسبة','subject','كمي','starts_at',now() + interval '5 minutes','minutes',60))->>'id')::uuid;
  v_far := (teacher_save_lecture(jsonb_build_object('title','بعد يومين','subject','كمي','starts_at',now() + interval '2 days','minutes',60))->>'id')::uuid;

  -- الصلاحية: المدرب ومتدرب النطاق فقط
  assert live_role(v) = 'teacher', 'المدرب صاحب القاعة';
  perform set_config('app.phone', '0501004442', true); assert live_role(v) is null, 'مدرب آخر لا يدخل';
  perform set_config('app.phone', '0559871102', true); assert live_role(v) is null, 'قسم آخر لا يدخل';
  perform set_config('app.phone', '0559871101', true); assert live_role(v) = 'student', 'متدرب النطاق';
  begin perform teacher_live(v, 'start'); ok := false; exception when others then ok := sqlerrm like '%غير مصرح%'; end; assert ok, 'المتدرب لا يبدأ البث';
  begin perform live_send(v, 'chat', '{"body":"مرحبا"}'); ok := false; exception when others then ok := sqlerrm like '%غير جارٍ%'; end; assert ok, 'لا محادثة قبل البدء';

  -- لا بدء قبل الموعد بأكثر من ربع ساعة
  perform set_config('app.phone', '0501004441', true);
  begin perform teacher_live(v_far, 'start'); ok := false; exception when others then ok := sqlerrm like '%ربع ساعة%'; end; assert ok, 'لا بث قبل موعده';
  -- البدء (مشاركة الشاشة): إشعار فوري لمتدرب النطاق مرة واحدة، وحدث الحالة
  perform teacher_live(v, 'start'); perform teacher_live(v, 'start');
  assert (select live_started_at is not null from lectures where id = v), 'بدأ البث';
  assert (select count(*) from notifications where trainee_id = s1 and kind = 'live_on' and dedupe_key = format('liveon:%s:%s', v, s1)) = 1, 'إشعار البدء مرة واحدة';
  assert not exists (select 1 from notifications where trainee_id = s2 and kind = 'live_on'), 'لا إشعار لقسم آخر';
  assert (select count(*) from live_events where lecture_id = v and kind = 'state') = 1, 'حدث البدء مرة واحدة';

  -- المتدرب: محادثة باسمه الأول، ويد، وتفاعل؛ ولا يتحكم في المايكات
  perform set_config('app.phone', '0559871101', true); perform set_config('app.uid', gen_random_uuid()::text, true);
  perform live_send(v, 'chat', '{"body":"  سؤال عن النسبة  "}');
  assert (select name = 'ماجد' and data->>'body' = 'سؤال عن النسبة' from live_events where lecture_id = v and kind = 'chat' order by id desc limit 1), 'الاسم الأول فقط والنص منظّف';
  perform live_send(v, 'hand'); perform live_send(v, 'react', '{"e":"👏"}');
  begin perform live_send(v, 'react', '{"e":"💣"}'); ok := false; exception when others then ok := sqlerrm like '%تفاعل%'; end; assert ok, 'تفاعل غير معروف مرفوض';
  begin perform live_send(v, 'mic', '{}'); ok := false; exception when others then ok := sqlerrm like '%غير مصرح%'; end; assert ok, 'المتدرب لا يرسل أحداث المدرب';
  begin perform live_send(v, 'chat', jsonb_build_object('body', repeat('أ', 301))); ok := false; exception when others then ok := sqlerrm like '%300%'; end; assert ok, 'حد طول الرسالة';
  r := live_join(v);
  assert r->>'role' = 'student' and not (r->>'mic_allowed')::boolean and r->'me'->>'name' = 'ماجد' and r->'people' is null, 'دخول المتدرب: المايك مغلق ولا قائمة حاضرين';
  assert (r->'lecture'->>'live_started_at') is not null, 'الحالة مباشرة';
  begin perform live_media_save(v, gen_random_uuid(), 'teacher', null, 'x', '[]'); ok := false; exception when others then ok := true; end;
  assert not has_function_privilege('authenticated', 'live_media_save(uuid, uuid, text, uuid, text, jsonb)', 'execute'), 'حفظ الوسائط لمفتاح الخدمة وحده';
  r := live_sfu_gate(v); assert not (r->>'push_audio')::boolean and not (r->>'push_video')::boolean, 'لا نشر صوت قبل الإذن';

  -- المدرب: يرى الحاضرين والأيدي، ويفتح مايك المتدرب ثم يغلق الكل
  perform set_config('app.phone', '0501004441', true);
  r := live_join(v);
  assert jsonb_array_length(r->'people') = 1 and r->'people'->0->>'name' = 'ماجد' and (r->>'expected')::int >= 1, 'الحاضرون للمدرب';
  assert exists (select 1 from jsonb_array_elements(r->'events') e where e->>'kind' = 'hand'), 'اليد المرفوعة تصل';
  begin perform teacher_live(v, 'mic', jsonb_build_object('trainee_id', s2, 'allowed', true)); ok := false; exception when others then ok := sqlerrm like '%خارج نطاق%'; end; assert ok, 'لا مايك لمتدرب خارج النطاق';
  perform teacher_live(v, 'mic', jsonb_build_object('trainee_id', s1, 'allowed', true));
  perform teacher_live(v, 'lower', jsonb_build_object('trainee_id', s1));
  perform set_config('app.phone', '0559871101', true);
  assert (live_join(v)->>'mic_allowed')::boolean and (live_sfu_gate(v)->>'push_audio')::boolean and not (live_sfu_gate(v)->>'push_video')::boolean, 'المايك مفتوح للمتدرب صوتًا فقط';
  perform set_config('app.phone', '0501004441', true);
  perform teacher_live(v, 'mics', '{"open":false}');
  perform teacher_live(v, 'pip', '{"x":5,"y":-1,"w":0.9}');
  assert (select (pip->>'w')::numeric = 0.45 and (pip->>'x')::numeric = 0.55 and (pip->>'y')::numeric = 0 from lectures where id = v), 'موضع الكاميرا داخل الإطار';
  perform set_config('app.phone', '0559871101', true);
  assert not (live_join(v)->>'mic_allowed')::boolean, 'إغلاق الكل يلغي الإذن الفردي';
  -- حد الأحداث في الدقيقة
  for i in 1..30 loop begin perform live_send(v, 'react', '{"e":"👍"}'); exception when others then msg := sqlerrm; exit; end; end loop;
  assert msg like '%انتظر قليلًا%', 'حد 20 حدثًا في الدقيقة';

  -- التسجيل: المدرب يرفع أجزاءه، والمتدرب يشاهدها بعد الانتهاء فقط
  perform set_config('app.phone', '0501004441', true);
  assert lecture_upload_ok(v || '/0.webm') and not lecture_upload_ok(v || '/0.mp4') and not lecture_upload_ok(v_far || '/0.webm'), 'الرفع لبث جارٍ بصيغته';
  perform teacher_live_part(v, 0, 600, 30000000);
  perform set_config('app.phone', '0501004442', true);
  begin perform teacher_live_part(v, 1, 600, 1); ok := false; exception when others then ok := sqlerrm like '%غير مصرح%'; end; assert ok, 'مدرب آخر لا يرفع';
  perform set_config('app.phone', '0559871101', true);
  assert not lecture_object_ok(v || '/0.webm'), 'لا مشاهدة للتسجيل قبل الانتهاء';
  assert jsonb_array_length((select e->'parts' from jsonb_array_elements(portal_data('student')->'lectures') e where e->>'id' = v::text)) = 0, 'لا أجزاء قبل الانتهاء';
  perform set_config('app.phone', '0501004441', true);
  perform teacher_live(v, 'end');
  assert (select status = 'ended' and live_ended_at is not null and not mics_open from lectures where id = v), 'انتهى البث';
  begin perform teacher_live(v, 'start'); ok := false; exception when others then ok := sqlerrm like '%انتهى%'; end; assert ok, 'لا إعادة بدء بعد الانتهاء';
  assert jsonb_array_length(portal_data('teacher')->'lecture_parts') = 1, 'المدرب يرى أجزاء تسجيله';
  perform set_config('app.phone', '0559871101', true);
  assert lecture_object_ok(v || '/0.webm'), 'المتدرب يشاهد التسجيل بعد الانتهاء';
  assert jsonb_array_length((select e->'parts' from jsonb_array_elements(portal_data('student')->'lectures') e where e->>'id' = v::text)) = 1, 'أجزاء التسجيل في بيانات المتدرب';
  perform set_config('app.phone', '0559871102', true);
  assert not lecture_object_ok(v || '/0.webm'), 'قسم آخر لا يشاهد';

  -- الصلاحيات
  assert not has_function_privilege('anon', 'live_join(uuid)', 'execute') and has_function_privilege('authenticated', 'teacher_live(uuid, text, jsonb)', 'execute')
     and not has_function_privilege('authenticated', 'live_emit(uuid, text, text, uuid, text, jsonb)', 'execute')
     and not has_function_privilege('authenticated', 'live_notify_start(lectures)', 'execute'), 'الصلاحيات';
end $$;
