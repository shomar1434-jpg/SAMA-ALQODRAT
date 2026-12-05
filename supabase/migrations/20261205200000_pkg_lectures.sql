-- الخطوة CN (طلب المالك 5 ديسمبر): جدولة كل جلسات القدرات والتحصيلي للجنسين في قاعة البث لكل مدرب.
-- لكل مدرب نشط ولكل مقرر من مقرراته محاضرة في كل جلسة لقسمه (session_on بالاستثناءات)، بموعدها ومدتها كاملة،
-- لليوم والأيام السبعة التالية، وتتجدد كل ساعة (pg_cron). البث اختياري، ولا تنبيه إلا عند بدء المدرب للبث (teacher_live).
-- ما لم يبدأ بثه يتبع الجدول: المنقولة يُحدَّث موعدها، والملغاة تُلغى محاضرتها. ↔ pkgLectures في src/studio_logic.js
-- ويُصلح teacher_delete_lecture ليعمل مع وجود عمود slot_id أو غيابه (to_jsonb)، ويُبقي محاضرة الجدول ويحذف بثها وحده.

alter table lectures add column if not exists pkg_key text;
create unique index if not exists lectures_pkg_key on lectures(pkg_key) where pkg_key is not null;

create or replace function ensure_pkg_lectures(p_days int default 8) returns int
language plpgsql volatile security definer set search_path = public as $$
declare d date := riyadh_now()::date; n int := 0; k int; r record;
begin
  for r in
    select t.id as teacher_id, t.section, sub, dd::date as day, s.start_time, s.end_time
    from teachers t cross join unnest(t.subjects) sub cross join generate_series(d, d + greatest(1, least(p_days, 14)) - 1, interval '1 day') dd
    left join lateral (select * from session_on(t.section, dd::date)) s on true
    where coalesce(t.active, true) and t.section in ('boys', 'girls')
  loop
    if r.start_time is null then
      update lectures set status = 'cancelled', updated_at = now()
        where pkg_key = 'pkg:' || r.teacher_id || ':' || r.sub || ':' || r.day and live_started_at is null and status = 'scheduled';
      continue;
    end if;
    insert into lectures(teacher_id, section, subject, title, starts_at, minutes, youtube_id, recording, status, pkg_key)
      values (r.teacher_id, r.section, r.sub, 'جلسة ' || r.sub || ' · ' || case r.section when 'boys' then 'البنين' else 'البنات' end,
        (r.day + r.start_time) at time zone 'Asia/Riyadh', greatest(15, (extract(epoch from (r.end_time - r.start_time)) / 60)::int), '', true, 'scheduled',
        'pkg:' || r.teacher_id || ':' || r.sub || ':' || r.day)
      on conflict (pkg_key) where pkg_key is not null do nothing;
    get diagnostics k = row_count; n := n + k;
    update lectures set starts_at = (r.day + r.start_time) at time zone 'Asia/Riyadh',
        minutes = greatest(15, (extract(epoch from (r.end_time - r.start_time)) / 60)::int), status = 'scheduled', updated_at = now()
      where pkg_key = 'pkg:' || r.teacher_id || ':' || r.sub || ':' || r.day and live_started_at is null and status <> 'ended'
        and (starts_at <> (r.day + r.start_time) at time zone 'Asia/Riyadh' or status = 'cancelled'
          or minutes <> greatest(15, (extract(epoch from (r.end_time - r.start_time)) / 60)::int));
  end loop;
  return n;
end $$;

create or replace function teacher_delete_lecture(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare l lectures; j jsonb; v_me uuid := (me_teacher()).id;
begin
  if v_me is null then raise exception 'غير مصرح'; end if;
  select * into l from lectures where id = p_id for update;
  if l.id is null or l.teacher_id <> v_me then raise exception 'غير مصرح'; end if;
  if nullif(l.youtube_id, '') is not null then raise exception 'هذه محاضرة يوتيوب؛ تُلغى من «محاضراتي»'; end if;
  if l.live_started_at is not null and l.live_ended_at is null then raise exception 'البث جارٍ؛ أنهِ البث أولًا ثم احذفه'; end if;
  j := to_jsonb(l);
  delete from notifications where dedupe_key like 'liveon:' || p_id::text || ':%';
  if j->>'slot_id' is not null or j->>'pkg_key' is not null then
    delete from lecture_parts where lecture_id = p_id; delete from live_events where lecture_id = p_id;
    delete from live_presence where lecture_id = p_id; delete from live_mics where lecture_id = p_id;
    delete from live_media where lecture_id = p_id; delete from live_peers where lecture_id = p_id;
    update lectures set live_started_at = null, live_ended_at = null, mics_open = false,
      status = case when status = 'ended' then 'scheduled' else status end, updated_at = now() where id = p_id;
    return jsonb_build_object('ok', true, 'kept', true);
  end if;
  delete from lectures where id = p_id;
  return jsonb_build_object('ok', true, 'kept', false);
end $$;

revoke execute on function ensure_pkg_lectures(int) from public, anon, authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function ensure_pkg_lectures(int) to service_role'; end if; end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sama-pkg-lectures', '7 * * * *', 'select public.ensure_pkg_lectures()');
  end if;
end $$;

select ensure_pkg_lectures();
