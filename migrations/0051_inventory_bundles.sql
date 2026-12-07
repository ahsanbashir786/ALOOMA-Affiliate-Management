-- 0051: Inventory Sales and PNL, bundles. A bundle (set) SKU is made of other SKUs; one row per set + part, qty = how many of that part are in one set.
create table if not exists inv_bundles (
  set_sku text not null,
  part_sku text not null,
  qty integer not null check (qty > 0),
  set_name text,
  variation text,
  uploaded_at timestamptz not null default now(),
  primary key (set_sku, part_sku)
);
create index if not exists inv_bundles_part on inv_bundles (part_sku);

create table if not exists inv_bundle_uploads (
  id bigserial primary key,
  file_name text,
  set_count integer not null default 0,
  row_count integer not null default 0,
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references users(id) on delete set null
);
