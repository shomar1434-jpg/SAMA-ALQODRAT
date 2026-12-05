-- الخطوة CN: جلسات الباقات تُجدول في قاعة كل مدرب، وتتبع الجدول، ولا تتكرر، والحذف يُبقي محاضرة الجدول
\set ON_ERROR_STOP on
do $$
declare t uuid; d date; v uuid; n int; x jsonb;
begin
  insert into teachers(full_name, phone, section, subjects) values ('مدرب جدولة الباقات', '0501005520', 'girls', '{لفظي}') returning id into t;
  perform ensure_pkg_lectures(8);
  select min(dd)::date into d from generate_series(riyadh_now()::date, riyadh_now()::date + 7, interval '1 day') dd where (select start_time from session_on('girls', dd::date)) is not null;
  assert d is not null, 'جلسة للبنات خلال أسبوع';
  select id into v from lectures where pkg_key = 'pkg:' || t || ':لفظي:' || d;
  assert v is not null, 'محاضرة للمدرب في جلسة قسمه';
  assert (select minutes from lectures where id = v) = (select (extract(epoch from (end_time - start_time)) / 60)::int from session_on('girls', d)), 'بمدة الجلسة كاملة';
  assert not exists (select 1 from notifications where dedupe_key like 'liveon:' || v || '%'), 'لا تنبيه قبل بدء البث';
  n := (select count(*) from lectures where teacher_id = t); perform ensure_pkg_lectures(8);
  assert (select count(*) from lectures where teacher_id = t) = n, 'لا تتكرر';
  insert into schedule_exceptions(section, date, type, note) values ('girls', d, 'cancel', 'اختبار');
  perform ensure_pkg_lectures(8);
  assert (select status from lectures where id = v) = 'cancelled', 'الجلسة الملغاة تُلغى محاضرتها';
  delete from schedule_exceptions where section = 'girls' and date = d and note = 'اختبار';
  perform ensure_pkg_lectures(8);
  assert (select status from lectures where id = v) = 'scheduled', 'وتعود عند رفع الإلغاء';
  update lectures set starts_at = now() - interval '5 minutes', minutes = 60 where id = v;
  perform set_config('app.phone', '0501005520', true);
  perform teacher_live(v, 'start'); perform teacher_live(v, 'end');
  x := teacher_delete_lecture(v);
  assert (x->>'kept')::boolean and exists (select 1 from lectures where id = v and live_started_at is null), 'حذف البث يُبقي محاضرة الجدول';
  assert not has_function_privilege('authenticated', 'ensure_pkg_lectures(int)', 'execute'), 'التوليد داخلي';
end $$;
