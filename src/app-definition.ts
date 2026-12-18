import type { MinahasaEventListener } from './client.js';
import { MinahasaError } from './errors.js';
import { isApplication, type Application } from './application.js';
import { applicationProviderKey, type HostedApplication } from './application-manager.js';

export type AppDefinition = {
  onStartup?: () => Promise<void> | void;
  onShutdown?: MinahasaEventListener<'shutdown'>;
} & (
  | { app: Application & { [applicationProviderKey]?: never }; vhosts?: never }
  | { vhosts: Record<string, HostedApplication>; app?: never }
);

export function defineApp(definition: AppDefinition): AppDefinition {
  if (
    !definition ||
    typeof definition !== 'object' ||
    'app' in definition === 'vhosts' in definition
  )
    throw new MinahasaError('Provide exactly one of { app } or { vhosts }.');

  for (const key of ['onStartup', 'onShutdown'] as const)
    if (definition[key] !== undefined && typeof definition[key] !== 'function')
      throw new MinahasaError(`${key} must be a function.`);

  if ('app' in definition) {
    if (
      !isApplication(definition.app) ||
      applicationProviderKey in definition.app ||
      'listen' in definition.app
    )
      throw new MinahasaError(
        'Use an Application without a listener for app. Put virtual hosts in vhosts.',
      );
  } else {
    const { vhosts } = definition;
    if (
      !vhosts ||
      typeof vhosts !== 'object' ||
      Array.isArray(vhosts) ||
      !Object.keys(vhosts).length
    )
      throw new MinahasaError('Provide a non-empty vhosts map.');
    let provider;
    for (const [key, host] of Object.entries(vhosts)) {
      const member = host?.[applicationProviderKey];
      provider ??= member;
      if (
        !isApplication(host) ||
        'listen' in host ||
        !provider ||
        provider !== member ||
        provider.version !== 1 ||
        typeof provider.createManager !== 'function' ||
        typeof provider.isHost !== 'function' ||
        !provider.isHost(host)
      )
        throw new MinahasaError(
          `Invalid vhosts.${key}. Use hosts from the same compatible v1 provider.`,
        );
    }
  }
  return definition;
}
