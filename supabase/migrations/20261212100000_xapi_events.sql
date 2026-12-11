-- الخطوة CT (طلب المالك 11 ديسمبر): أحداث FutureX المتبقية للمرخّص إلكترونيًا — watched وattempted وcompleted.
-- • watched: مشاهدة تسجيل محاضرة البث، تُعدّ «مُشاهَدة» عند 90٪ من مدته (حد NELC). recording_views يحفظ ما شوهد لكل متدرب.
-- • attempted: كل اختبار مصحَّح (kind='quiz') لمتدرب في باقة مرخّصة لمقرر الاختبار.
-- • completed: إصدار الإفادة لمن بلغ حد الاجتياز الموحّد (75٪) في دفعة برنامج مرخّص.
-- كل المشغّلات محاطة بمعالجة أخطاء فلا تُعطّل التصحيح أو الإفادة أبدًا. لا إرسال: الطابور بوضع المعاينة.

create table if not exists recording_views (
  lecture_id uuid not null references lectures(id) on delete cascade,
  trainee_id uuid not null references trainees(id) on delete cascade,
  seconds int not null default 0 check (seconds >= 0),
  total int not null default 0 check (total >= 0),
  updated_at timestamptz not null default now(),
  primary key (lecture_id, trainee_id)
);
alter table recording_views enable row level security;
drop policy if exists recording_views_admin on recording_views;
create policy recording_views_admin on recording_views for select to authenticated using ((select is_admin()));

-- سياق الترخيص لمتدرب في محاضرة: دفعة برنامج مرخّص بتسجيل قائم، أو باقة مرخّصة للمقرر (↔ xapiLectureRef)
create or replace function xapi_lecture_ref(p_lecture uuid, p_trainee uuid) returns table(kind text, ref uuid)
language sql stable security definer set search_path = public as $$
  select 'program'::text, g.id from lectures l join cohorts c on c.id = l.cohort_id join programs g on g.id = c.program_id
   where l.id = p_lecture and g.elearning_licensed
     and exists (select 1 from enrollments e where e.cohort_id = c.id and e.trainee_id = p_trainee and e.status <> 'ملغى')
  union all
  select 'plan'::text, s.plan_id from lectures l join subscriptions s on s.trainee_id = p_trainee and s.status in ('pending','active')
     and s.section = l.section and l.subject = any(s.subjects) join plans p on p.id = s.plan_id
   where l.id = p_lecture and l.cohort_id is null and p.elearning_licensed
  limit 1 $$;

-- تقدّم مشاهدة التسجيل من بوابة المتدرب. p_seconds = مجموع ما شوهد فعليًا في الجهاز (لا موضع المؤشر)،
-- والخادم لا يقبل زيادة أكبر من الوقت المنقضي منذ آخر تحديث + 30ث، ولا يتجاوز مدة التسجيل.
create or replace function student_watch_progress(p_lecture uuid, p_seconds int) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t trainees; l lectures; tot int; v recording_views; cap int; sec int; need int; r record;
begin
  if my_phone() is null then raise exception 'غير مصرح'; end if;
  t := live_trainee(p_lecture);
  select * into l from lectures where id = p_lecture;
  if t.id is null or l.id is null or not coalesce(l.recording, false) then raise exception 'غير مصرح'; end if;
  select coalesce(sum(seconds), 0)::int into tot from lecture_parts where lecture_id = p_lecture;
  if tot = 0 then return jsonb_build_object('ok', true, 'seconds', 0, 'total', 0, 'watched', false); end if;
  select * into v from recording_views where lecture_id = p_lecture and trainee_id = t.id for update;
  cap := coalesce(v.seconds, 0) + ceil(extract(epoch from (now() - coalesce(v.updated_at, now() - interval '60 seconds'))))::int + 30;
  sec := least(tot, greatest(coalesce(v.seconds, 0), least(greatest(coalesce(p_seconds, 0), 0), cap)));
  insert into recording_views(lecture_id, trainee_id, seconds, total, updated_at) values (p_lecture, t.id, sec, tot, now())
    on conflict (lecture_id, trainee_id) do update set seconds = excluded.seconds, total = excluded.total, updated_at = now();
  need := ceil(tot * 0.9);
  if sec >= need and not coalesce(t.is_test, false) and not coalesce(l.test_only, false) then
    for r in select * from xapi_lecture_ref(p_lecture, t.id) loop
      insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status)
        values ('watched', t.id, r.kind, r.ref, p_lecture, xapi_initial_status()) on conflict do nothing;
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'seconds', sec, 'total', tot, 'watched', sec >= need);
end $$;

