-- الخطوة CS: التحديث الحي ببث من القاعدة (لا يُفشل الكتابة إن تعذّر البث)، وبدء الاختبار مع أسئلته في رد واحد
\set ON_ERROR_STOP on
-- البث: المشغّل يعمل ويرفع الإصدار وإن لم تكن خدمة Realtime موجودة (الاختبار المحلي بلا مخطط realtime)
create temp table _rv2 as select version as v0 from public.app_data_revision where id = 1;
update public.plans set sort = sort + 1 where id = (select id from public.plans order by id limit 1);
update public.plans set sort = sort - 1 where id = (select id from public.plans order by id limit 1);
do $$ begin assert (select version from public.app_data_revision where id = 1) = (select v0 from _rv2) + 2, 'الكتابة والإصدار يعملان مع البث'; end $$;
do $$
declare s1 uuid; p1 text; other uuid; d date := riyadh_now()::date; a assignments; ids jsonb; r jsonb; ok boolean;
begin
  assert exists (select 1 from pg_trigger where tgname = 'live_event_broadcast' and tgrelid = 'public.live_events'::regclass), 'مشغّل بث أحداث القاعة';
  assert rt_topic_ok('app-data-revision') and not rt_topic_ok('anything') and not rt_topic_ok('live:not-a-uuid'), 'قنوات البث المسموحة';
  assert not rt_topic_ok('live:' || gen_random_uuid()), 'قناة محاضرة لا يشارك فيها المتصل مرفوضة';
  assert not has_function_privilege('authenticated', 'sama_internal.rt_send(jsonb,text,text)', 'execute'), 'الإرسال داخلي فقط';

  -- بدء الاختبار مع الأسئلة
  select t.id, t.phone into s1, p1 from trainees t join subscriptions s on s.trainee_id = t.id where s.section = 'boys' and 'كمي' = any(s.subjects) and s.status in ('pending','active') and t.phone ~ '^05' and (select count(*) from trainees z where z.phone = t.phone) = 1 order by t.id limit 1;
  select t.id into other from trainees t where t.id <> s1 and t.phone <> p1 limit 1;
  select jsonb_agg(id) into ids from questions where code in ('KT-01','KT-02');
  perform set_config('app.phone', '0501009801', true);
  perform teacher_save_assignment(jsonb_build_object('kind','quiz','subject','كمي','title','اختبار البدء السريع','publish_date',d,'due_date',d + 2,'question_ids',ids));
  select * into a from assignments where title = 'اختبار البدء السريع';
  perform set_config('app.phone', p1, true);
  begin perform student_quiz_begin(jsonb_build_object('trainee_id', other, 'assignment_id', a.id)); ok := false; exception when others then ok := true; end;
  assert ok, 'لا بدء لمتدرب آخر';
  r := student_quiz_begin(jsonb_build_object('trainee_id', s1, 'assignment_id', a.id));
  assert r->>'status' = 'draft' and r ? 'deadline', 'البدء كما في student_start_quiz';
  assert jsonb_array_length(r->'quiz') = 2 and not ((r->'quiz'->0) ? 'correct') and not ((r->'quiz'->0) ? 'explanation'), 'الأسئلة بلا الإجابة الصحيحة ولا التفسير';
  assert r->'submission'->>'status' = 'draft' and (r->'submission'->>'trainee_id')::uuid = s1 and not ((r->'submission') ? 'review'), 'المسودة بلا مراجعة';
  r := student_quiz_begin(jsonb_build_object('trainee_id', s1, 'assignment_id', a.id));
  assert (r->>'again')::boolean and jsonb_array_length(r->'quiz') = 2, 'إعادة الضغط تعيد الأسئلة نفسها دون إعادة العدّ';
  perform student_submit(jsonb_build_object('trainee_id', s1, 'assignment_id', a.id, 'answers', '{}'::jsonb));
  r := student_quiz_begin(jsonb_build_object('trainee_id', s1, 'assignment_id', a.id));
  assert not (r ? 'quiz') and r->>'status' = 'graded', 'بعد التسليم لا أسئلة: الواجهة تعيد تحميل البوابة';
  assert not has_function_privilege('anon', 'student_quiz_begin(jsonb)', 'execute'), 'لا تنفيذ للزائر';
  perform set_config('app.phone', '', true);
end $$;
\echo 'PASS realtime broadcast + quiz begin'

-- مع خدمة Realtime (بديل يسجّل الرسائل): رسالة واحدة لكل جدول متغيّر، بالرقم وأسماء الجداول فقط، على القناة الخاصة
create schema if not exists realtime;
create table realtime._sent(payload jsonb, event text, topic text, private boolean);
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql as $$ insert into realtime._sent values (payload, event, topic, private) $$;
update public.plans set sort = sort + 1 where id = (select id from public.plans order by id limit 1);
do $$ declare m record; begin
  select * into m from realtime._sent order by ctid desc limit 1;
  assert m.topic = 'app-data-revision' and m.event = 'rev' and m.private, 'رسالة الإصدار على القناة الخاصة';
  assert (m.payload->>'version')::bigint = (select version from public.app_data_revision where id = 1)
     and (m.payload->'tables') ? 'plans' and (select count(*) from jsonb_object_keys(m.payload)) = 2, 'الرسالة: الرقم وأسماء الجداول فقط';
end $$;
-- تعطّل البث لا يُفشل الكتابة
create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql as $$ begin raise exception 'down'; end $$;
update public.plans set sort = sort - 1 where id = (select id from public.plans order by id limit 1);
drop schema realtime cascade;
\echo 'PASS realtime send payload'
