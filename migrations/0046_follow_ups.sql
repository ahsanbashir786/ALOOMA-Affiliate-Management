-- 0046: follow-ups made from a product opportunity (Products > product > Opportunities). One row is one piece of assigned work:
-- a creator, a product, what to ask for, an owner and a due date. `same_key` names the opportunity (kind, creator, product and,
-- for a video review, the video), so only one follow-up per opportunity can be open at a time; different asks and products stay apart.
create table if not exists follow_ups (
  id serial primary key,
  kind text not null,
  username text not null,
  product_key text not null,
  same_key text not null,
  ask text not null,
  video_id text,
  video_url text,
  evidence text not null default '',
  period_from date,
  period_to date,
  owner_id uuid references users(id) on delete set null,
  due_on date not null,
  status text not null default 'open',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists follow_ups_open_once on follow_ups (same_key) where status = 'open';
create index if not exists follow_ups_owner_due on follow_ups (owner_id, due_on) where status = 'open';
create index if not exists follow_ups_product on follow_ups (product_key, status);
