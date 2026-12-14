import { AppError, ErrorCodes } from '../shared/errors/AppError.js';

/**
 * Validates request parts against Zod schemas and replaces them with the parsed values.
 * Usage: validate({ body: createSchema, params: idParamsSchema, query: listQuerySchema })
 * Parsed values are stored on req.valid (req.query is read-only in Express 5).
 */
export function validate(schemas) {
  return (req, res, next) => {
    const valid = {};
    const fieldErrors = [];

    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part] ?? {});
      if (result.success) {
        valid[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          fieldErrors.push({
            location: part,
            path: issue.path.join('.'),
            code: issue.code,
            message: issue.message,
          });
        }
      }
    }

    if (fieldErrors.length > 0) {
      return next(
        new AppError({
          code: ErrorCodes.VALIDATION_ERROR,
          status: 400,
          message: 'Request validation failed',
          details: fieldErrors,
        }),
      );
    }

    req.valid = valid;
    return next();
  };
}
