-- Raw-record check for one product's detail screen, straight from the TikTok tables (read only).
-- On the server:
--   docker compose exec -T db psql -U affiliate affiliate -v pk=quilt -v from=2026-11-06 -v to=2026-12-03 < scripts/verify-product.sql
-- Compare: the totals with the screen's Sales and Orders boxes, each creator's row, and each video in an opened row.
-- Definition (the portal's): order lines of this product, not fully returned, no successful cancellation, Malaysia day; sales = price × quantity.

\pset footer off
with l as (
  select a.creator, a.order_id, coalesce(a.content_id, '-') as content_id, a.content_type, coalesce(a.price, 0) * coalesce(a.quantity, 1) as pay
  from tt_affiliate_order_lines a
  join product_map pm on pm.product_id = a.product_id and pm.product_key = :'pk'
  where a.creator is not null and not coalesce(a.fully_return, false)
    and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
    and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
)
select 'TOTAL' as creator, count(distinct order_id) as orders, round(sum(pay)::numeric, 2) as sales, count(distinct creator) as creators_selling from l
union all
select '@' || creator, count(distinct order_id), round(sum(pay)::numeric, 2), null from l group by creator
order by 3 desc nulls last limit 40;

\echo 'Videos of one creator (set -v who=username to see them):'
select a.content_id as video_id, a.content_type, count(distinct a.order_id) as orders, round(sum(coalesce(a.price, 0) * coalesce(a.quantity, 1))::numeric, 2) as sales
from tt_affiliate_order_lines a
join product_map pm on pm.product_id = a.product_id and pm.product_key = :'pk'
where a.creator = :'who' and not coalesce(a.fully_return, false)
  and not exists (select 1 from tt_cancellations c where c.order_id = a.order_id and c.status ~* '(success|complete|done)')
  and (a.created_at at time zone 'Asia/Kuala_Lumpur')::date between :'from'::date and :'to'::date
group by 1, 2 order by 3 desc;
