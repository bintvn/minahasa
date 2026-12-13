export class MinahasaError extends Error {
  public override readonly name: string = 'MinahasaError';

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    Object.setPrototypeOf(this, new.target.prototype);

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}

export class RouteNotFoundError extends Error {
  public override readonly name: string = 'RouteNotFoundError';
  public readonly path: string;
  public readonly code: string = 'ROUTE_NOT_FOUND';
  public readonly status: number = 404;
  public readonly host: string;

  constructor(
    message: string = 'Route not found',
    path: string,
    host: string,
    options?: ErrorOptions,
  ) {
    super(message, options);

    this.path = path;
    this.host = host;

    Object.setPrototypeOf(this, new.target.prototype);

    if (Error.captureStackTrace) Error.captureStackTrace(this, this.constructor);
  }
}

export class HostNotFoundError extends Error {
  public override readonly name: string = 'HostNotFoundError';
  public readonly code: string = 'ROUTE_NOT_FOUND';
  public readonly status: number = 404;
  public readonly host: string;

  constructor(message: string = 'Route not found', host: string, options?: ErrorOptions) {
    super(message, options);

    this.host = host;

    Object.setPrototypeOf(this, new.target.prototype);

    if (Error.captureStackTrace) Error.captureStackTrace(this, this.constructor);
  }
}
