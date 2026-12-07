-- 0055: Inventory Order Format: per SKU the product group, size, colour, pieces per bag, pieces per CBM and unit price (RMB), used for the Inventory Order export.
create table if not exists inv_order_format (
  sku text primary key,
  product_group text,
  product text,
  size text,
  color text,
  pcs_per_bag integer,
  pcs_per_cbm numeric,
  unit_price numeric,
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references users(id) on delete set null
);
create table if not exists inv_order_format_uploads (
  id bigserial primary key,
  file_name text,
  row_count integer not null default 0,
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references users(id) on delete set null
);
