-- الخطوة CS (قرار المالك 11 ديسمبر): نسبة اجتياز موحّدة 75٪ للحضوري وعن بُعد.
-- مصدر واحد هو settings.cert_threshold (حد الاجتياز، 75٪): يحدد استحقاق الإفادة من أيام البرنامج كما كان،
-- وصار يحدد أيضًا متى يُحتسب يوم البث حضورًا (البقاء 75٪ من مدة المحاضرة) بدل النسبة المستقلة live_att_min_pct (50٪).
-- لا يتغير شيء في الحضوري ولا في البرامج غير المرخّصة. ↔ liveMinPct في src/live_attendance.js

create or replace function live_min_pct() returns int language sql stable security definer set search_path = public as $$
  select least(100, greatest(1, coalesce((select cert_threshold from settings where id = 1), 75)));
$$;
revoke execute on function live_min_pct() from public, anon, authenticated;

create or replace function live_credit(p_lecture uuid, p_trainee uuid) returns void language plpgsql volatile security definer set search_path = public as $$
declare l lectures; secs int; need int; en enrollments; g programs; d date; pl uuid; t trainees;
begin
  select * into l from lectures where id = p_lecture;
  if l.id is null or l.test_only then return; end if;
  secs := live_attended_seconds(p_lecture, p_trainee);
  need := ceil(l.minutes * 60 * live_min_pct() / 100.0);
  if secs < need then return; end if;
  select * into t from trainees where id = p_trainee;
  d := (l.starts_at at time zone 'Asia/Riyadh')::date;
  if l.cohort_id is not null then
    select * into g from programs where id = (select program_id from cohorts where id = l.cohort_id);
    if not coalesce(g.elearning_licensed, false) then return; end if;
    select * into en from enrollments where cohort_id = l.cohort_id and trainee_id = p_trainee and status <> 'ملغى' limit 1;
    if en.id is null then return; end if;
    insert into attendance(enrollment_id, cohort_id, program_id, trainee_id, att_date, status, manual)
      values (en.id, en.cohort_id, en.program_id, en.trainee_id, d, 'حاضر', false) on conflict (enrollment_id, att_date) do nothing;
    if not coalesce(t.is_test, false) then
      insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status) values ('attended', p_trainee, 'program', g.id, p_lecture, xapi_initial_status()) on conflict do nothing;
    end if;
  elsif l.subject is not null and not coalesce(t.is_test, false) then
    select s.plan_id into pl from subscriptions s join plans p on p.id = s.plan_id
      where s.trainee_id = p_trainee and s.status in ('pending','active') and s.section = l.section and l.subject = any(s.subjects) and p.elearning_licensed limit 1;
    if pl is not null then
      insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status) values ('attended', p_trainee, 'plan', pl, p_lecture, xapi_initial_status()) on conflict do nothing;
    end if;
  end if;
end $$;
revoke execute on function live_credit(uuid, uuid) from public, anon, authenticated;

create or replace function teacher_live_attendance(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare l lectures; pct int := live_min_pct();
begin
  select * into l from lectures where id = p_id;
  if l.id is null or not (is_admin() or coalesce(l.teacher_id = (me_teacher()).id, false)) then raise exception 'غير مصرح'; end if;
  return jsonb_build_object('lecture', jsonb_build_object('id', l.id, 'title', l.title, 'starts_at', l.starts_at, 'minutes', l.minutes,
      'live_started_at', l.live_started_at, 'live_ended_at', l.live_ended_at, 'cohort_id', l.cohort_id), 'min_pct', pct,
    'rows', coalesce((select jsonb_agg(r order by r->>'name') from (
      select jsonb_build_object('trainee_id', t.id, 'name', t.full_name, 'segments', count(a.id), 'first', min(a.joined_at), 'last', max(a.left_at),
               'seconds', coalesce(sum(extract(epoch from (a.left_at - a.joined_at)))::int, 0)) r
        from trainees t left join live_attendance a on a.trainee_id = t.id and a.lecture_id = p_id
       where t.id in (select lecture_trainee_ids(p_id)) or t.id in (select trainee_id from live_attendance where lecture_id = p_id)
       group by t.id, t.full_name) q), '[]'::jsonb));
end $$;
revoke execute on function teacher_live_attendance(uuid) from public, anon;
grant execute on function teacher_live_attendance(uuid) to authenticated;

-- النسبة المستقلة لم تعد مستعملة: تُحذف حتى لا يُظن أنها تتحكم في شيء (لم تُعدَّل منذ إضافتها اليوم)
alter table settings drop column if exists live_att_min_pct;
