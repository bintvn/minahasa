import type { JSONSchema, OpenapiResponse } from 'minahasa';

const errorCodes = [
  'BAD_REQUEST',
  'INTERNAL_SERVER_ERROR',
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'DUPLICATE_CONTENT',
] as const;

export type ErrorCodes = (typeof errorCodes)[number];

function createErrorResponse(
  error: HTTPResponseError,
  optionalProperties?: Record<string, JSONSchema>,
): OpenapiResponse {
  const { success, code, status } = error.toJSON();
  const requiredProperties = {
    success: { const: success },
    error: { type: 'string' },
    code: { const: code },
    status: { type: 'integer', const: status },
  };

  return {
    description: error.message,
    content: {
      'application/json': {
        schema: {
          type: 'object',
          required: Object.keys(requiredProperties),
          properties: { ...requiredProperties, ...optionalProperties },
        },
      },
    },
  };
}

export class HTTPResponseError extends Error {
  public static readonly openapiResponse = createErrorResponse(
    new HTTPResponseError('Bad request'),
  );

  public override readonly name: string = 'HTTPResponseError';
  public readonly code: string = 'BAD_REQUEST';
  public readonly status: number = 400;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    Object.setPrototypeOf(this, new.target.prototype);

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  toJSON() {
    return {
      success: false,
      code: this.code,
      error: this.message,
      status: this.status,
    };
  }
}

export class InternalServerError extends HTTPResponseError {
  public static override readonly openapiResponse = createErrorResponse(new InternalServerError());

  public override readonly name: string = 'InternalServerError';
  public override readonly code: ErrorCodes = 'INTERNAL_SERVER_ERROR';
  public override readonly status: number = 500;

  constructor(message = 'Internal server error', options?: ErrorOptions) {
    super(message, options);
  }
}

export class NotFoundError extends HTTPResponseError {
  public static override readonly openapiResponse = createErrorResponse(new NotFoundError());

  public override readonly name: string = 'NotFoundError';
  public override readonly code: ErrorCodes;
  public override readonly status: number = 404;

  constructor(
    message = 'Resource not found',
    code: ErrorCodes = 'NOT_FOUND',
    options?: ErrorOptions,
  ) {
    super(message, options);

    this.code = code;
  }
}

export class DuplicateContentError extends HTTPResponseError {
  public static override readonly openapiResponse = createErrorResponse(new NotFoundError());

  public override readonly name: string = 'DuplicateContentError';
  public override readonly code: ErrorCodes;
  public override readonly status: number = 409;

  constructor(
    message = 'Duplicate content',
    code: ErrorCodes = 'DUPLICATE_CONTENT',
    options?: ErrorOptions,
  ) {
    super(message, options);

    this.code = code;
  }
}

export class UnauthorizedError extends HTTPResponseError {
  public static override readonly openapiResponse = createErrorResponse(new UnauthorizedError());

  public override readonly name: string = 'UnauthorizedError';
  public override readonly code: ErrorCodes;
  public override readonly status: number = 401;

  constructor(message = 'Unauthorized', code: ErrorCodes = 'UNAUTHORIZED', options?: ErrorOptions) {
    super(message, options);

    this.code = code;
  }
}

export class ForbiddenError extends HTTPResponseError {
  public static override readonly openapiResponse = createErrorResponse(new ForbiddenError());

  public override readonly name: string = 'UnauthorizedError';
  public override readonly code: ErrorCodes = 'FORBIDDEN';
  public override readonly status: number = 403;

  constructor(message = 'Forbidden', code: ErrorCodes = 'FORBIDDEN', options?: ErrorOptions) {
    super(message, options);

    this.code = code;
  }
}

export class ValidationError<T = undefined> extends HTTPResponseError {
  public static override readonly openapiResponse = createErrorResponse(new ValidationError(), {
    details: true,
  });

  public override readonly name: string = 'ValidationError';
  public override readonly code: ErrorCodes = 'VALIDATION_ERROR';
  public override readonly status: number = 400;
  public readonly details!: T;

  constructor(
    message?: string,
    ...args: [T] extends [undefined] ? [details?: undefined, options?: ErrorOptions] : [never]
  );
  constructor(message: string, details: T, options?: ErrorOptions);
  constructor(message = 'Validation failed', details?: T, options?: ErrorOptions) {
    super(message, options);

    if (details !== undefined) {
      this.details = details;
    }
  }

  public override toJSON() {
    return {
      ...super.toJSON(),
      ...(this.details !== undefined && { details: this.details }),
    };
  }
}
