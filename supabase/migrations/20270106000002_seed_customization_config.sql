-- Seed customization_config from hardcoded constants.
-- After this migration, the DB is authoritative; hardcoded fallbacks in code
-- are removed in the same deploy.

-- Products with no special rule get type=none as default.
UPDATE public.products
SET customization_config = '{"type":"none"}'::jsonb
WHERE customization_config IS NULL;

-- sin_list: applies to hamburguesas category products.
UPDATE public.products p
SET customization_config = jsonb_build_object(
  'type', 'sin_list',
  'options', '["Lechuga","Jitomate","Zanahoria","Cebolla","Piña","Aguacate","Crema","Mayonesa","Jalapeños","Catsup","Mostaza","BBQ","Tocino","Salchicha","Jamón","Panela","Queso amarillo"]'::jsonb
)
FROM public.categories c
WHERE p.category_id = c.id
  AND lower(c.name) = 'hamburguesas';

-- flavor_picker: alitas category.
UPDATE public.products p
SET customization_config = jsonb_build_object(
  'type', 'flavor_picker',
  'options', '["Mango Habanero","BBQ","BBQ HOT","Tamarindo HOT","Lemon Pepper"]'::jsonb
)
FROM public.categories c
WHERE p.category_id = c.id
  AND lower(c.name) = 'alitas';

-- ingredient_pick: tortas (by name).
UPDATE public.products
SET customization_config = jsonb_build_object(
  'type', 'ingredient_pick',
  'required_count', 1,
  'options', '["Milanesa","Panela","Jamón","Tocino","Pierna","Chorizo","Salchicha"]'::jsonb
)
WHERE name = 'Torta Sencilla';

UPDATE public.products
SET customization_config = jsonb_build_object(
  'type', 'ingredient_pick',
  'required_count', 2,
  'options', '["Milanesa","Panela","Jamón","Tocino","Pierna","Chorizo","Salchicha"]'::jsonb
)
WHERE name = 'Torta Combinada';

UPDATE public.products
SET customization_config = jsonb_build_object(
  'type', 'ingredient_pick',
  'required_count', 3,
  'options', '["Milanesa","Panela","Jamón","Tocino","Pierna","Chorizo","Salchicha"]'::jsonb
)
WHERE name = 'Torta con 3 ingredientes';

UPDATE public.products
SET customization_config = jsonb_build_object(
  'type', 'ingredient_pick',
  'required_count', 4,
  'options', '["Milanesa","Panela","Jamón","Tocino","Pierna","Chorizo","Salchicha"]'::jsonb
)
WHERE name = 'Torta con 4 ingredientes';
