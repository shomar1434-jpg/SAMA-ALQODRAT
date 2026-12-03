-- الخطوة CI (طلب المالك 3 ديسمبر): «بث تجريبي» — محاضرة إضافية لا يدخلها ولا يُشعَر بها ولا يراها إلا الحسابات التجريبية (trainees.is_test)،
-- لتجربة القاعة دون أن يصل شيء لمتدرب حقيقي. يُضبط عند الإنشاء أو التعديل قبل بدء البث ↔ src/live_logic.js (lectureTrainees) وsrc/studio_logic.js (lecturesForTrainees)
alter table lectures add column if not exists test_only boolean not null default false;

create or replace function live_trainee(p_id uuid) returns trainees language sql stable security definer set search_path = public as $$
  select t.* from lectures l join trainees t on t.phone = my_phone()
   where l.id = p_id and l.status <> 'cancelled' and my_phone() is not null and (not l.test_only or t.is_test) and (
     (l.cohort_id is not null and exists (select 1 from enrollments e where e.cohort_id = l.cohort_id and e.trainee_id = t.id and e.status <> 'ملغى'))
     or (l.subject is not null and exists (select 1 from subscriptions s where s.trainee_id = t.id and s.status in ('pending','active') and s.section = l.section and l.subject = any(s.subjects))))
   order by t.created_at limit 1 $$;
create or replace function lecture_trainee_ids(p_id uuid) returns setof uuid language sql stable security definer set search_path = public as $$
  select distinct t.id from lectures l join trainees t on (
       (l.cohort_id is not null and exists (select 1 from enrollments e where e.cohort_id = l.cohort_id and e.trainee_id = t.id and e.status <> 'ملغى'))
    or (l.subject is not null and exists (select 1 from subscriptions s where s.trainee_id = t.id and s.status in ('pending','active') and s.section = l.section and l.subject = any(s.subjects))))
  where l.id = p_id and (not l.test_only or t.is_test) $$;

-- الحفظ: الأصل كما هو، ثم «بث تجريبي» قبل بدء البث فقط
alter function teacher_save_lecture(jsonb) rename to teacher_save_lecture_base;
revoke execute on function teacher_save_lecture_base(jsonb) from public, anon, authenticated;
create or replace function teacher_save_lecture(p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r jsonb; me teachers := me_teacher();
begin
  if me.id is null then raise exception 'غير مصرح'; end if;
  r := teacher_save_lecture_base(p);
  if p ? 'test_only' then
    update lectures set test_only = coalesce((p->>'test_only')::boolean, false)
     where id = (r->>'id')::uuid and teacher_id = me.id and live_started_at is null;
  end if;
  return r;
end $$;
revoke execute on function teacher_save_lecture(jsonb) from public, anon;
grant execute on function teacher_save_lecture(jsonb) to authenticated;

-- بيانات البوابة: محاضرة «بث تجريبي» لا تظهر لمتدرب حقيقي (ولا إشارتها الخضراء)
create or replace function portal_data(p_role text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare base jsonb := portal_data_live(p_role); me teachers; v_test boolean;
begin
  if base is null then return base; end if;
  if p_role = 'student' and jsonb_typeof(base->'lectures') = 'array' then
    v_test := exists (select 1 from trainees t where t.phone = my_phone() and t.is_test);
    if not v_test then
      return base || jsonb_build_object('lectures', coalesce((select jsonb_agg(x) from jsonb_array_elements(base->'lectures') x
        where not exists (select 1 from lectures l where l.id::text = x->>'id' and l.test_only)), '[]'));
    end if;
    return base;
  end if;
  if p_role <> 'teacher' then return base; end if;
  me := me_teacher();
  return base || jsonb_build_object('lecture_parts', coalesce((select jsonb_agg(jsonb_build_object('lecture_id', p.lecture_id, 'idx', p.idx, 'path', p.path, 'seconds', p.seconds) order by p.lecture_id, p.idx)
    from lecture_parts p join lectures l on l.id = p.lecture_id where l.teacher_id = me.id), '[]'));
end $$;
revoke execute on function portal_data(text) from public, anon;
grant execute on function portal_data(text) to authenticated;
revoke execute on function live_trainee(uuid), lecture_trainee_ids(uuid) from public, anon, authenticated;
