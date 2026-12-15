import type { MinahasaEventListener } from './client.js';
import { MinahasaError } from './errors.js';
import type { VirtualHost } from './vhost.js';

export type AppDefinition = {
  vhosts: Record<string, VirtualHost>;
  onStartup?: () => Promise<void> | void;
  onShutdown?: MinahasaEventListener<'shutdown'>;
};

export function defineApp(definition: AppDefinition): AppDefinition {
  if (definition.onShutdown !== undefined && typeof definition.onShutdown !== 'function')
    throw new MinahasaError('onShutdown must be a function.');

  if (definition.onStartup !== undefined && typeof definition.onStartup !== 'function')
    throw new MinahasaError('onStartup must be a function.');

  return definition;
}
