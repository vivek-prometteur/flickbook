import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { validate } from '../../src/middleware/validate.js';
import { AppError, ErrorCodes } from '../../src/shared/errors/AppError.js';

const middleware = validate({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({ name: z.string().min(1) }),
});

describe('validate middleware', () => {
  it('stores parsed (coerced) values on req.valid and calls next()', () => {
    const req = { params: { id: '42' }, body: { name: 'Screen 1' } };
    const next = vi.fn();

    middleware(req, {}, next);

    expect(next).toHaveBeenCalledWith();
    expect(req.valid).toEqual({ params: { id: 42 }, body: { name: 'Screen 1' } });
  });

  it('collects errors from every part into one VALIDATION_ERROR', () => {
    const req = { params: { id: 'abc' }, body: { name: '' } };
    const next = vi.fn();

    middleware(req, {}, next);

    const error = next.mock.calls[0][0];
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(ErrorCodes.VALIDATION_ERROR);
    expect(error.status).toBe(400);
    expect(error.details.map((d) => `${d.location}.${d.path}`)).toEqual(['params.id', 'body.name']);
  });

  it('treats a missing body as an empty object', () => {
    const next = vi.fn();
    middleware({ params: { id: '1' } }, {}, next);
    expect(next.mock.calls[0][0].details).toEqual([
      expect.objectContaining({ location: 'body', path: 'name' }),
    ]);
  });
});
