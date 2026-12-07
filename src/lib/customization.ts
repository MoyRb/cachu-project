export type CustomizationConfig =
  | { type: 'none' }
  | { type: 'sin_list'; options: string[] }
  | { type: 'ingredient_pick'; required_count: number; options: string[] }
  | { type: 'flavor_picker'; options: string[] };

/**
 * Validates a CustomizationConfig value.
 * Returns null on success, or an error string on failure.
 */
export function validateCustomizationConfig(config: CustomizationConfig): string | null {
  if (config == null || typeof config !== 'object') {
    return 'customization_config is required and must be an object';
  }

  if (!('type' in config)) {
    return 'customization_config.type is required';
  }

  switch (config.type) {
    case 'none':
      return null;

    case 'sin_list':
      if (!Array.isArray(config.options) || config.options.length === 0) {
        return 'sin_list requires at least one option';
      }
      return null;

    case 'flavor_picker':
      if (!Array.isArray(config.options) || config.options.length === 0) {
        return 'flavor_picker requires at least one option';
      }
      return null;

    case 'ingredient_pick':
      if (!Array.isArray(config.options) || config.options.length === 0) {
        return 'ingredient_pick requires at least one option';
      }
      if (typeof config.required_count !== 'number' || config.required_count < 1) {
        return 'ingredient_pick.required_count must be >= 1';
      }
      if (config.required_count > config.options.length) {
        return 'ingredient_pick.required_count must be <= options.length';
      }
      return null;

    default:
      return `Unknown customization type: ${String((config as { type: unknown }).type)}`;
  }
}
