export const logger = (request, response, next) => {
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
