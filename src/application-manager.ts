import type { SecureContext } from 'node:tls';
import type { Application } from './application.js';

export interface IApplicationManager<T extends Application = Application> {
  resolve(hostname: string): T | undefined;
  list(): readonly T[];
  onMembershipChange?(listener: (app: T, added: boolean) => void): () => void;
  validate?(): void;
  resolveSecureContext?(hostname: string): SecureContext | undefined;
}

export const applicationProviderKey = Symbol.for('minahasa.application-provider.v1');

export interface ApplicationProvider<T extends Application = HostedApplication> {
  readonly version: 1;
  isHost(value: unknown): value is T;
  createManager(hosts: readonly T[]): IApplicationManager<T>;
}

export type HostedApplication = Application & {
  readonly [applicationProviderKey]: ApplicationProvider;
};

export class SingleApplicationManager implements IApplicationManager {
  constructor(readonly application: Application) {}

  resolve(): Application {
    return this.application;
  }

  list(): readonly Application[] {
    return [this.application];
  }
}
