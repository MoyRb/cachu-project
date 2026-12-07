import { validateCustomizationConfig, type CustomizationConfig } from '@/lib/customization';

const VALID_STATIONS = ['PLANCHA', 'FREIDORA'] as const;
type Station = (typeof VALID_STATIONS)[number];

export interface ProductInput {
  name: string;
  description?: string;
  price_cents: number;
  category_id: number;
  station: Station;
  customization_config?: CustomizationConfig;
  is_available?: boolean;
  is_archived?: boolean;
  sort_order?: number;
  image_url?: string | null;
}

export interface CategoryInput {
  name: string;
  sort_order: number;
}

/** Returns null on success, error string on failure. */
export function validateProduct(input: Partial<ProductInput>): string | null {
  if (typeof input.name !== 'string' || input.name.trim().length === 0) {
    return 'name is required';
  }
  if (input.name.length > 120) {
    return 'name must be 120 characters or fewer';
  }
  if (typeof input.description === 'string' && input.description.length > 500) {
    return 'description must be 500 characters or fewer';
  }
  if (!Number.isInteger(input.price_cents) || (input.price_cents as number) < 0) {
    return 'price_cents must be a non-negative integer';
  }
  if (!VALID_STATIONS.includes(input.station as Station)) {
    return `station must be one of: ${VALID_STATIONS.join(', ')}`;
  }
  if (input.customization_config !== undefined) {
    const cfgErr = validateCustomizationConfig(input.customization_config);
    if (cfgErr) return cfgErr;
  }
  return null;
}

/** Returns null on success, error string on failure. */
export function validateCategory(input: Partial<CategoryInput>): string | null {
  if (typeof input.name !== 'string' || input.name.trim().length === 0) {
    return 'name is required';
  }
  if (input.name.length > 80) {
    return 'name must be 80 characters or fewer';
  }
  if (!Number.isInteger(input.sort_order) || (input.sort_order as number) < 0) {
    return 'sort_order must be a non-negative integer';
  }
  return null;
}
