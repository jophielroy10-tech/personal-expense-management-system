export class AppError extends Error {
  constructor(message, statusCode = 400, code = 'REQUEST_ERROR', details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function parseOrThrow(schema, payload) {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join('.') || 'body',
      message: issue.message,
    }));
    const firstMessage = details[0]?.message || 'Validation failed.';
    throw new AppError(firstMessage, 400, 'VALIDATION_ERROR', details);
  }
  return result.data;
}

/**
 * Returns a consistent 501 response for routes scheduled in upcoming phases.
 */
export function createNotImplementedHandler(moduleName) {
  return (req, res) => {
    res.status(501).json({
      success: false,
      error: {
        code: 'NOT_IMPLEMENTED',
        message: `${moduleName} endpoint (${req.method} ${req.originalUrl}) is scheduled for an upcoming phase.`,
      },
    });
  };
}

/**
 * Handles requests to undefined API routes.
 */
export function notFoundHandler(req, res, _next) {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl} not found`,
    },
  });
}

/**
 * Centralized Express error handler.
 */
export function errorHandler(err, _req, res, _next) {
  const statusCode = err.statusCode || err.status || 500;
  const isServerError = statusCode >= 500;

  if (isServerError) {
    console.error('[Server Error]', err);
  }

  res.status(statusCode).json({
    success: false,
    error: {
      code: err.code || (isServerError ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_ERROR'),
      message: isServerError ? 'An unexpected server error occurred.' : err.message,
      ...(err.details ? { details: err.details } : {}),
    },
  });
}
