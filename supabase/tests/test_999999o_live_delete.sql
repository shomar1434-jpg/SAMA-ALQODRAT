-- الخطوة CM: «حذف البث» للمدرب — بثوثه وحده، لا أثناء البث، والمحاضرة الإضافية تُحذف، ومحاضرة الجدول يُحذف بثها وحده
\set ON_ERROR_STOP on
do $$
declare v uuid; w uuid; s uuid; d date := riyadh_now()::date; x jsonb; ok boolean;
begin
  insert into teachers(full_name, phone, section, subjects) values ('مدرب حذف البث', '0501005518', 'boys', '{كمي}');
  insert into teachers(full_name, phone, section, subjects) values ('مدرب آخر للحذف', '0501005519', 'boys', '{كمي}');
  perform set_config('app.phone', '0501005518', true);
  v := (teacher_save_lecture(jsonb_build_object('title','بث بالخطأ','subject','كمي','starts_at',now(),'minutes',30,'test_only',true))->>'id')::uuid;
  perform teacher_live(v, 'start');
  perform teacher_live(v, 'lower', '{}'::jsonb);
  ok := false; begin perform teacher_delete_lecture(v); exception when others then ok := true; end;
  assert ok, 'لا حذف أثناء البث';
  perform teacher_live(v, 'end');
  insert into lecture_parts(lecture_id, idx, path, seconds, bytes) values (v, 0, v::text || '/0.webm', 60, 10);
  assert lecture_delete_ok(v::text || '/0.webm'), 'المدرب يحذف ملفات تسجيله بعد الانتهاء';
  perform set_config('app.phone', '0501005519', true);
  assert not lecture_delete_ok(v::text || '/0.webm'), 'ولا يحذفها مدرب آخر';
  ok := false; begin perform teacher_delete_lecture(v); exception when others then ok := true; end;
  assert ok, 'مدرب آخر لا يحذف البث';
  perform set_config('app.phone', '0501005518', true);
  x := teacher_delete_lecture(v);
  assert not (x->>'kept')::boolean and not exists (select 1 from lectures where id = v), 'المحاضرة الإضافية تُحذف';
  assert not exists (select 1 from live_events where lecture_id = v) and not exists (select 1 from lecture_parts where lecture_id = v), 'والأحداث والتسجيلات';
  assert not exists (select 1 from notifications where dedupe_key like 'liveon:' || v || ':%'), 'وإشعار بدء البث';
  -- محاضرة من الجدول الثابت: يُحذف البث وتبقى المحاضرة
  w := (teacher_save_lecture(jsonb_build_object('title','محاضرة الجدول','subject','كمي','starts_at',now(),'minutes',30,'test_only',true))->>'id')::uuid;
  insert into lecture_slots(teacher_id, section, title, subject, dow, start_time, minutes) select id, 'boys', 'ثابت', 'كمي', '{0,1,2,3,4,5,6}', '08:00', 60 from teachers where phone = '0501005518' returning id into s;
  update lectures set slot_id = s, slot_date = d where id = w;
  perform teacher_live(w, 'start'); perform teacher_live(w, 'end');
  x := teacher_delete_lecture(w);
  assert (x->>'kept')::boolean and exists (select 1 from lectures where id = w and live_started_at is null and live_ended_at is null and status = 'scheduled'), 'محاضرة الجدول تبقى بلا بث';
  assert not has_function_privilege('anon', 'teacher_delete_lecture(uuid)', 'execute'), 'لا تنفيذ لغير المسجّل';
end $$;
