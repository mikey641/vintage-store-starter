-- Fictional sample data for local development. Run after schema.sql.
-- Prices are in agorot (ILS x 100). Images are left empty; upload your own
-- through the admin panel.
insert into products (slug, title_he, title_en, description_he, price, category, size, size_bucket, color_primary, brand, material, gender, style_era, pattern, condition, source, status)
values
  ('sample-denim-jacket',  'ג׳קט ג׳ינס קלאסי', 'Classic denim jacket', 'פריט לדוגמה בלבד.', 18000, 'jacket', 'M',       'M',  'blue',  'Sample Brand', 'denim',  'unisex', '90s',  'solid',   'A', 'local', 'available'),
  ('sample-floral-dress',  'שמלה פרחונית',     'Floral midi dress',    'פריט לדוגמה בלבד.', 15000, 'dress',  'S',       'S',  'red',   'Sample Brand', 'viscose', 'women', '70s',  'floral',  'A', 'local', 'available'),
  ('sample-straight-jeans','ג׳ינס ישר',        'Straight-leg jeans',   'פריט לדוגמה בלבד.', 16000, 'bottom', 'W28 L32', 'S',  'blue',  'Sample Brand', 'denim',  'women',  'y2k',  'solid',   'B', 'local', 'available'),
  ('sample-graphic-tee',   'טישרט גרפית',      'Graphic tee',          'פריט לדוגמה בלבד.',  9000, 'top',    'L',       'L',  'black', 'Sample Brand', 'cotton', 'men',    '90s',  'graphic', 'A', 'local', 'available')
on conflict (slug) do nothing;

insert into coupons (code, discount_type, discount_value, active)
values ('WELCOME10', 'percent', 10, true)
on conflict do nothing;
