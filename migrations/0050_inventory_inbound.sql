-- 0050: Inventory Sales and PNL, Stock Movement. Stock that was bought and arrived (inbound), one row per SKU per purchase order. A re-uploaded order number replaces that order's rows.
create table if not exists inv_inbound (
  id bigserial primary key,
  order_no integer not null,
  inbound_date date not null,
  product text,
  variation text,
  sku text not null,
  qty integer not null check (qty > 0),
  unit_cost numeric(14,4) not null check (unit_cost >= 0),
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references users(id) on delete set null
);
create index if not exists inv_inbound_sku_day on inv_inbound (sku, inbound_date);
create index if not exists inv_inbound_order on inv_inbound (order_no);

create table if not exists inv_uploads (
  id bigserial primary key,
  file_name text,
  row_count integer not null default 0,
  order_nos integer[] not null default '{}',
  skipped integer not null default 0,
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references users(id) on delete set null
);
