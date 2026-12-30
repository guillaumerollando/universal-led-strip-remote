import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * L'appli ne doit jamais afficher « allumé » d'une lumière éteinte (2026-12-21, ruban de Guillaume). Chaque famille Wi-Fi est
 * jouée contre une lumière simulée : obéissante, têtue (elle répond mais ne change rien), débranchée, ou qui refuse l'ordre.
 */
const lamp = { on: false, mode: 'ok' as 'ok' | 'stubborn' | 'gone' | 'refuses' };
const TUYA_KEY = '0123456789abcdef';
const saved: Record<string, { key: string; state?: { on?: boolean } }> = {};
const gone = () => new Error('muette');
const set = (on: boolean | undefined): void => {
  if (on !== undefined && lamp.mode === 'ok') lamp.on = on;
};
const bytes = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

vi.mock('../net', () => ({
  noAnswer: gone,
  bytesToText: (b: number[]) => String.fromCharCode(...b),
  readEvents: vi.fn(),
  http: async (_ip: string, c: { method: string; path: string; body?: Record<string, unknown> }) => {
    if (lamp.mode === 'gone') throw gone();
    const p = decodeURIComponent(c.path);
    const no = lamp.mode === 'refuses';
    const onOff = (): string => (lamp.on ? 'ON' : 'OFF');
    if (p.startsWith('/cm')) {
      if (no) return { WARNING: 'Need user=<username>&password=<password>' };
      const m = /Power (On|Off)/i.exec(p);
      if (m) set(/on/i.test(m[1]));
      return p.includes('Status') ? { StatusSTS: { POWER1: onOff() } } : { POWER1: onOff() };
    }
    if (p.startsWith('/json')) return set(c.body?.on as boolean), c.method === 'GET' ? { on: lamp.on } : no ? { error: 9 } : { success: true };
    if (p.startsWith('/color')) return p.includes('turn=') && set(p.includes('turn=on')), { ison: lamp.on };
    if (p.startsWith('/rpc')) return p.includes('.Set') && set(p.includes('on=true')), { output: lamp.on };
    if (p.startsWith('/api/u/')) {
      if (c.method === 'GET') return { state: { on: lamp.on, reachable: true } };
      return set(c.body?.on as boolean), no ? [{ error: { type: 1 } }] : [{ success: {} }];
    }
    if (p.startsWith('/api/v1/')) return set((c.body?.on as { value: boolean })?.value), c.method === 'GET' ? { value: lamp.on } : null;
    if (p.startsWith('/elgato')) return set(c.body && (c.body.lights as { on: number }[])[0].on === 1), { lights: [{ on: lamp.on ? 1 : 0 }] };
    if (p.startsWith('/light')) return c.method === 'POST' && set(p.includes('turn_on')), { state: onOff() };
    if (p.startsWith('/xled')) {
      if (p.endsWith('login')) return { authentication_token: 'x', code: 1000 };
      if (p.endsWith('mode') && c.method === 'POST') return set(c.body?.mode !== 'off'), { code: no ? 1104 : 1000 };
      return { code: 1000, mode: lamp.on ? 'color' : 'off' };
    }
    throw new Error(`chemin inconnu ${p}`);
  },
  tcp: async (_ip: string, port: number, payload: number[] | string) => {
    if (lamp.mode === 'gone') throw gone();
    if (port === 5577) {
      const b = payload as number[];
      if (b[0] === 0x71) return set(b[1] === 0x23), [];
      const r = [0x81, 0x33, lamp.on ? 0x23 : 0x24, 0x61, 0, 0, 255, 0, 0, 0, 0, 0, 0];
      return [...r, r.reduce((x, y) => x + y, 0) & 0xff];
    }
    if (port === 9999) {
      const { kasaDecrypt, kasaTcpFrame } = await import('../../core/protocols/kasa');
      const ask = kasaDecrypt((payload as number[]).slice(4));
      const m = /"on_off":([01])/.exec(ask);
      if (m) set(m[1] === '1');
      return kasaTcpFrame(`{"x":{"on_off":${lamp.on ? 1 : 0},"err_code":${lamp.mode === 'refuses' ? -3 : 0}}}`);
    }
    const j = JSON.parse(String(payload)) as { method: string; params: unknown[] };
    if (lamp.mode === 'refuses') return bytes('{"id":1,"error":{"code":-1}}\r\n');
    if (j.method === 'get_prop') return bytes(`{"id":1,"result":["${lamp.on ? 'on' : 'off'}"]}\r\n`);
    return set(j.params[0] === 'on'), bytes('{"id":1,"result":["ok"]}\r\n');
  },
  // Lampe Tuya 3.3 : accusé de réception (ou refus), annonce de ce qui a changé, et lecture de l'état.
  tcpLink: async () => {
    if (lamp.mode === 'gone') throw gone();
    const { ecb } = await import('@noble/ciphers/aes.js');
    const { ascii, concat, fromUtf8, utf8 } = await import('../../core/tuya/bytes');
    const { pack55AA, unpackFrame } = await import('../../core/tuya/local');
    const key = ecb(ascii(TUYA_KEY));
    let out: Uint8Array = new Uint8Array(0);
    const reply = (cmd: number, code: number, json?: object): void => {
      out = concat(out, pack55AA(1, cmd, concat(new Uint8Array([0, 0, 0, code]), json ? key.encrypt(utf8(JSON.stringify(json))) : new Uint8Array(0))));
    };
    return {
      send: async (b: Uint8Array) => {
        if (lamp.mode === 'gone') throw gone();
        const { cmd, payload } = unpackFrame(b, undefined, { hasRetcode: false });
        if (cmd === 10) return reply(10, 0, { dps: { '20': lamp.on } });
        if (lamp.mode === 'refuses') return reply(7, 1);
        const { dps } = JSON.parse(fromUtf8(key.decrypt(payload.slice(15)))) as { dps: Record<string, boolean> };
        set(dps['20']);
        reply(7, 0);
        reply(8, 0, { dps: { '20': lamp.on } });
      },
      read: async () => {
        const all = out;
        out = new Uint8Array(0);
        return all;
      },
      close: () => undefined,
    };
  },
  udpAsk: async (_ip: string, port: number, payloads: (number[] | string)[], read: (b: Uint8Array) => unknown) => {
    if (lamp.mode === 'gone') throw gone();
    const { lifxFrame, LIFX_TYPE } = await import('../../core/protocols/udp');
    const replies: number[][] = [];
    for (const p of payloads) {
      if (port === 56700) {
        const type = (p as number[])[32];
        if (type === LIFX_TYPE.SetLightPower) set((p as number[])[36] > 0), replies.push(lifxFrame(LIFX_TYPE.Acknowledgement, [], [1]));
        else replies.push(lifxFrame(LIFX_TYPE.StateLightPower, lamp.on ? [255, 255] : [0, 0], [1]));
        continue;
      }
      const j = JSON.parse(String(p)) as { method?: string; params?: { state?: boolean }; msg?: { cmd: string; data: { value: number } } };
      if (j.msg?.cmd === 'turn') set(j.msg.data.value === 1);
      else if (j.msg) replies.push(bytes(JSON.stringify({ msg: { cmd: 'devStatus', data: { onOff: lamp.on ? 1 : 0 } } })));
      else if (lamp.mode === 'refuses') replies.push(bytes('{"method":"setPilot","env":"pro","error":{"code":-32600}}'));
      else if (j.method === 'setPilot') set(j.params?.state), replies.push(bytes('{"method":"setPilot","result":{"success":true}}'));
      else replies.push(bytes(`{"method":"getPilot","result":{"state":${lamp.on}}}`));
    }
    for (const r of replies) {
      const v = read(new Uint8Array(r));
      if (v !== undefined) return v;
    }
    throw gone();
  },
}));
vi.mock('../ble', () => ({ elkProfile: vi.fn(), sendBle: vi.fn(), sendBlePlan: vi.fn(), sendElk: vi.fn() }));
vi.mock('../ir', () => ({ sendIrKey: vi.fn() }));
vi.mock('../review', () => ({ noteLightUsed: () => undefined }));
vi.mock('../../i18n', () => ({ t: (s: string) => s }));
vi.mock('../store', () => ({
  getDevice: (k: string) => saved[k],
  rememberState: async (k: string, p: object) => void (saved[k] = { ...saved[k], state: { ...saved[k].state, ...p } }),
  updateDevice: vi.fn(),
}));

