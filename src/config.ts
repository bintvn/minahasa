import type { MinahasaConfig } from './types.js';

/** Provide typed configuration without changing options or adding defaults. */
export function defineConfig(config: MinahasaConfig): MinahasaConfig {
  return config;
}
