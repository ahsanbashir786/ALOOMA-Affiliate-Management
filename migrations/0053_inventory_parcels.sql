-- 0053: Inventory Sales and PNL, parcel status. What the platforms say happened to a cancelled (failed delivery) order's parcel and to a customer return's parcel.
-- kind: failed = a cancelled order's outgoing parcel; return = a customer return's parcel (ref = return id).
-- outcome: returned = back with us (back_at says when), lost, not_picked = the courier never took it (it never left), in_progress = on its way / not decided, none = nothing comes back.
create table if not exists inv_parcels (
  platform text not null,
  order_id text not null,
  ref text not null default '',
  kind text not null,
  outcome text not null,
  back_at timestamptz,
  last_step text,
  checked_at timestamptz not null default now(),
  primary key (platform, order_id, ref)
);
create index if not exists inv_parcels_outcome on inv_parcels (platform, kind, outcome);
