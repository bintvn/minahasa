import type { Container } from './container.js';

export abstract class BaseService {
  abstract readonly name: string;

  constructor(protected readonly container: Container) {}
}
