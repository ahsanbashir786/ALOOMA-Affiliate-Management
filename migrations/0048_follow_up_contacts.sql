-- 0048: one logged contact can cover several follow-up asks. The contact also writes one "contacted" staff event (creator history).
-- request_key makes a retried save safe: the same key can only ever record one contact.
create table if not exists follow_up_contacts (
  id serial primary key,
  request_key text not null unique,
  event_id integer references staff_events(id) on delete set null,
  username text not null,
  channel text not null,
  note text,
  contacted_at timestamptz not null default now(),
  contacted_by uuid references users(id) on delete set null
);
create index if not exists follow_up_contacts_user on follow_up_contacts (username, contacted_at desc);
-- asks closed by a contact point to it; a Check progress task points to the ask it checks and the contact that scheduled it
alter table follow_ups add column if not exists closed_contact_id integer references follow_up_contacts(id) on delete set null;
alter table follow_ups add column if not exists from_contact_id integer references follow_up_contacts(id) on delete set null;
alter table follow_ups add column if not exists parent_id integer references follow_ups(id) on delete set null;
create unique index if not exists follow_ups_one_check_per_ask on follow_ups (parent_id) where kind = 'check_progress' and parent_id is not null;
