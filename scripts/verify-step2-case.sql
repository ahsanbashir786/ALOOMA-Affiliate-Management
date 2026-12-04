-- Step 2 final case, read only: a creator with a sample of Product A, NO sample record of Product B at any date (any status),
-- who posted a video tagged with Product B. Searches every product; first in 6 Nov - 3 Dec 2026, then over all dates.
-- On the server, inside /opt/affiliate-hq:
--   docker compose exec -T db psql -U affiliate affiliate < scripts/verify-step2-case.sql
-- Product A's sample uses the portal's rule (a real shipment, not rejected, expired or cancelled); it belongs to the product of the SKU sent.

\set ON_ERROR_STOP on
\pset footer off
\pset null '-'
begin read only;

\echo
\echo '=== Matches posted in 6 Nov - 3 Dec 2026 (then all dates below)'
with req as (
  -- every sample request, any status, with the product of its SKU
  select r.creator, coalesce(pk_.product_key, pr.product_key, 'unmapped') as pk,
    (r.order_id is not null and r.order_id !~ '^0*$' and coalesce(upper(r.status), '') !~ '(REJECT|EXPIRE)'
      and (coalesce(upper(r.status), '') !~ 'CANCEL' or upper(r.status) like '%UNFULFILL%') and coalesce(upper(o.status), '') <> 'CANCELLED') as shipped,
    ((coalesce(o.delivered_at, case when o.status in ('DELIVERED', 'COMPLETED') then o.updated_at end, o.paid_at, o.created_at, r.first_seen_at)) at time zone 'Asia/Kuala_Lumpur')::date as day
  from tt_sample_requests r left join tt_orders o on o.order_id = r.order_id left join tt_skus k on k.sku_id = r.sku_id
  left join product_map pk_ on pk_.product_id = k.product_id left join product_map pr on pr.product_id = r.product_id
  where r.creator is not null
),
vid as (
  select v.creator, v.video_id, (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date as posted, pm.product_key as pk_b
  from tt_videos v cross join lateral jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p
  join product_map pm on pm.product_id = p->>'id'
  where v.creator is not null and v.posted_at is not null and pm.product_key not in ('excluded', 'unmapped')
  group by 1, 2, 3, 4
),
m as (
  select vid.creator, a.pk as product_a, string_agg(distinct a.day::text, ', ') as a_sample_dates, vid.pk_b as product_b, vid.video_id, vid.posted
  from vid join req a on a.creator = vid.creator and a.shipped and a.pk not in ('excluded', 'unmapped') and a.pk <> vid.pk_b
  where not exists (select 1 from req b where b.creator = vid.creator and b.pk = vid.pk_b)
  group by vid.creator, a.pk, vid.pk_b, vid.video_id, vid.posted
)
select creator, product_a, a_sample_dates, product_b, video_id, posted,
  (select count(distinct x.order_id) from tt_affiliate_order_lines x join product_map pm on pm.product_id = x.product_id and pm.product_key = m.product_b
    where x.content_id = m.video_id and not coalesce(x.fully_return, false)
      and (x.created_at at time zone 'Asia/Kuala_Lumpur')::date between '2026-11-06' and '2026-12-03') as b_orders_in_dates
from m where posted between '2026-11-06' and '2026-12-03' order by creator, posted limit 5;

\echo
\echo '=== Matches over all dates (newest videos first)'
with req as (
  select r.creator, coalesce(pk_.product_key, pr.product_key, 'unmapped') as pk,
    (r.order_id is not null and r.order_id !~ '^0*$' and coalesce(upper(r.status), '') !~ '(REJECT|EXPIRE)'
      and (coalesce(upper(r.status), '') !~ 'CANCEL' or upper(r.status) like '%UNFULFILL%') and coalesce(upper(o.status), '') <> 'CANCELLED') as shipped,
    ((coalesce(o.delivered_at, case when o.status in ('DELIVERED', 'COMPLETED') then o.updated_at end, o.paid_at, o.created_at, r.first_seen_at)) at time zone 'Asia/Kuala_Lumpur')::date as day
  from tt_sample_requests r left join tt_orders o on o.order_id = r.order_id left join tt_skus k on k.sku_id = r.sku_id
  left join product_map pk_ on pk_.product_id = k.product_id left join product_map pr on pr.product_id = r.product_id
  where r.creator is not null
),
vid as (
  select v.creator, v.video_id, (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date as posted, pm.product_key as pk_b
  from tt_videos v cross join lateral jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p
  join product_map pm on pm.product_id = p->>'id'
  where v.creator is not null and v.posted_at is not null and pm.product_key not in ('excluded', 'unmapped')
  group by 1, 2, 3, 4
)
select vid.creator, a.pk as product_a, string_agg(distinct a.day::text, ', ') as a_sample_dates, vid.pk_b as product_b, vid.video_id, vid.posted
from vid join req a on a.creator = vid.creator and a.shipped and a.pk not in ('excluded', 'unmapped') and a.pk <> vid.pk_b
where not exists (select 1 from req b where b.creator = vid.creator and b.pk = vid.pk_b)
group by vid.creator, a.pk, vid.pk_b, vid.video_id, vid.posted order by vid.posted desc, vid.creator limit 5;

rollback;
