import type { MinahasaRequest, MinahasaResponse } from 'minahasa';
import { HTTPResponseError } from './errors.js';

export const handleOnError = (
  error: unknown,
  _request: MinahasaRequest,
  response: MinahasaResponse,
) => {
  if (error instanceof HTTPResponseError) {
    response.status(error.status).json(error.toJSON());

    return;
  }

  console.error(error);

  response
    .status(500)
    .json({ success: false, error: 'Error! Please check console!', code: 'INTERNAL_SERVER_ERROR' });
};

export const handleOnRouteNotFound = (request: MinahasaRequest, response: MinahasaResponse) => {
  response.status(404).json({
    success: false,
    error: 'Route not found!',
    code: 'ROUTE_NOT_FOUND',
    path: request.path,
  });
};
