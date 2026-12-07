import { describe, it, expect } from 'vitest';
import { validateProduct, validateCategory } from '@/app/api/staff/products/product-validation';

describe('validateProduct', () => {
  const validProduct = {
    name: 'Torta Sencilla',
    description: '',
    price_cents: 5500,
    category_id: 1,
    station: 'PLANCHA' as const,
    customization_config: { type: 'none' as const },
  };

  it('valid product passes', () => {
    expect(validateProduct(validProduct)).toBeNull();
  });

  it('price < 0 is rejected', () => {
    expect(validateProduct({ ...validProduct, price_cents: -1 })).not.toBeNull();
  });

  it('price non-integer is rejected', () => {
    expect(validateProduct({ ...validProduct, price_cents: 5.5 })).not.toBeNull();
  });

  it('name too long is rejected', () => {
    expect(validateProduct({ ...validProduct, name: 'a'.repeat(121) })).not.toBeNull();
  });

  it('empty name is rejected', () => {
    expect(validateProduct({ ...validProduct, name: '' })).not.toBeNull();
  });

  it('description too long is rejected', () => {
    expect(validateProduct({ ...validProduct, description: 'x'.repeat(501) })).not.toBeNull();
  });

  it('unknown station is rejected', () => {
    expect(validateProduct({ ...validProduct, station: 'HORNO' as never })).not.toBeNull();
  });

  it('invalid customization_config is rejected', () => {
    expect(
      validateProduct({
        ...validProduct,
        customization_config: { type: 'ingredient_pick' as const, required_count: 5, options: ['A'] },
      })
    ).not.toBeNull();
  });

  it('price 0 is valid', () => {
    expect(validateProduct({ ...validProduct, price_cents: 0 })).toBeNull();
  });
});

describe('validateCategory', () => {
  it('valid category passes', () => {
    expect(validateCategory({ name: 'Hamburguesas', sort_order: 0 })).toBeNull();
  });

  it('empty name is rejected', () => {
    expect(validateCategory({ name: '', sort_order: 0 })).not.toBeNull();
  });

  it('name too long is rejected', () => {
    expect(validateCategory({ name: 'x'.repeat(81), sort_order: 0 })).not.toBeNull();
  });

  it('negative sort_order is rejected', () => {
    expect(validateCategory({ name: 'Valid', sort_order: -1 })).not.toBeNull();
  });
});
