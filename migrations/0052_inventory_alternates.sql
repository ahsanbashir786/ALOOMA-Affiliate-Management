-- 0052: Inventory Sales and PNL, alternate SKUs. A SKU written another way (spelling, old code) that means the same product or bundle as its parent SKU.
create table if not exists inv_alternates (
  alt_sku text primary key,
  parent_sku text not null,
  name text,
  uploaded_at timestamptz not null default now()
);
create index if not exists inv_alternates_parent on inv_alternates (parent_sku);

create table if not exists inv_alt_uploads (
  id bigserial primary key,
  file_name text,
  row_count integer not null default 0,
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references users(id) on delete set null
);
