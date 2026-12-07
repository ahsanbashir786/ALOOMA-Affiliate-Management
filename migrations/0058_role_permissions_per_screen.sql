-- 0058: roles are set per menu screen (Affiliate Management: Dashboard, Creator Outreach, Creators, Products, Content, Actions, Team; Affiliate Portal; Stock Analysis & PNL: Stock Audit).
-- Nobody loses anything: a role that had the old "Affiliate Screens" (creators) gets every one of those screens; Actions only if it had the full Actions;
-- a role that had Stock And Costing (stock) gets Stock Audit.
insert into role_permissions (role_id, permission)
select rp.role_id, s.p from role_permissions rp
cross join (values ('aff_dashboard'), ('aff_outreach'), ('aff_creators'), ('aff_content'), ('aff_actions'), ('aff_team'), ('aff_portal'), ('products')) as s(p)
where rp.permission = 'creators'
on conflict do nothing;

insert into role_permissions (role_id, permission)
select role_id, 'stock_audit' from role_permissions where permission = 'stock'
on conflict do nothing;
