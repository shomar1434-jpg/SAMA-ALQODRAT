-- الخطوة DQ (طلب المالك 31 ديسمبر 2026): إيقاف الحذف الآلي للمتدربين وإصلاحه
-- 1) مفتاح صريح settings.archive_auto_purge، متوقف حتى يقرر المالك إعادته.
-- 2) من له مبلغ عند المركز (فائض أو مدفوع بعد إلغاء) لا يُحذف آليًا، مثل من عليه متبقٍ.
-- 3) عند الحذف الآلي تُحذف البيانات الشخصية ويبقى السجل المالي في finance_archive بالاسم والمبالغ، بلا هوية ولا جوال.
-- الحذف اليدوي على حاله (قرار المالك 17 نوفمبر).
alter table settings add column if not exists archive_auto_purge boolean not null default false;

create table if not exists finance_archive (
  id uuid primary key default gen_random_uuid(),
  doc text not null check (doc in ('order','invoice','refund')),
  number text not null, order_number text not null, doc_date date not null, customer_name text not null, title text not null,
  total numeric(12,2) not null default 0, paid numeric(12,2) not null default 0, method text not null default '', lines jsonb not null default '[]',
  status text not null default '', ref text not null default '', note text not null default '', archived_at timestamptz not null default now(),
  unique (doc, number)
);
alter table finance_archive enable row level security;
drop policy if exists finance_archive_read on finance_archive;
create policy finance_archive_read on finance_archive for select using (is_full_admin());
revoke all on finance_archive from anon, authenticated;
grant select on finance_archive to authenticated;
-- إلحاقي فقط
create or replace function finance_archive_lock() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'السجل المالي المحفوظ لا يُعدَّل ولا يُحذف'; end $$;
drop trigger if exists finance_archive_lock on finance_archive;
create trigger finance_archive_lock before update or delete on finance_archive for each row execute function finance_archive_lock();

-- ما للمتدرب عند المركز ↔ surplus في serviceState
create or replace function trainee_surplus(p_id uuid) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(order_refundable(o)), 0) from orders o where o.trainee_id = p_id $$;

create or replace function trainee_finance_keep(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_name text := (select full_name from trainees where id = p_id);
begin
  insert into finance_archive(doc, number, order_number, doc_date, customer_name, title, total, paid, status, note)
  select 'order', o.number, o.number, (o.created_at at time zone 'Asia/Riyadh')::date, v_name, o.title, o.total, o.paid_amount,
         case when o.cancelled_at is not null then 'cancelled' when o.approval = 'rejected' then 'rejected' else o.payment end, o.discount_note
    from orders o where o.trainee_id = p_id on conflict (doc, number) do nothing;
  insert into finance_archive(doc, number, order_number, doc_date, customer_name, title, total, paid, method, lines, status, ref, note)
  select i.doc_type, i.number, i.order_number, i.issue_date, i.customer_name, i.service, i.total, i.paid, i.method, i.lines, i.status, coalesce(nullif(i.ref_invoice, ''), i.transfer_ref), coalesce(nullif(i.void_reason, ''), i.reason)
    from invoices i where i.trainee_id = p_id on conflict (doc, number) do nothing;
end $$;

create or replace function admin_archived_trainees() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_days int := (select archive_retention_days from settings where id = 1);
begin
  if not is_full_admin() then raise exception 'للمالك ومدير النظام فقط'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'full_name', t.full_name, 'national_id', t.national_id, 'phone', t.phone, 'is_test', t.is_test,
            'state', s.state, 'completed_on', s.completed_on, 'remaining', s.remaining, 'surplus', trainee_surplus(t.id), 'purge_on', case when s.state = 'completed' then s.completed_on + v_days end) order by s.completed_on nulls last, t.full_name)
    from trainees t cross join lateral trainee_service_state(t.id) s where s.state in ('completed', 'withdrawn')), '[]');
end $$;

create or replace function purge_archived_trainees() returns int
language plpgsql volatile security definer set search_path = public as $$
declare v_days int; v_on boolean; r record; n int := 0;
begin
  select archive_retention_days, archive_auto_purge into v_days, v_on from settings where id = 1;
  if v_on is not true then return 0; end if;
  for r in select t.id from trainees t cross join lateral trainee_service_state(t.id) s
           where s.state = 'completed' and s.completed_on + v_days <= riyadh_now()::date and s.remaining = 0 and trainee_surplus(t.id) = 0 loop
    perform trainee_finance_keep(r.id);
    perform trainee_purge(r.id, 'auto', 'انقضت مدة الحفظ بعد انتهاء الخدمة'); n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function finance_archive_lock(), trainee_surplus(uuid), trainee_finance_keep(uuid), purge_archived_trainees() from public, anon, authenticated;
revoke execute on function admin_archived_trainees() from public, anon;
grant execute on function admin_archived_trainees() to authenticated;
