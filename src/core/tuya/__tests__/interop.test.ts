import { createConnection } from 'node:net';

import { describe, expect, it } from 'vitest';

import { mapFromDps, NEW_MAP, tuyaColor, tuyaOn, tuyaPower } from '../light';
import { TuyaKeyError, TuyaRefused, TuyaSession, TUYA_VERSIONS, type Link } from '../session';

/**
 * Contre la fausse lampe bâtie sur tinytuya (`tools/fake_tuya.py`), à lancer à la main :
 *   FAKE_TUYA=1 vitest run interop   avec les versions 3.3, 3.4 et 3.5 sur les ports 16633, 16634 et 16635.
 */
function connect(port: number): Promise<Link> {
  return new Promise((resolve, reject) => {
    const s = createConnection(port, '127.0.0.1');
    let got: Uint8Array[] = [];
    let wake = (): void => undefined;
    let closed = false;
    s.on('data', (d) => (got.push(new Uint8Array(d as Buffer)), wake()));
    s.on('close', () => ((closed = true), wake()));
    s.on('error', reject);
    s.on('connect', () =>
      resolve({
        send: async (b) => void s.write(b),
        read: async (ms) => {
          if (!got.length && !closed) await new Promise<void>((r) => ((wake = r), setTimeout(r, ms)));
          if (!got.length && closed) throw new Error('coupé');
          const all = Uint8Array.from(got.flatMap((g) => [...g]));
          got = [];
          return all;
        },
        close: () => s.destroy(),
      }),
    );
  });
}

describe.skipIf(!process.env.FAKE_TUYA).each(TUYA_VERSIONS)('lampe simulée %s', (version) => {
  const port = 16600 + Number(version.replace('.', ''));

  it('allume, colore, relit, éteint', async () => {
    const s = await TuyaSession.open(await connect(port), 'bf0000000000fake01', '0123456789abcdef', version);
    expect(await s.control(tuyaPower(NEW_MAP, true))).toBe(true);
    const dps = await s.query();
    expect(tuyaOn(NEW_MAP, dps)).toBe(true);
    expect(mapFromDps(dps!)).toEqual(NEW_MAP);
    expect(await s.control(tuyaColor(NEW_MAP, { r: 0, g: 0, b: 255 }, 50))).toBe(true);
    expect((await s.query())!['24']).toBe('00f003e801f4');
    expect(await s.control(tuyaPower(NEW_MAP, false))).toBe(true);
    expect(tuyaOn(NEW_MAP, await s.query())).toBe(false);
    await expect(s.control({ '99': true })).rejects.toThrow(TuyaRefused);
    s.close();
  });

  it.skipIf(version === '3.3')('reconnaît une clé périmée', async () => {
    await expect(TuyaSession.open(await connect(port), 'x', 'fedcba9876543210', version)).rejects.toThrow(TuyaKeyError);
  });
});
