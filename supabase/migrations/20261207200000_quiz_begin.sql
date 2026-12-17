-- الخطوة CS (حادثة 7 ديسمبر): بدء الاختبار دون إعادة تحميل البوابة كاملة.
-- كان المتدرب بعد «ابدأ» يطلب portal_data كاملة (البنوك والمحاضرات والإحصاءات…) ليصله سؤاله؛ وحين يبدأ الفصل معًا
-- تتزاحم هذه الطلبات الثقيلة في الدقيقة نفسها. student_quiz_begin تبدأ الاختبار (student_start_quiz كما هي)
-- وتعيد في الرد نفسه أسئلة الواجب بلا الإجابة الصحيحة ولا التفسير، وتسليم المتدرب (المسودة) — وهو ما تعرضه
-- portal_data بعد البدء تمامًا (portal_data_timed: الأسئلة تظهر لمن له تسليم في الواجب).
create or replace function student_quiz_begin(p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r jsonb := student_start_quiz(p);
  v_tr uuid := (p->>'trainee_id')::uuid; a assignments := quiz_access(v_tr, (p->>'assignment_id')::uuid); s submissions;
begin
  select * into s from submissions where assignment_id = a.id and trainee_id = v_tr;
  if s.id is null or s.status <> 'draft' then return r; end if;   -- مسلَّم أو منتهٍ: تعيد الواجهة تحميل البوابة كالمعتاد
  return r || jsonb_build_object(
    'quiz', coalesce((select jsonb_agg(q - 'correct' - 'explanation') from jsonb_array_elements(a.quiz) q), '[]'),
    'submission', (select jsonb_object_agg(e.key, e.value) from jsonb_each(to_jsonb(s)) e
                    where e.key in ('id','assignment_id','trainee_id','status','answer','answers','started_at','deadline','attempt_no','best_score','late')));
end $$;
revoke execute on function student_quiz_begin(jsonb) from public, anon;
grant execute on function student_quiz_begin(jsonb) to authenticated;
