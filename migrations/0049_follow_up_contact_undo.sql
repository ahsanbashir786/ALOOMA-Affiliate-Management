-- 0049: a logged contact can be undone (only while nothing it created has been worked). The row stays as history; After contact ignores it.
alter table follow_up_contacts add column if not exists undone_at timestamptz;
alter table follow_up_contacts add column if not exists undone_by uuid references users(id) on delete set null;