const { refreshStates, setPower } = await import('../control');
const META: Record<string, Record<string, string>> = { hue: { user: 'u', light: '1' }, nanoleaf: { token: 'x' }, esphome: { light: 'salon' }, lifx: { mac: '010203040506' }, tuya: { localKey: TUYA_KEY } };
const light = (family: string, on: boolean) => (saved.k = { key: 'k', family, address: '1.2.3.4', rawName: 'x', transport: 'wifi', meta: META[family] ?? {}, state: { on } } as never) as never;
const ALL = ['wled', 'tasmota', 'openbeken', 'shelly', 'hue', 'nanoleaf', 'elgato', 'esphome', 'twinkly', 'yeelight', 'magichome-wifi', 'kasa', 'govee-lan', 'wiz', 'lifx', 'tuya'];

describe.each(ALL)('%s : l’appli dit la vérité', (family) => {
  beforeEach(() => Object.assign(lamp, { on: false, mode: 'ok' }));

  it('allumée puis éteinte pour de vrai', async () => {
    await setPower(light(family, false), true);
    expect([lamp.on, saved.k.state?.on]).toEqual([true, true]);
    await setPower(saved.k as never, false);
    expect([lamp.on, saved.k.state?.on]).toEqual([false, false]);
  });

  it.each(['stubborn', 'gone', 'refuses'] as const)('%s : jamais « allumé »', async (mode) => {
    lamp.mode = mode;
    // Sans refus propre à cette famille, la lumière simulée se contente de ne rien faire.
    await expect(setPower(light(family, false), true)).rejects.toThrow();
    expect(saved.k.state?.on).toBe(false);
  });

  it('à l’ouverture, suit une lumière éteinte ou allumée ailleurs ; muette, garde son état', async () => {
    await refreshStates([light(family, true)]);
    expect(saved.k.state?.on).toBe(false);
    lamp.on = true;
    await refreshStates([light(family, false)]);
    expect(saved.k.state?.on).toBe(true);
    lamp.mode = 'gone';
    await refreshStates([light(family, false)]);
    expect(saved.k.state?.on).toBe(false);
  });
});

it('chaque lumière Wi-Fi pilotée est dans ce test', async () => {
  const { readFileSync } = await import('node:fs');
  const table = readFileSync(new URL('../drivers.ts', import.meta.url), 'utf8').split('const DRIVERS')[1].split('};')[0];
  const wifi = table.slice(table.indexOf("  'magichome-wifi'")).match(/^ {2}'?([\w-]+)'?[,:]/gm)!.map((l) => l.replace(/[^\w-]/g, ''));
  expect(wifi.sort()).toEqual([...ALL].sort());
});
