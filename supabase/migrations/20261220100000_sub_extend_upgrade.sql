-- =====================================================================
-- الخطوة CY (طلب المالك 20 ديسمبر): الجلسات المضافة وترقية الباقة لأي مسؤول، ووسماهما
--  • subscriptions.extra_sessions: إجمالي الجلسات المجانية المضافة بعد آخر يوم في الباقة حسب جدول القسم.
--    تغييره يحرّك end_date بالفرق فقط (shift_sessions)، ويُسجَّل في sub_extensions. ↔ src/extension_logic.js
--  • admin_change_plan: صار لأي مسؤول (كان للمالك وحده)، ويُبقي الجلسات المضافة على النهاية الجديدة،
--    ويحفظ upgraded_at/prev_plan_id للوسم. تأكيد استلام المبالغ يبقى للمالك ومدير النظام كما هو.
--  • admin_save_subscription: حفظ «تعديل الاشتراك» بلا تاريخ نهاية يعيد حساب النهاية من الباقة،
--    فتُضاف إليها الجلسات المضافة كي لا تضيع.
-- =====================================================================
alter table subscriptions add column if not exists extra_sessions int not null default 0;
alter table subscriptions add column if not exists upgraded_at timestamptz;
alter table subscriptions add column if not exists prev_plan_id uuid references plans(id);
alter table subscriptions drop constraint if exists subscriptions_extra_sessions_check;
alter table subscriptions add constraint subscriptions_extra_sessions_check check (extra_sessions between 0 and 60);

