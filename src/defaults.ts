import type { MinahasaConfig } from './types.js';

export const minahasaDefaultOptions = {
  host: 'localhost',
  port: 3000,
  trustProxy: false,
  xPoweredBy: 'Minahasa.js',
  maxBodyBytes: 1024 * 1024,
  ssl: {
    enabled: false,
  },
} satisfies MinahasaConfig;
