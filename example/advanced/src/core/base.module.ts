import type { Router } from 'minahasa';
import type { BaseService } from './base.service.js';
import type { BaseControler } from './base.controller.js';
import type BaseEntity from './base.entity.js';

export abstract class BaseModule {
  public abstract readonly name: string;

  protected _initialized = false;

  public service?: BaseService;
  public services?: Readonly<Record<string, BaseService>>;
  public controller?: BaseControler;
  public controllers?: Readonly<Record<string, BaseControler>>;
  public router?: Router;
  public routers?: Readonly<Record<string, Router>>;
  public schemas?: Readonly<Record<string, unknown>>;
  public entities?: Readonly<Record<string, typeof BaseEntity>>;

  public get initialized() {
    return this._initialized;
  }

  protected initialize?(): Promise<void> | void;

  public async init() {
    if (this._initialized || !this.initialize) return;

    console.log(`Initializing ${this.name} module...`);
    await this.initialize();
    console.log(`Initializing ${this.name} module... Done`);
  }
}

export default BaseModule;
