import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Un ruban OpenBeken simulé : un script en route redessine les pixels, même « éteint ». */
const strip = { on: true, color: '0,0,0,0,0', script: true, autoexec: 'startDriver SM16703P\nSM16703P_Init 200 BRG\n' };
const lit = (): boolean => strip.script || (strip.on && !/^0(,0)*$/.test(strip.color));

vi.mock('../net', () => ({
  http: async (_ip: string, call: { method: string; path: string; body?: string }) => {
    const c = decodeURIComponent(call.path.split('cmnd=')[1] ?? '');
    if (call.path.includes('/api/lfs/autoexec.bat')) {
      if (call.method === 'POST') strip.autoexec = call.body ?? '';
      return strip.autoexec;
    }
    if (/^stopAllScripts/i.test(c)) strip.script = false;
    if (/^startScript/i.test(c)) strip.script = true;
    if (/^Power (ON|1)/i.test(c)) strip.on = true;
    if (/^Power (OFF|0)/i.test(c)) strip.on = false;
    const color = /^Color (?:#)?([0-9a-f]{6})/i.exec(c)?.[1] ?? /^Color (\d+,\d+,\d+)/i.exec(c)?.[1];
    if (color) strip.color = color.includes(',') ? color : (color.match(/../g) ?? []).map((x) => parseInt(x, 16)).join(',') + ',0,0';
    return { POWER: strip.on ? 'ON' : 'OFF', Color: strip.color };
  },
  tcp: vi.fn(),
  udpSend: vi.fn(),
  readEvents: vi.fn(),
  bytesToText: vi.fn(),
}));
vi.mock('../ble', () => ({ elkProfile: vi.fn(), sendBle: vi.fn(), sendBlePlan: vi.fn(), sendElk: vi.fn() }));
vi.mock('../../i18n', () => ({ t: (s: string) => s }));

const { driverOf } = await import('../drivers');
const target = (state?: object) => ({ key: 'k', family: 'openbeken', address: '1.2.3.4', rawName: 'obk', meta: { pixels: '200' }, state }) as never;

describe('ruban OpenBeken dont l’appli a oublié l’ambiance (réinstallée, autre téléphone)', () => {
  beforeEach(() => Object.assign(strip, { on: true, color: '0,0,0,0,0', script: true }));

  it('s’éteint vraiment, puis se rallume avec une vraie couleur', async () => {
    const t = target();
    await driverOf(t)!.power(t, false);
    expect(lit()).toBe(false);
    await driverOf(t)!.power(t, true);
    expect(lit()).toBe(true);
    expect(strip.color).toBe('255,255,255,0,0');
  });

  it('éteint pendant une ambiance, puis appli réinstallée : « allumer » ne laisse pas le ruban noir', async () => {
    Object.assign(strip, { on: false, script: false });
    await driverOf(target())!.power(target(), true);
    expect(lit()).toBe(true);
  });

  it('suit la luminosité au lieu de rester noir', async () => {
    const t = target();
    await driverOf(t)!.brightness!(t, 50);
    expect(strip.script).toBe(false);
    expect(strip.color).not.toMatch(/^0(,0)*$/);
  });

  it('garde la couleur choisie quand il n’est pas noir', async () => {
    Object.assign(strip, { color: '255,0,0,0,0', script: false });
    const t = target({ on: true });
    await driverOf(t)!.power(t, false);
    await driverOf(t)!.power(t, true);
    expect(strip.color).toBe('255,0,0,0,0');
  });
});
