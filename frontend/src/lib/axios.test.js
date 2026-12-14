import { describe, expect, it } from 'vitest';
import { api, getErrorCode } from './axios';

describe('api client', () => {
  it('targets the versioned API and sends cookies', () => {
    expect(api.defaults.baseURL).toBe('/api/v1');
    expect(api.defaults.withCredentials).toBe(true);
  });
});

describe('getErrorCode', () => {
  it('reads the code from the API error envelope', () => {
    const error = { response: { status: 409, data: { error: { code: 'SEAT_UNAVAILABLE' } } } };
    expect(getErrorCode(error)).toBe('SEAT_UNAVAILABLE');
  });

  it('distinguishes timeouts, network failures and unknown errors', () => {
    expect(getErrorCode({ code: 'ECONNABORTED', request: {} })).toBe('TIMEOUT');
    expect(getErrorCode({ request: {} })).toBe('NETWORK_ERROR');
    expect(getErrorCode(new Error('x'))).toBe('UNKNOWN_ERROR');
  });
});
