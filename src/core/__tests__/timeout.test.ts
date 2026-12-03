import { describe, expect, it } from 'vitest';

import { withTimeout } from '../timeout';

describe('délai maximal', () => {
  it('rend le résultat ou l’erreur arrivés à temps', async () => {
    await expect(withTimeout(Promise.resolve(1), 50)).resolves.toBe(1);
    await expect(withTimeout(Promise.reject(new Error('non')), 50)).rejects.toThrow('non');
  });
  it('rejette une opération qui ne répond jamais', async () => {
    await expect(withTimeout(new Promise(() => undefined), 10)).rejects.toThrow('timeout');
  });
});
