-- الخطوة CP: سياسة قراءة واحدة لأحداث القاعة، ومفتاح أساسي لـ live_media
\set ON_ERROR_STOP on
do $$
begin
  assert (select count(*) from pg_policies where schemaname = 'public' and tablename = 'live_events' and cmd = 'SELECT') = 1, 'سياسة قراءة واحدة لأحداث القاعة';
  assert exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'live_events' and policyname = 'live_events_read'
    and roles = '{authenticated}' and qual ~ 'is_admin' and qual ~ 'live_role'), 'الشرطان نفساهما: المسؤول أو المشارك';
  assert not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'live_events' and cmd <> 'SELECT'), 'لا كتابة مباشرة';
  assert exists (select 1 from pg_constraint where conrelid = 'public.live_media'::regclass and contype = 'p'), 'live_media لها مفتاح أساسي';
  assert exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'live_media_one'), 'القيد الفريد باقٍ';
end $$;
