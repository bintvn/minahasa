export class NotFoundError extends Error {
  constructor(message = 'Resource not found') {
    super(message);
    this.name = 'NotFoundError';
    this.code = 'NOT_FOUND';
    this.statusCode = 404;

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, NotFoundError);
    }
  }
}

export const handleOnError = (error, request, response) => {
  if (error instanceof NotFoundError) {
    response.status(error.statusCode).json({
      success: false,
      error: error.message,
      code: error.code,
    });

    return;
  }

  console.error(error);

  response
    .status(500)
    .json({ success: false, error: 'Error! Please check console!', code: 'INTERNAL_SERVER_ERROR' });
};
