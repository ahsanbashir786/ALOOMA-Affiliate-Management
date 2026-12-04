-- Step 1 check on real data, from the raw TikTok tables. Read only (the whole run is one read-only transaction).
-- On the server, inside /opt/affiliate-hq:
--   docker compose exec -T db psql -U affiliate affiliate -v from=2026-11-06 -v to=2026-12-03 -v pk1=quilt -v pk2=bs_nwp_set < scripts/verify-step1.sql
-- Use the same dates as on the Products screen. The period before is the same number of days just before `from`.
-- Definition (the portal's): order lines of the product (product mapping), not fully returned, no successful cancellation,
-- Malaysia day, sales = unit price x quantity, orders = distinct order numbers.

\set ON_ERROR_STOP on
\pset footer off
\pset null '-'
begin read only;

\echo
\echo '=== 1. TOTALS (compare with the Sales and Orders boxes on each product, and with the Products list row)'
with ks(pk) as (values (:'pk1'), (:'pk2')),
l as (
  select pm.product_key as pk, a.order_id, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay, (a.created_at at time zone 'Asia/Kuala_Lumpur')::date as d
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id join ks on ks.pk = pm.product_key
  where a.creator is not null and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
),
w as (select :'from'::date as f, :'to'::date as t)
select ks.pk as product, 'selected' as period, w.f || ' to ' || w.t as dates,
  round(coalesce(sum(l.pay) filter (where l.d between w.f and w.t), 0)::numeric, 2) as sales, count(distinct l.order_id) filter (where l.d between w.f and w.t) as orders
from ks cross join w left join l on l.pk = ks.pk group by ks.pk, w.f, w.t
union all
select ks.pk, 'before', (w.f - (w.t - w.f + 1)) || ' to ' || (w.f - 1),
  round(coalesce(sum(l.pay) filter (where l.d between w.f - (w.t - w.f + 1) and w.f - 1), 0)::numeric, 2), count(distinct l.order_id) filter (where l.d between w.f - (w.t - w.f + 1) and w.f - 1)
from ks cross join w left join l on l.pk = ks.pk group by ks.pk, w.f, w.t
order by 1, 2 desc;

\echo
\echo '=== 2. CASE A: the best-selling creator of each product (compare their row on the product screen)'
with ks(pk) as (values (:'pk1'), (:'pk2')),
l as (
  select pm.product_key as pk, a.creator, a.order_id, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id join ks on ks.pk = pm.product_key
  where a.creator is not null and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
    and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
)
select distinct on (pk) pk as product, creator, orders, sales from (
  select pk, creator, count(distinct order_id) as orders, round(sum(pay)::numeric, 2) as sales from l group by pk, creator
) z order by pk, sales desc, creator;

\echo
\echo '    ...and that creator''s videos for the product (video ID, posted day, orders, sales); an unlisted video has no posted day'
with ks(pk) as (values (:'pk1'), (:'pk2')),
l as (
  select pm.product_key as pk, a.creator, a.order_id, a.content_id, a.content_type, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id join ks on ks.pk = pm.product_key
  where a.creator is not null and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
    and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
),
top as (select distinct on (pk) pk, creator from (select pk, creator, sum(pay) as s from l group by pk, creator) z order by pk, s desc, creator)
select l.pk as product, l.creator, coalesce(l.content_id, '(none)') as video_id, l.content_type as type,
  (select to_char((v.posted_at at time zone 'Asia/Kuala_Lumpur')::date, 'YYYY-MM-DD') from tt_videos v where v.video_id = l.content_id) as posted,
  count(distinct l.order_id) as orders, round(sum(l.pay)::numeric, 2) as sales
from l join top on top.pk = l.pk and top.creator = l.creator
group by l.pk, l.creator, l.content_id, l.content_type order by l.pk, orders desc limit 12;

\echo
\echo '=== 3. CASE B: creators who posted a video tagged with the product in the dates and have 0 orders of it (first 3 per product)'
with ks(pk) as (values (:'pk1'), (:'pk2')),
tag as (
  select ks.pk, v.creator, v.video_id from tt_videos v cross join ks
  where v.creator is not null and (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
    and exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p join product_map pm on pm.product_id = p->>'id' and pm.product_key = ks.pk)
),
sold as (
  select pm.product_key as pk, a.creator, count(distinct a.order_id) as n
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id join ks on ks.pk = pm.product_key
  where a.creator is not null and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
    and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date group by 1, 2
),
c as (
  select t.pk, t.creator, count(distinct t.video_id) as tagged_videos_in_dates, coalesce(s.n, 0) as orders_in_dates, min(t.video_id) as example_video,
    row_number() over (partition by t.pk order by count(distinct t.video_id) desc, t.creator) as rn
  from tag t left join sold s on s.pk = t.pk and s.creator = t.creator group by t.pk, t.creator, s.n having coalesce(s.n, 0) = 0
)
select pk as product, creator, tagged_videos_in_dates, orders_in_dates, example_video from c where rn <= 3 order by pk, rn;

\echo
\echo '    ...and how many videos tagged with each product were posted in the dates (compare with the Videos Posted box)'
with ks(pk) as (values (:'pk1'), (:'pk2'))
select ks.pk as product, count(distinct v.video_id) as videos_posted_in_dates
from ks left join product_map pm on pm.product_key = ks.pk
left join lateral (select v.video_id from tt_videos v
  where v.creator is not null and (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
    and exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p where p->>'id' = pm.product_id)) v on true
group by ks.pk order by 1;

\echo
\echo '=== 4. CASE C: creators who got a sample of ANOTHER product in the dates and none of this one (first 3 per product).'
\echo '    On the product screen their Samples box must show 0 (or they must not be listed at all).'
with ks(pk) as (values (:'pk1'), (:'pk2')),
s as (
  select r.creator, coalesce(pk_.product_key, pr.product_key, 'unmapped') as pk,
    ((coalesce(o.delivered_at, case when o.status in ('DELIVERED', 'COMPLETED') then o.updated_at end, o.paid_at, o.created_at, r.first_seen_at)) at time zone 'Asia/Kuala_Lumpur')::date as day
  from tt_sample_requests r
  left join tt_orders o on o.order_id = r.order_id
  left join tt_skus k on k.sku_id = r.sku_id
  left join product_map pk_ on pk_.product_id = k.product_id
  left join product_map pr on pr.product_id = r.product_id
  where r.creator is not null and r.order_id is not null and r.order_id !~ '^0*$'
    and coalesce(upper(r.status), '') !~ '(REJECT|EXPIRE)' and (coalesce(upper(r.status), '') !~ 'CANCEL' or upper(r.status) like '%UNFULFILL%')
    and coalesce(upper(o.status), '') <> 'CANCELLED'
),
c as (
  select ks.pk, s.creator, string_agg(distinct s.pk, ', ') as sample_was_for, count(*) as samples_of_other,
    row_number() over (partition by ks.pk order by s.creator) as rn
  from ks join s on s.pk <> ks.pk and s.day between :'from'::date and :'to'::date
  where not exists (select 1 from s s2 where s2.creator = s.creator and s2.pk = ks.pk and s2.day between :'from'::date and :'to'::date)
  group by ks.pk, s.creator
)
select pk as product, creator, sample_was_for, samples_of_other, 0 as samples_of_this_product from c where rn <= 3 order by pk, rn;

\echo
\echo '    ...and each product''s total samples given in the dates (compare with the Samples Given box)'
with ks(pk) as (values (:'pk1'), (:'pk2')),
s as (
  select r.creator, coalesce(pk_.product_key, pr.product_key, 'unmapped') as pk,
    ((coalesce(o.delivered_at, case when o.status in ('DELIVERED', 'COMPLETED') then o.updated_at end, o.paid_at, o.created_at, r.first_seen_at)) at time zone 'Asia/Kuala_Lumpur')::date as day
  from tt_sample_requests r
  left join tt_orders o on o.order_id = r.order_id
  left join tt_skus k on k.sku_id = r.sku_id
  left join product_map pk_ on pk_.product_id = k.product_id
  left join product_map pr on pr.product_id = r.product_id
  where r.creator is not null and r.order_id is not null and r.order_id !~ '^0*$'
    and coalesce(upper(r.status), '') !~ '(REJECT|EXPIRE)' and (coalesce(upper(r.status), '') !~ 'CANCEL' or upper(r.status) like '%UNFULFILL%')
    and coalesce(upper(o.status), '') <> 'CANCELLED'
)
select ks.pk as product, count(s.creator) filter (where s.day between :'from'::date and :'to'::date) as samples_given_in_dates
from ks left join s on s.pk = ks.pk group by ks.pk order by 1;

\echo
\echo '=== 5. OLDER VIDEOS: posted before the dates but sold in them (must show on the product screen as "Older Video", and NOT in Videos Posted)'
with ks(pk) as (values (:'pk1'), (:'pk2')),
l as (
  select pm.product_key as pk, a.creator, a.order_id, a.content_id, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id join ks on ks.pk = pm.product_key
  where a.creator is not null and a.content_id is not null and upper(coalesce(a.content_type, '')) like '%VIDEO%' and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
    and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
),
o as (
  select l.pk, l.creator, l.content_id, to_char((v.posted_at at time zone 'Asia/Kuala_Lumpur')::date, 'YYYY-MM-DD') as posted,
    count(distinct l.order_id) as orders, round(sum(l.pay)::numeric, 2) as sales, row_number() over (partition by l.pk order by count(distinct l.order_id) desc, l.content_id) as rn
  from l join tt_videos v on v.video_id = l.content_id
  where (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date < :'from'::date group by l.pk, l.creator, l.content_id, v.posted_at
)
select pk as product, creator, content_id as video_id, posted, orders, sales,
  (select count(*) from o o2 where o2.pk = o.pk) as older_videos_that_sold_in_total from o where rn <= 3 order by pk, rn;

rollback;
