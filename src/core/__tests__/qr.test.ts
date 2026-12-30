import { describe, expect, it } from 'vitest';

import { qrPath } from '../qr';

describe('QR code', () => {
  it('dessine un carré de modules avec ses trois repères', () => {
    const { path, side } = qrPath('tuyaSmart--qrLogin?token=abcdefghijklmnopqrstuvwxyz012345');
    // Taille d'un QR code : 21 modules, puis 4 de plus par version.
    expect((side - 21) % 4).toBe(0);
    for (const [x, y] of [[0, 0], [side - 7, 0], [0, side - 7]]) {
      expect(path).toContain(`M${x} ${y}h1v1h-1z`);
      expect(path).not.toContain(`M${x + 1} ${y + 1}h1v1h-1z`);
    }
  });
});
