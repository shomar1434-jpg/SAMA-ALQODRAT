-- الخطوة CW: الطبقة الثانية لمساعد سما (المحتوى المنشور فقط، الحدود اليومية، الإخفاء، الحراسة)
\set ON_ERROR_STOP on
do $$
declare r jsonb; v_staff uuid := gen_random_uuid(); v_full uuid := gen_random_uuid(); dev text := 'dev_aaaaaaaaaaaaaaaaaaaa'; n int; v_log uuid; e boolean;
begin
  assert as_ai_norm('الباقةُ الذهبيّة؟ أسعار') = 'الباقه الذهبيه اسعار', 'تطبيع عربي: ' || as_ai_norm('الباقةُ الذهبيّة؟ أسعار');
  assert as_ai_mask('رقمي 0551234567 وبريدي a@b.co') = 'رقمي ••• وبريدي •••', 'إخفاء الأرقام والبريد';

  r := assistant_ai_begin('كم سعر الباقة الذهبية؟', dev, '1.2.3.4');
  assert r->>'ok' = 'false' and r->>'reason' = 'disabled', 'معطّل افتراضيًا';
  update settings set assistant_ai_enabled = true, assistant_ai_per_device = 2, assistant_ai_per_ip = 2 where id = 1;
  r := assistant_ai_begin('x', dev, '1.2.3.4');
  assert r->>'reason' = 'invalid', 'سؤال قصير جدًا مرفوض';
  r := assistant_ai_begin('كم سعر الباقة الذهبية؟', 'short', '1.2.3.4');
  assert r->>'reason' = 'invalid', 'رمز الجهاز إلزامي';

  insert into assistant_responses(id, title, category, keywords, answer) values ('t-gold', 'الباقة الذهبية', 'الباقات', '{الذهبيه}', 'تفاصيل الباقة الذهبية من المركز')
    on conflict (id) do nothing;
  r := assistant_ai_begin('أبي أعرف عن الباقة الذهبية لو سمحت 0559998877', dev, '1.2.3.4');
  assert r->>'ok' = 'true' and jsonb_array_length(r->'sources') >= 1, 'يعيد مقاطع: ' || r::text;
  assert exists (select 1 from jsonb_array_elements(r->'sources') x where x->>'ref' = 't-gold'), 'رد المكتبة من المصادر';
  assert not exists (select 1 from jsonb_array_elements(r->'sources') x where x->>'kind' not in ('response','program','plan','policy')), 'مصادر منشورة فقط';
  v_log := (r->>'log_id')::uuid;
  assert (select question from assistant_ai_log where id = v_log) !~ '[0-9]{5}', 'السؤال محفوظ مقنّعًا';
  assert (select device_hash from assistant_ai_log where id = v_log) <> dev, 'الجهاز مجزّأ';

  perform assistant_ai_finish(v_log, '{"answered":false,"redirect":true,"mood":"confused","product_kind":"plan","product_ref":"not-a-uuid"}');
  assert (select redirect and not answered and product_ref is null from assistant_ai_log where id = v_log), 'الإنهاء يحفظ القرار ويرفض معرّفًا غير صالح';
  perform assistant_ai_finish(v_log, '{"answered":true}');
  assert (select not answered from assistant_ai_log where id = v_log), 'لا يُعاد الإنهاء';

  r := assistant_ai_begin('سؤال ثانٍ عن البرامج التدريبية', dev, '9.9.9.9');
  assert r->>'ok' = 'true', 'السؤال الثاني مسموح';
  r := assistant_ai_begin('سؤال ثالث عن البرامج التدريبية', dev, '9.9.9.9');
  assert r->>'reason' = 'limit', 'حد الجهاز اليومي';
  r := assistant_ai_begin('سؤال من جهاز آخر', 'dev_bbbbbbbbbbbbbbbbbbbb', '9.9.9.9');
  assert r->>'ok' = 'true', 'جهاز آخر';
  r := assistant_ai_begin('سؤال من جهاز ثالث', 'dev_cccccccccccccccccccc', '9.9.9.9');
  assert r->>'reason' = 'limit', 'حد الشبكة اليومي';

  -- الحراسة
  perform set_config('app.uid', '', true);
  e := false; begin perform admin_assistant_ai_data(); exception when others then e := true; end; assert e, 'الزائر لا يرى السجل';
  insert into auth.users(id, email) values (v_staff, 'ai-staff@test'), (v_full, 'ai-full@test');
  insert into admins(user_id, role, name) values (v_staff, 'staff', 'عادي'), (v_full, 'full', 'كامل');
  perform set_config('app.uid', v_staff::text, true);
  r := admin_assistant_ai_data();
  assert jsonb_array_length(r->'rows') >= 1 and (r->'settings'->>'assistant_ai_enabled')::boolean, 'المسؤول يرى الأسئلة بلا رد';
  perform admin_assistant_ai_review(v_log);
  assert (select reviewed_at is not null from assistant_ai_log where id = v_log), 'تعليم المراجعة';
  e := false; begin perform admin_assistant_ai_settings('{"assistant_ai_enabled":false,"assistant_ai_per_device":5,"assistant_ai_per_ip":50,"assistant_ai_daily_cap":100}'); exception when others then e := true; end; assert e, 'العادي لا يغيّر الإعدادات';
  perform set_config('app.uid', v_full::text, true);
  r := admin_assistant_ai_settings('{"assistant_ai_enabled":false,"assistant_ai_per_device":5,"assistant_ai_per_ip":50,"assistant_ai_daily_cap":100}');
  assert r->>'assistant_ai_per_device' = '5' and not (r->>'assistant_ai_enabled')::boolean, 'مدير النظام يضبط الإعدادات';
  e := false; begin perform admin_assistant_ai_settings('{"assistant_ai_per_device":0,"assistant_ai_per_ip":50,"assistant_ai_daily_cap":100}'); exception when others then e := true; end; assert e, 'حدود الإعدادات';
  perform set_config('app.uid', '', true);
  assert (assistant_ai_status()->>'enabled')::boolean = false, 'الحالة العامة';
  assert not has_function_privilege('anon', 'assistant_ai_begin(text,text,text)', 'execute'), 'begin ليست للزائر';
  assert not has_function_privilege('authenticated', 'assistant_ai_begin(text,text,text)', 'execute'), 'begin ليست للجلسات';
  assert not has_function_privilege('anon', 'assistant_ai_sources(text,integer)', 'execute'), 'sources داخلية';
  assert has_function_privilege('anon', 'assistant_ai_status()', 'execute'), 'الحالة للجميع';
  delete from assistant_responses where id = 't-gold';
end $$;
\echo 'PASS assistant ai'