-- attempted: الاختبار المصحَّح لمتدرب في باقة مرخّصة لمقرره (أول تصحيح لكل تسليم)
create or replace function xapi_enqueue_attempt() returns trigger language plpgsql security definer set search_path = public as $$
declare a assignments; pl uuid;
begin
  begin
    if new.status = 'graded' and (tg_op = 'INSERT' or old.status is distinct from 'graded') then
      select * into a from assignments where id = new.assignment_id;
      if a.kind = 'quiz' and not coalesce((select is_test from trainees where id = new.trainee_id), false) then
        select s.plan_id into pl from subscriptions s join plans p on p.id = s.plan_id
         where s.trainee_id = new.trainee_id and s.status in ('pending','active') and s.section = a.section and a.subject = any(s.subjects) and p.elearning_licensed limit 1;
        if pl is not null then
          insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status)
            values ('attempted', new.trainee_id, 'plan', pl, new.id, xapi_initial_status()) on conflict do nothing;
        end if;
      end if;
    end if;
  exception when others then null;   -- لا يُعطّل التصحيح أبدًا
  end;
  return new;
end $$;
drop trigger if exists xapi_submission_attempted on submissions;
create trigger xapi_submission_attempted after insert or update of status on submissions
  for each row when (new.status = 'graded') execute function xapi_enqueue_attempt();

-- completed: إفادة الإتمام في دفعة برنامج مرخّص (تصدر لمن بلغ حد الاجتياز الموحّد)
create or replace function xapi_enqueue_completed() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if not new.revoked and exists (select 1 from programs where id = new.program_id and elearning_licensed)
       and not coalesce((select is_test from trainees where id = new.trainee_id), false) then
      insert into xapi_outbox(verb, trainee_id, ref_kind, ref_id, ctx_id, status)
        values ('completed', new.trainee_id, 'program', new.program_id, new.enrollment_id, xapi_initial_status()) on conflict do nothing;
    end if;
  exception when others then null;   -- لا يُعطّل إصدار الإفادة أبدًا
  end;
  return new;
end $$;
drop trigger if exists xapi_certificate_completed on certificates;
create trigger xapi_certificate_completed after insert on certificates for each row execute function xapi_enqueue_completed();

revoke execute on function xapi_lecture_ref(uuid, uuid), xapi_enqueue_attempt(), xapi_enqueue_completed() from public, anon, authenticated;
revoke execute on function student_watch_progress(uuid, int) from public, anon;
grant execute on function student_watch_progress(uuid, int) to authenticated;

