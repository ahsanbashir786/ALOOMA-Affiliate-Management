-- Step 3 check on real data: the product Opportunities, written out from the raw TikTok tables. Read only (one read-only transaction, rolled back).
-- On the server, inside /opt/affiliate-hq (use the same product and dates as on the product screen):
--   docker compose exec -T db psql -U affiliate affiliate -v from=2026-11-06 -v to=2026-12-03 -v pk=bs_nwp_set < scripts/verify-step3.sql
-- Rules (the portal's): only this product's own order lines (not fully returned, no successful cancellation, Malaysia day), its own tagged videos.
--   Fresh video: a video posted before the dates brought 2+ orders in them; the creator posted no new video for the product in the dates.
--   Reconnect:   sold the product in the equal period just before; 0 orders of it in the dates.
--   Review:      tagged with the product, posted in the dates but at least 7 days before the last day, 0 orders in the dates.

\set ON_ERROR_STOP on
\pset footer off
\pset null '-'
begin read only;


\echo
\echo '=== 1. ASK FOR A FRESH VIDEO (best older video per creator, most orders first; compare the first card)'
with l as (
  select a.creator, a.order_id, a.content_id, a.content_type, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay, (a.created_at at time zone 'Asia/Kuala_Lumpur')::date as d
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = :'pk'
  where a.creator is not null and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
),
v as (
  select v.video_id, v.creator, (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date as posted,
    exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p join product_map pm on pm.product_id = p->>'id' and pm.product_key = :'pk') as tagged
  from tt_videos v where v.creator is not null and v.posted_at is not null
),
newp as (
  select creator from v where tagged and posted between :'from'::date and :'to'::date
  union select l.creator from l join v on v.video_id = l.content_id where l.d between :'from'::date and :'to'::date and v.posted between :'from'::date and :'to'::date
),
o as (
  select l.creator, l.content_id as video_id, v.posted, count(distinct l.order_id) as orders, round(sum(l.pay)::numeric, 2) as sales
  from l join v on v.video_id = l.content_id
  where upper(coalesce(l.content_type, '')) like '%VIDEO%' and l.d between :'from'::date and :'to'::date and v.posted < :'from'::date
    and l.creator not in (select creator from newp)
  group by 1, 2, 3
),
b as (select distinct on (creator) * from o order by creator, orders desc, sales desc)
select creator, video_id, posted, orders as orders_in_dates, sales as sales_in_dates from b where orders >= 2 order by orders desc, sales desc, creator limit 5;

\echo
\echo '=== 2. RECONNECT WITH A PAST SELLER (biggest sales in the period before first; compare the second card)'
with l as (
  select a.creator, a.order_id, a.content_id, a.content_type, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay, (a.created_at at time zone 'Asia/Kuala_Lumpur')::date as d
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = :'pk'
  where a.creator is not null and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
),
v as (
  select v.video_id, v.creator, (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date as posted,
    exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p join product_map pm on pm.product_id = p->>'id' and pm.product_key = :'pk') as tagged
  from tt_videos v where v.creator is not null and v.posted_at is not null
)
select creator, count(distinct order_id) as orders_before, round(sum(pay)::numeric, 2) as sales_before, max(d) as last_sale, 0 as orders_now
from l where d between :'from'::date - (:'to'::date - :'from'::date + 1) and :'from'::date - 1
  and creator not in (select creator from l where d between :'from'::date and :'to'::date)
group by creator order by sales_before desc, orders_before desc, creator limit 5;

\echo
\echo '=== 3. REVIEW A VIDEO WITH ZERO ORDERS (longest live first; compare the third card)'
with l as (
  select a.creator, a.order_id, a.content_id, a.content_type, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay, (a.created_at at time zone 'Asia/Kuala_Lumpur')::date as d
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = :'pk'
  where a.creator is not null and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
),
v as (
  select v.video_id, v.creator, (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date as posted,
    exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p join product_map pm on pm.product_id = p->>'id' and pm.product_key = :'pk') as tagged
  from tt_videos v where v.creator is not null and v.posted_at is not null
)
select v.creator, v.video_id, v.posted, :'to'::date - v.posted as days_live, 0 as orders_in_dates
from v where v.tagged and v.posted between :'from'::date and :'to'::date - 7
  and not exists (select 1 from l where l.content_id = v.video_id and l.d between :'from'::date and :'to'::date)
order by days_live desc, v.creator, v.video_id limit 5;

\echo
\echo '=== 4. COUNTS (compare the number on each card)'
with l as (
  select a.creator, a.order_id, a.content_id, a.content_type, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay, (a.created_at at time zone 'Asia/Kuala_Lumpur')::date as d
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = :'pk'
  where a.creator is not null and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
),
v as (
  select v.video_id, v.creator, (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date as posted,
    exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p join product_map pm on pm.product_id = p->>'id' and pm.product_key = :'pk') as tagged
  from tt_videos v where v.creator is not null and v.posted_at is not null
),
newp as (
  select creator from v where tagged and posted between :'from'::date and :'to'::date
  union select l.creator from l join v on v.video_id = l.content_id where l.d between :'from'::date and :'to'::date and v.posted between :'from'::date and :'to'::date
),
o as (
  select l.creator, l.content_id, count(distinct l.order_id) as orders
  from l join v on v.video_id = l.content_id
  where upper(coalesce(l.content_type, '')) like '%VIDEO%' and l.d between :'from'::date and :'to'::date and v.posted < :'from'::date
    and l.creator not in (select creator from newp) group by 1, 2
)
select
  (select count(*) from (select creator from o group by creator having max(orders) >= 2) x) as fresh_video,
  (select count(distinct creator) from l where d between :'from'::date - (:'to'::date - :'from'::date + 1) and :'from'::date - 1
     and creator not in (select creator from l where d between :'from'::date and :'to'::date)) as reconnect,
  (select count(*) from v where tagged and posted between :'from'::date and :'to'::date - 7
     and not exists (select 1 from l where l.content_id = v.video_id and l.d between :'from'::date and :'to'::date)) as review,
  (select count(*) from v where tagged and posted > :'to'::date - 7 and posted <= :'to'::date
     and not exists (select 1 from l where l.content_id = v.video_id and l.d between :'from'::date and :'to'::date)) as review_too_new;

rollback;
