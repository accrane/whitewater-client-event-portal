-- The room list now matches Salesforce's Facility Rental picklist exactly
-- (Austin, 2026-12-09), plus Jack's Garage, which Salesforce doesn't have.
-- Matching names let the Salesforce import book an event's rooms.
--
-- - Six rooms are renamed in place, so their bookings stay with them.
-- - Salesforce facilities the portal lacked are added. Combined spaces
--   (Entire Conference Center, BD - 1/2/3 Tents) are rooms of their own,
--   as in Salesforce.
-- - Rooms Salesforce doesn't have are hidden (is_active false), not deleted;
--   none of them had bookings.

update rooms set name = 'Ridge' where name = 'Ridge Pavilion';
update rooms set name = 'South Ridge' where name = 'South Ridge Pavilion';
update rooms set name = 'Barn' where name = 'Overlook Barn';
update rooms set name = 'WW Classroom' where name = 'Basecamp Classroom';
update rooms set name = 'Belmont Abbey Stage' where name = 'Old Stage';
update rooms set name = 'BD - 1 Tent' where name = 'Big Drop';

insert into rooms (name, color) values
  ('BD - 2 Tents', '#2563EB'),
  ('BD - 3 Tents', '#1D4ED8'),
  ('Terrace', '#CA8A04'),
  ('Entire Conference Center', '#B45309'),
  ('Overlook Tent', '#EA580C'),
  ('Levee', '#0D9488'),
  ('Ice Rink', '#38BDF8'),
  ('Wharf', '#0369A1'),
  ('Stage Deck', '#65A30D'),
  ('Wildwoods', '#15803D'),
  ('Off Leash', '#9333EA'),
  ('Barn Terrace', '#C2410C'),
  ('Jack''s Garage', '#475569')
on conflict (name) do update set is_active = true;

update rooms set is_active = false
where name in ('North Conference', 'Yurt', 'Day Passes', 'Room A + B');