create table if not exists sub_extensions (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references subscriptions(id) on delete cascade,
  trainee_id uuid not null,
  sessions_before int not null,
  sessions_after int not null,
  old_end date,
  new_end date,
  reason text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists sub_extensions_sub on sub_extensions(subscription_id);
alter table sub_extensions enable row level security;
drop policy if exists sub_extensions_admin_read on sub_extensions;
create policy sub_extensions_admin_read on sub_extensions for select to authenticated using (is_admin());
revoke all on sub_extensions from anon;
revoke insert, update, delete, truncate on sub_extensions from authenticated;
grant select on sub_extensions to authenticated;

-- نقل التاريخ k جلسة لقسمه (موجب للأمام، سالب للخلف) ↔ shiftSessions
create or replace function shift_sessions(p_section text, p_end date, p_k int) returns date language plpgsql stable set search_path = public as $$
declare n date := p_end; c int := 0; lim date;
begin
  if p_end is null or coalesce(p_k, 0) = 0 then return p_end; end if;
  if p_k > 0 then
    lim := p_end + 400;
    while c < p_k and n < lim loop n := n + 1; if (session_on(p_section, n)).start_time is not null then c := c + 1; end if; end loop;
    return n;
  end if;
  lim := p_end - 400;
  while n > lim and (session_on(p_section, n)).start_time is null loop n := n - 1; end loop;
  while c < -p_k and n > lim loop
    n := n - 1;
    while n > lim and (session_on(p_section, n)).start_time is null loop n := n - 1; end loop;
    c := c + 1;
  end loop;
  return n;
end $$;
revoke execute on function shift_sessions(text, date, int) from public, anon, authenticated;

-- إضافة جلسات أو إنقاصها (العدد الإجمالي الجديد) ↔ LocalStore.extendSubscription
create or replace function admin_extend_subscription(p_id uuid, p_extra int, p_reason text default '') returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s subscriptions; v_old date; v_new date; v_cur int; v_today date := riyadh_now()::date;
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  if p_extra is null or p_extra < 0 or p_extra > 60 then raise exception 'عدد الجلسات المضافة من 0 إلى 60'; end if;
  select * into s from subscriptions where id = p_id for update;
  if s.id is null or s.status = 'cancelled' then raise exception 'الاشتراك ملغى'; end if;
  if s.start_date is null then raise exception 'تُضاف الجلسات بعد بدء الاشتراك (أول حضور أو تاريخ بداية)'; end if;
  v_cur := coalesce(s.extra_sessions, 0);
  if p_extra = v_cur then raise exception 'لم يتغيّر عدد الجلسات المضافة'; end if;
  v_old := coalesce(s.end_date, sub_end(s.plan_id, s.start_date));
  v_new := shift_sessions(s.section, v_old, p_extra - v_cur);
  if v_new < s.start_date then raise exception 'النهاية الجديدة قبل بداية الاشتراك'; end if;
  update subscriptions set extra_sessions = p_extra, end_date = v_new,
    status = case when v_new < v_today then 'ended' else 'active' end where id = s.id;
  insert into sub_extensions(subscription_id, trainee_id, sessions_before, sessions_after, old_end, new_end, reason)
  values (s.id, s.trainee_id, v_cur, p_extra, v_old, v_new, left(btrim(coalesce(p_reason, '')), 200));
  return jsonb_build_object('ok', true, 'old_end', v_old, 'end_date', v_new, 'extra_sessions', p_extra);
end $$;
revoke execute on function admin_extend_subscription(uuid, int, text) from public, anon;
grant execute on function admin_extend_subscription(uuid, int, text) to authenticated;

-- تغيير الباقة لأي مسؤول، مع إبقاء الجلسات المضافة، وحفظ وسم الترقية
create or replace function admin_change_plan(p_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare o orders; s subscriptions; pl plans; old plans; v_total numeric; v_end date; v_sur numeric; v_reason text := btrim(coalesce(p->>'reason',''));
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  select * into o from orders where id = p_id for update;
  if o.id is null then raise exception 'الطلب غير موجود'; end if;
  if o.kind <> 'plan' or o.subscription_id is null then raise exception 'تغيير الباقة لطلبات الباقات فقط'; end if;
  if o.cancelled_at is not null then raise exception 'الطلب ملغى'; end if;
  if o.approval = 'rejected' then raise exception 'الطلب مرفوض'; end if;
  select * into s from subscriptions where id = o.subscription_id for update;
  if s.id is null or s.status = 'cancelled' then raise exception 'الاشتراك ملغى'; end if;
  select * into pl from plans where id = nullif(p->>'plan_id','')::uuid and active;
  if pl.id is null then raise exception 'اختر الباقة'; end if;
  if pl.mode = 'remote' or pl.status = 'coming_soon' then raise exception 'هذه الباقة غير متاحة بعد'; end if;
  if pl.id = s.plan_id then raise exception 'هذه باقته الحالية'; end if;
  if length(v_reason) < 3 then raise exception 'اكتب سبب تغيير الباقة'; end if;
  if exists (select 1 from subscriptions x where x.id <> s.id and x.trainee_id = s.trainee_id and x.plan_id = pl.id and x.status in ('pending','active')) then raise exception 'للمتدرب اشتراك قائم في هذه الباقة'; end if;
  v_total := round(coalesce(nullif(p->>'total','')::numeric, pl.reg_fee + pl.installments * pl.installment_amount), 2);
  if v_total < 0 then raise exception 'اكتب الإجمالي الجديد'; end if;
  select * into old from plans where id = s.plan_id;
  v_end := case when s.start_date is null then null else shift_sessions(s.section, sub_end(pl.id, s.start_date), coalesce(s.extra_sessions, 0)) end;
  update subscriptions set plan_id = pl.id, subjects = pl.subjects, end_date = v_end, upgraded_at = now(), prev_plan_id = old.id,
    status = case when s.start_date is null then 'pending' when v_end < riyadh_now()::date then 'ended' else 'active' end where id = s.id;
  update orders set title = plan_title(pl), total = v_total, due_now = least(due_now, v_total) where id = p_id;
  v_sur := greatest(0, o.paid_amount - v_total);
  perform order_event(p_id, 'plan_changed', auth.uid()::text, 'من ' || plan_title(old) || ' إلى ' || plan_title(pl) || ' · الإجمالي ' || trim_scale(v_total)::text || ' ريال'
    || case when v_sur > 0 then ' · فائض ' || trim_scale(v_sur)::text || ' ريال' else '' end || ' · ' || left(v_reason, 200));
  return jsonb_build_object('ok', true, 'surplus', v_sur);
end $$;
revoke execute on function admin_change_plan(uuid, jsonb) from public, anon;
grant execute on function admin_change_plan(uuid, jsonb) to authenticated;

-- حفظ «تعديل الاشتراك»: النهاية المحسوبة من الباقة تحمل الجلسات المضافة
alter function admin_save_subscription(jsonb) rename to admin_save_subscription_noextra;
create or replace function admin_save_subscription(p jsonb) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r jsonb; s subscriptions;
begin
  if not is_admin() then raise exception 'غير مصرح'; end if;
  r := admin_save_subscription_noextra(p);
  if nullif(p->>'id','') is not null and nullif(p->>'end_date','') is null then
    select * into s from subscriptions where id = (p->>'id')::uuid;
    if s.id is not null and s.start_date is not null and coalesce(s.extra_sessions, 0) > 0 then
      update subscriptions set end_date = shift_sessions(s.section, s.end_date, s.extra_sessions),
        status = case when s.status = 'cancelled' then 'cancelled' when shift_sessions(s.section, s.end_date, s.extra_sessions) < riyadh_now()::date then 'ended' else 'active' end
      where id = s.id;
    end if;
  end if;
  return r;
end $$;
revoke execute on function admin_save_subscription_noextra(jsonb) from public, anon, authenticated;
revoke execute on function admin_save_subscription(jsonb) from public, anon;
grant execute on function admin_save_subscription(jsonb) to authenticated;

-- سجل الحركات والتحديث الحي للجدول الجديد
do $$
begin
  if to_regprocedure('audit_row()') is not null and not exists (select 1 from pg_trigger where tgname = 'sub_extensions_audit') then
    create trigger sub_extensions_audit after insert or update or delete on sub_extensions for each row execute function audit_row();
  end if;
  if to_regprocedure('sama_internal.signal_data_change()') is not null and not exists (select 1 from pg_trigger where tgname = 'signal_data_change' and tgrelid = 'public.sub_extensions'::regclass) then
    create trigger signal_data_change after insert or update or delete on public.sub_extensions for each row execute function sama_internal.signal_data_change();
  end if;
end $$;