-- كشف حضور البث للمدرب: يضاف ما شاهده كل متدرب من التسجيل (بالأسماء فقط)
create or replace function teacher_live_attendance(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare l lectures; pct int := live_min_pct(); tot int;
begin
  select * into l from lectures where id = p_id;
  if l.id is null or not (is_admin() or coalesce(l.teacher_id = (me_teacher()).id, false)) then raise exception 'غير مصرح'; end if;
  select coalesce(sum(seconds), 0)::int into tot from lecture_parts where lecture_id = p_id;
  return jsonb_build_object('lecture', jsonb_build_object('id', l.id, 'title', l.title, 'starts_at', l.starts_at, 'minutes', l.minutes,
      'live_started_at', l.live_started_at, 'live_ended_at', l.live_ended_at, 'cohort_id', l.cohort_id, 'rec_total', tot), 'min_pct', pct,
    'rows', coalesce((select jsonb_agg(r order by r->>'name') from (
      select jsonb_build_object('trainee_id', t.id, 'name', t.full_name, 'segments', count(a.id), 'first', min(a.joined_at), 'last', max(a.left_at),
               'seconds', coalesce(sum(extract(epoch from (a.left_at - a.joined_at)))::int, 0),
               'watched', coalesce((select v.seconds from recording_views v where v.lecture_id = p_id and v.trainee_id = t.id), 0)) r
        from trainees t left join live_attendance a on a.trainee_id = t.id and a.lecture_id = p_id
       where t.id in (select lecture_trainee_ids(p_id)) or t.id in (select trainee_id from live_attendance where lecture_id = p_id)
          or t.id in (select trainee_id from recording_views where lecture_id = p_id)
       group by t.id, t.full_name) q), '[]'::jsonb));
end $$;
revoke execute on function teacher_live_attendance(uuid) from public, anon;
grant execute on function teacher_live_attendance(uuid) to authenticated;

-- الطابور للإدارة: سياق الأحداث الجديدة (المحاضرة والمشاهدة، نتيجة الاختبار، نسبة الإتمام)
create or replace function admin_xapi_outbox(p_limit int default 300) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s settings;
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  select * into s from settings where id = 1;
  return jsonb_build_object(
    'futurex', s.futurex, 'lms_url', coalesce(s.futurex->>'lms_url', s.checkin_url, ''),
    'rows', coalesce((select jsonb_agg(r order by (r->>'created_at') desc) from (
      select jsonb_build_object('id', o.id, 'verb', o.verb, 'status', o.status, 'attempts', o.attempts, 'last_error', o.last_error,
               'occurred_at', o.occurred_at, 'created_at', o.created_at, 'sent_at', o.sent_at, 'ref_kind', o.ref_kind,
               'trainee', jsonb_build_object('id', t.id, 'national_id', t.national_id, 'full_name', t.full_name, 'phone', t.phone,
                                             'email', t.email, 'nationality', t.nationality, 'birth_date', t.birth_date),
               'object', case when o.ref_kind = 'program' then
                   (select jsonb_build_object('id', g.id, 'code', g.code, 'name', g.name, 'description', g.description, 'hours', g.hours,
                      'instructor', coalesce(
                        (select jsonb_build_object('name', coalesce(te.full_name, c.trainer, ''), 'email', coalesce(tc.email, ''))
                           from enrollments en join cohorts c on c.id = en.cohort_id
                           left join teachers te on te.id = c.teacher_id left join teacher_contacts tc on tc.teacher_id = te.id
                          where en.id = o.ctx_id),
                        (select jsonb_build_object('name', te.full_name, 'email', coalesce(tc.email, ''))
                           from lectures lx join teachers te on te.id = lx.teacher_id left join teacher_contacts tc on tc.teacher_id = te.id
                          where lx.id = o.ctx_id)))
                      from programs g where g.id = o.ref_id)
                 else (select jsonb_build_object('id', pl.id, 'code', pl.id::text, 'name', pl.name, 'description', pl.summary, 'hours', pl.hours,
                        'instructor', coalesce(
                          (select jsonb_build_object('name', te.full_name, 'email', coalesce(tc.email, ''))
                             from lectures lx join teachers te on te.id = lx.teacher_id left join teacher_contacts tc on tc.teacher_id = te.id where lx.id = o.ctx_id),
                          (select jsonb_build_object('name', te.full_name, 'email', coalesce(tc.email, ''))
                             from submissions sb join assignments a on a.id = sb.assignment_id join teachers te on te.id = a.teacher_id
                             left join teacher_contacts tc on tc.teacher_id = te.id where sb.id = o.ctx_id)))
                         from plans pl where pl.id = o.ref_id) end,
               'lecture', case when o.verb in ('attended','watched') then
                   (select jsonb_build_object('id', lx.id, 'title', lx.title, 'starts_at', lx.starts_at, 'minutes', lx.minutes,
                      'seconds', case when o.verb = 'watched'
                                   then (select v.seconds from recording_views v where v.lecture_id = lx.id and v.trainee_id = o.trainee_id)
                                   else live_attended_seconds(lx.id, o.trainee_id) end,
                      'total', (select coalesce(sum(p.seconds), 0)::int from lecture_parts p where p.lecture_id = lx.id))
                      from lectures lx where lx.id = o.ctx_id) end,
               'result', case when o.verb = 'attempted' then
                   (select jsonb_build_object('id', sb.id, 'assignment_id', a.id, 'title', a.title, 'score', coalesce(sb.best_score, sb.score), 'max_score', a.max_score,
                      'questions', case when jsonb_typeof(a.quiz) = 'array' then jsonb_array_length(a.quiz) else 0 end, 'started_at', sb.started_at, 'submitted_at', sb.submitted_at, 'attempt_no', sb.attempt_no)
                      from submissions sb join assignments a on a.id = sb.assignment_id where sb.id = o.ctx_id) end,
               'completion', case when o.verb = 'completed' then
                   (select jsonb_build_object('rate', ce.rate, 'serial', ce.serial, 'issued_at', ce.issued_at) from certificates ce where ce.enrollment_id = o.ctx_id) end) r
      from xapi_outbox o join trainees t on t.id = o.trainee_id
      order by o.created_at desc limit greatest(1, least(coalesce(p_limit, 300), 2000))) q), '[]'::jsonb));
end $$;
revoke execute on function admin_xapi_outbox(int) from public, anon;
grant execute on function admin_xapi_outbox(int) to authenticated;
