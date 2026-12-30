import { describe, expect, it, vi } from 'vitest';
import { checkLimits } from './limits.js';

const limiter = (...waits: number[]) => {
  const hit = vi.fn().mockResolvedValue(0);
  waits.forEach((wait) => hit.mockResolvedValueOnce(wait));
  return { hit };
};

describe('checkLimits', () => {
  it('ignores paths without a limit', async () => {
    const { hit } = limiter();
    await checkLimits({ hit }, '/get-session', '1.2.3.4', undefined);
    expect(hit).not.toHaveBeenCalled();
  });

  it('counts an email address the same way however it is typed', async () => {
    const { hit } = limiter();
    await checkLimits({ hit }, '/sign-in/email', '1.2.3.4', ' Ann@Example.com ');
    expect(hit).toHaveBeenLastCalledWith(expect.anything(), 'ann@example.com');
  });

  it('says how long to wait', async () => {
    await expect(
      checkLimits(limiter(0, 61), '/sign-in/email', '1.2.3.4', 'ann@example.com'),
    ).rejects.toMatchObject({
      statusCode: 429,
      body: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many tries. Try again in 2 minutes.',
        data: { retryAfterSeconds: 61 },
      },
    });
  });
});
