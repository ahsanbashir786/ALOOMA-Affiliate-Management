-- 0047: closing and editing follow-ups. status is open | completed | cancelled; a closed one keeps who closed it and when (history).
alter table follow_ups add column if not exists closed_at timestamptz;
alter table follow_ups add column if not exists closed_by uuid references users(id) on delete set null;
alter table follow_ups add column if not exists updated_at timestamptz;
alter table follow_ups add column if not exists updated_by uuid references users(id) on delete set null;
create index if not exists follow_ups_closed on follow_ups (closed_at desc) where status <> 'open';
create index if not exists follow_ups_same_closed on follow_ups (same_key, closed_at desc) where status <> 'open';
