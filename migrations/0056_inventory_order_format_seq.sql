-- 0056: Inventory Order Format keeps the order of the file (the export lists every SKU in that order).
alter table inv_order_format add column if not exists seq integer not null default 0;
