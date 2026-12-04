-- Step 2 check on real data, from the raw TikTok tables. Read only (one read-only transaction, rolled back).
-- On the server, inside /opt/affiliate-hq:
--   docker compose exec -T db psql -U affiliate affiliate -v from=2026-11-06 -v to=2026-12-03 -v pk=quilt < scripts/verify-step2.sql
-- Same definitions as the portal: order lines of the product (product mapping), not fully returned, no successful cancellation,
-- Malaysia day, sales = price x quantity; a sample belongs to the product of the SKU that was sent.

\set ON_ERROR_STOP on
\pset footer off
\pset null '-'
begin read only;

\echo
\echo '=== A. TRACE: the best-selling creator of the product in the dates (compare Products, Creators and Content)'
with l as (
  select a.creator, a.order_id, a.content_id, a.content_type, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = :'pk'
  where a.creator is not null and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
    and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
),
top as (select creator from l group by creator order by sum(pay) desc, creator limit 1)
select l.creator, count(distinct l.order_id) as orders, round(sum(l.pay)::numeric, 2) as sales,
  (select count(distinct v.video_id) from tt_videos v
    where v.creator = l.creator and (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
      and exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p join product_map pm on pm.product_id = p->>'id' and pm.product_key = :'pk')) as videos_posted_in_dates
from l join top on top.creator = l.creator group by l.creator;

\echo '    ...their videos and LIVE for the product in the dates (video ID, type, posted day, orders, sales); older = posted before the dates'
with l as (
  select a.creator, a.order_id, a.content_id, a.content_type, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = :'pk'
  where a.creator is not null and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
    and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
),
top as (select creator from l group by creator order by sum(pay) desc, creator limit 1)
select coalesce(l.content_id, '(no video or LIVE)') as video_id, l.content_type as type,
  (select to_char((v.posted_at at time zone 'Asia/Kuala_Lumpur')::date, 'YYYY-MM-DD') from tt_videos v where v.video_id = l.content_id) as posted,
  count(distinct l.order_id) as orders, round(sum(l.pay)::numeric, 2) as sales
from l join top on top.creator = l.creator group by l.content_id, l.content_type order by orders desc, sales desc limit 8;

\echo '    ...and their samples of THIS product, with dates (in = inside the dates; earlier/later = kept apart on the Creators screen)'
with l as (
  select a.creator, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = :'pk'
  where a.creator is not null and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
    and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
),
top as (select creator from l group by creator order by sum(pay) desc, creator limit 1),
s as (
  select r.creator, coalesce(pk_.product_key, pr.product_key, 'unmapped') as pk, coalesce(k.seller_sku, r.sku_name) as sku,
    ((coalesce(o.delivered_at, case when o.status in ('DELIVERED', 'COMPLETED') then o.updated_at end, o.paid_at, o.created_at, r.first_seen_at)) at time zone 'Asia/Kuala_Lumpur')::date as day
  from tt_sample_requests r left join tt_orders o on o.order_id = r.order_id left join tt_skus k on k.sku_id = r.sku_id
  left join product_map pk_ on pk_.product_id = k.product_id left join product_map pr on pr.product_id = r.product_id
  where r.creator is not null and r.order_id is not null and r.order_id !~ '^0*$'
    and coalesce(upper(r.status), '') !~ '(REJECT|EXPIRE)' and (coalesce(upper(r.status), '') !~ 'CANCEL' or upper(r.status) like '%UNFULFILL%')
    and coalesce(upper(o.status), '') <> 'CANCELLED'
)
select s.creator, s.sku, s.day, case when s.day between :'from'::date and :'to'::date then 'in' when s.day < :'from'::date then 'earlier' else 'later' end as when_given
from s join top on top.creator = s.creator where s.pk = :'pk' order by s.day;

\echo
\echo '=== B. CASE: creators who got samples ONLY for other products but posted a video tagged with this product in the dates (first 3)'
\echo '    Creators must show 0 samples of this product for them; Content and the product screen must still show the video.'
with s as (
  select r.creator, coalesce(pk_.product_key, pr.product_key, 'unmapped') as pk,
    ((coalesce(o.delivered_at, case when o.status in ('DELIVERED', 'COMPLETED') then o.updated_at end, o.paid_at, o.created_at, r.first_seen_at)) at time zone 'Asia/Kuala_Lumpur')::date as day
  from tt_sample_requests r left join tt_orders o on o.order_id = r.order_id left join tt_skus k on k.sku_id = r.sku_id
  left join product_map pk_ on pk_.product_id = k.product_id left join product_map pr on pr.product_id = r.product_id
  where r.creator is not null and r.order_id is not null and r.order_id !~ '^0*$'
    and coalesce(upper(r.status), '') !~ '(REJECT|EXPIRE)' and (coalesce(upper(r.status), '') !~ 'CANCEL' or upper(r.status) like '%UNFULFILL%')
    and coalesce(upper(o.status), '') <> 'CANCELLED'
),
v as (
  select v.creator, v.video_id, to_char((v.posted_at at time zone 'Asia/Kuala_Lumpur')::date, 'YYYY-MM-DD') as posted from tt_videos v
  where v.creator is not null and (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
    and exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p join product_map pm on pm.product_id = p->>'id' and pm.product_key = :'pk')
)
select v.creator, string_agg(distinct s.pk || ' (' || s.day || ')', ', ') as samples_were_for, 0 as samples_of_this_product,
  min(v.video_id) as video_of_this_product, min(v.posted) as posted,
  (select count(distinct a.order_id) from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = :'pk'
    where a.content_id = min(v.video_id) and not coalesce(a.fully_return, false)
      and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
      and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date) as video_orders_in_dates
from v join s on s.creator = v.creator
group by v.creator having not bool_or(s.pk = :'pk') order by v.creator limit 3;

\echo
\echo '=== C. CONTENT TOTALS for the product in the dates (compare the Content screen, In These Dates)'
with l as (
  select a.order_id, a.content_id, a.content_type, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay
  from tt_affiliate_order_lines a join product_map pm on pm.product_id = a.product_id and pm.product_key = :'pk'
  where a.creator is not null and a.content_id is not null and (upper(coalesce(a.content_type, '')) like '%VIDEO%' or upper(coalesce(a.content_type, '')) like '%LIVE%')
    and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
    and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
),
t as (
  select distinct v.video_id from tt_videos v
  where v.creator is not null and (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
    and exists (select 1 from jsonb_array_elements(coalesce(v.products, '[]'::jsonb)) p join product_map pm on pm.product_id = p->>'id' and pm.product_key = :'pk')
)
select
  (select count(*) from (select content_id from l union select video_id from t) x) as videos_and_live,
  (select count(*) from t) as new_posts,
  (select count(*) from t where video_id not in (select content_id from l)) as new_posts_with_0_orders,
  (select count(distinct l.content_id) from l join tt_videos v on v.video_id = l.content_id where (v.posted_at at time zone 'Asia/Kuala_Lumpur')::date < :'from'::date) as older_videos_sold,
  (select count(distinct order_id) from l) as orders_linked_to_video_or_live,
  (select round(coalesce(sum(pay), 0)::numeric, 2) from l) as sales_linked_to_video_or_live;

rollback;
