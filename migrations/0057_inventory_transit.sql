-- 0057: Inventory In Transit: purchases that are on the way (same lines as a purchase file, no inbound date). The expected inbound date is chosen per order on the screen.
-- They count in Inventory Order from that date, and are removed when the same order number is uploaded as new inventory.
create table if not exists inv_transit (
  id bigserial primary key,
  order_no integer not null,
  product text,
  variation text,
  sku text not null,
  qty integer not null,
  unit_cost numeric not null default 0,
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references users(id) on delete set null
);
create index if not exists inv_transit_order on inv_transit (order_no);
create table if not exists inv_transit_orders (
  order_no integer primary key,
  expected_date date,
  file_name text,
  uploaded_at timestamptz not null default now()
);
