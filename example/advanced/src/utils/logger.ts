import type { MinahasaRequest, MinahasaResponse, NextFunction } from 'minahasa';

export const logger = (
  request: MinahasaRequest,
  response: MinahasaResponse,
  next: NextFunction,
) => {
  const start = performance.now();
  let bytesSent = 0;

  const originalWrite = response.write.bind(response);
  const originalEnd = response.end.bind(response);

  response.write = ((chunk: unknown, ...args: unknown[]) => {
    if (chunk) {
      bytesSent += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk), 'utf8');
    }
    return (originalWrite as (...a: unknown[]) => boolean)(chunk, ...args);
  }) as typeof response.write;

  response.end = ((chunk?: unknown, ...args: unknown[]) => {
    if (chunk && typeof chunk !== 'function') {
      bytesSent += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk), 'utf8');
    }
    return (originalEnd as (...a: unknown[]) => typeof response)(chunk, ...args);
  }) as typeof response.end;

  response.once('finish', () => {
    const duration = parseFloat((performance.now() - start).toFixed(2));
    const scope = request.isDefaultHost ? 'default' : request.host;

    console.log(
      `[${scope}]`,
      `[${new Date().toISOString()}]`,
      request.ip,
      request.host,
      request.method,
      request.path,
      response.statusCode,
      bytesSent,
      duration,
    );
  });

  next();
};
