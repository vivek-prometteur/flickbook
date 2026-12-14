import { describe, expect, it, vi } from 'vitest';
import { errorHandler, toAppError } from '../../src/middleware/errorHandler.js';
import { AppError, ErrorCodes } from '../../src/shared/errors/AppError.js';

function mockRes() {
  const res = { headersSent: false };
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
}

describe('toAppError', () => {
  it('passes AppError through unchanged', () => {
    const error = AppError.notFound();
    expect(toAppError(error)).toBe(error);
  });

  it('maps body-parser errors to stable codes', () => {
    expect(toAppError({ type: 'entity.parse.failed' })).toMatchObject({
      code: ErrorCodes.INVALID_JSON,
      status: 400,
    });
    expect(toAppError({ type: 'entity.too.large' })).toMatchObject({
      code: ErrorCodes.PAYLOAD_TOO_LARGE,
      status: 413,
    });
  });

  it('hides unknown errors behind INTERNAL_ERROR and keeps the original as cause', () => {
    const original = new Error('connection string postgres://secret@db leaked');
    const appError = toAppError(original);
    expect(appError).toMatchObject({ code: ErrorCodes.INTERNAL_ERROR, status: 500 });
    expect(appError.message).not.toContain('secret');
    expect(appError.cause).toBe(original);
  });
});

describe('errorHandler', () => {
  it('sends the error envelope with the request ID', () => {
    const res = mockRes();
    const req = { id: 'req-12345678', log: { error: vi.fn() } };
    const error = new AppError({
      code: ErrorCodes.VALIDATION_ERROR,
      status: 400,
      message: 'Request validation failed',
      details: [{ path: 'email' }],
    });

    errorHandler(error, req, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: [{ path: 'email' }],
        requestId: 'req-12345678',
      },
    });
    expect(req.log.error).not.toHaveBeenCalled();
  });

  it('logs 5xx errors and never sends the stack or original message', () => {
    const res = mockRes();
    const req = { id: 'req-12345678', log: { error: vi.fn() } };

    errorHandler(new Error('boom: internal detail'), req, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(500);
    const body = JSON.stringify(res.json.mock.calls[0][0]);
    expect(body).not.toContain('internal detail');
    expect(body).not.toContain('at ');
    expect(req.log.error).toHaveBeenCalledOnce();
  });

  it('delegates to Express when headers were already sent', () => {
    const res = mockRes();
    res.headersSent = true;
    const next = vi.fn();
    const error = new Error('late');

    errorHandler(error, { id: 'x' }, res, next);

    expect(next).toHaveBeenCalledWith(error);
    expect(res.status).not.toHaveBeenCalled();
  });
});
