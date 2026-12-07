import { describe, it, expect } from 'vitest';
import { validateCustomizationConfig } from '@/lib/customization';

describe('validateCustomizationConfig', () => {
  it('none type always passes', () => {
    expect(validateCustomizationConfig({ type: 'none' })).toBeNull();
  });

  it('sin_list with non-empty options passes', () => {
    expect(
      validateCustomizationConfig({ type: 'sin_list', options: ['Lechuga', 'Tomate'] })
    ).toBeNull();
  });

  it('sin_list with empty options is rejected', () => {
    const err = validateCustomizationConfig({ type: 'sin_list', options: [] });
    expect(err).not.toBeNull();
  });

  it('flavor_picker with non-empty options passes', () => {
    expect(
      validateCustomizationConfig({ type: 'flavor_picker', options: ['BBQ', 'Mango Habanero'] })
    ).toBeNull();
  });

  it('flavor_picker with empty options is rejected', () => {
    const err = validateCustomizationConfig({ type: 'flavor_picker', options: [] });
    expect(err).not.toBeNull();
  });

  it('ingredient_pick with valid required_count passes', () => {
    expect(
      validateCustomizationConfig({
        type: 'ingredient_pick',
        required_count: 2,
        options: ['Milanesa', 'Panela', 'Jamón'],
      })
    ).toBeNull();
  });

  it('ingredient_pick with required_count > options.length is rejected', () => {
    const err = validateCustomizationConfig({
      type: 'ingredient_pick',
      required_count: 5,
      options: ['Milanesa', 'Panela'],
    });
    expect(err).not.toBeNull();
  });

  it('ingredient_pick with required_count < 1 is rejected', () => {
    const err = validateCustomizationConfig({
      type: 'ingredient_pick',
      required_count: 0,
      options: ['Milanesa'],
    });
    expect(err).not.toBeNull();
  });

  it('ingredient_pick with empty options is rejected', () => {
    const err = validateCustomizationConfig({
      type: 'ingredient_pick',
      required_count: 1,
      options: [],
    });
    expect(err).not.toBeNull();
  });

  it('unknown type is rejected', () => {
    const err = validateCustomizationConfig({ type: 'unknown' } as never);
    expect(err).not.toBeNull();
  });

  it('null/undefined is rejected', () => {
    expect(validateCustomizationConfig(null as never)).not.toBeNull();
    expect(validateCustomizationConfig(undefined as never)).not.toBeNull();
  });
});
