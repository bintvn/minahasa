import { UserModule } from './modules/user/index.js';

export const moduleRegistry = {
  user: UserModule,
};

export type ModuleRegistry = typeof moduleRegistry;
