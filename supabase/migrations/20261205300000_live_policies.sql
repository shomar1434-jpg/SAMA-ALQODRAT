-- الخطوة CP (طلب المالك 5 ديسمبر، من الفحص اليومي): تحسين أداء قاعة البث دون تغيير الصلاحيات
-- • live_events: سياستا قراءة متساهلتان (live_events_admin للمسؤول وlive_events_member للمشارك) تُقيَّمان معًا لكل صف
--   (تحذير المستشار multiple_permissive_policies) ← سياسة واحدة بالشرطين نفسيهما.
--   المسؤول جلسة مصادقة دائمًا، فقصرها على authenticated لا يُنقص أحدًا؛ و(select is_admin()) تُحسب مرة للاستعلام.
-- • live_media بلا مفتاح أساسي (no_primary_key) ← عمود id هوية مفتاحًا أساسيًا؛ القيد الفريد live_media_one باقٍ،
--   والدوال تذكر أعمدتها صراحة فلا تتأثر.
drop policy if exists live_events_admin on live_events;
drop policy if exists live_events_member on live_events;
drop policy if exists live_events_read on live_events;
create policy live_events_read on live_events for select to authenticated
  using ((select is_admin()) or live_role(lecture_id) is not null);

alter table live_media add column if not exists id bigint generated always as identity;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.live_media'::regclass and contype = 'p') then
    alter table live_media add constraint live_media_pkey primary key (id);
  end if;
end $$;
