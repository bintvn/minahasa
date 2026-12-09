import type { MinahasaRequest, MinahasaResponse, NextFunction } from 'minahasa';

export const logger = (
  request: MinahasaRequest,
  response: MinahasaResponse,
  next: NextFunction,
) => {
  const start = performance.now();

  response.once('finish', () => {
    const duration = (performance.now() - start).toFixed(2);
    const scope = request.isDefaultHost ? 'Default' : request.host;

    console.log(
      `[${scope}][${new Date().toISOString()}] ${request.ip} ${request.host} ${request.method} ${request.path} ${response.statusCode} - ${duration}ms`,
    );
  });

  next();
};
