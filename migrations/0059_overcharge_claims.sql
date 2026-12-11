-- 0059: Overcharge Shipping Fee claims.
-- The overcharged orders themselves are never stored: they are worked out from the TikTok finance data each time (seller shipping fee above the 6% SST).
-- What is stored is the work done on them: one row per week (its status and the TikTok case number), the packing size of each SKU / bundle, and a log of who did what.

-- One row per claim week (Monday as the week's first day). status: new → case_submitted → approved.
create table if not exists oc_weeks (
  week_start date primary key,
  status text not null default 'new' check (status in ('new', 'case_submitted', 'approved')),
  case_number text not null default '',
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Packing size of one SKU or one bundle (set) SKU: the proof TikTok asks for. folder_url is the Google Drive folder with the photos.
create table if not exists oc_packing (
  sku text primary key,
  kind text not null default 'sku' check (kind in ('sku', 'bundle')),
  real_weight_kg numeric(10, 3),
  length_cm numeric(8, 2),
  width_cm numeric(8, 2),
  height_cm numeric(8, 2),
  seller_center_weight_kg numeric(10, 3),
  folder_url text not null default '',
  updated_at timestamptz not null default now()
);

-- Who did what (status changed, case number entered, file downloaded). Read by the owner to see the team's work.
create table if not exists oc_log (
  id bigserial primary key,
  week_start date not null,
  action text not null,
  detail text not null default '',
  user_id uuid references users(id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists oc_log_week on oc_log (week_start, at desc);
