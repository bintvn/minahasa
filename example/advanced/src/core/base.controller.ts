import type { BaseService } from './base.service.js';

export abstract class BaseControler {
  abstract readonly name: string;

  constructor(protected readonly service: BaseService) {}
}
