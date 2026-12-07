-- Shopee orders marked "never left" from the order's parcel list alone are checked again against the courier steps (a voided parcel can also be one that was picked up).
delete from inv_parcels where platform = 'shopee' and kind = 'failed' and outcome = 'not_picked' and last_step = 'cancelled before the parcel was collected';
