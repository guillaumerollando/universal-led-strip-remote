import { describe, expect, it } from 'vitest';

import { decryptData, encryptData, qrText, requestKeys, signRequest, tuyaCloud, TuyaCloudError } from '../cloud';

/** Valeurs produites par le SDK officiel (tuya-device-sharing-sdk, customerapi.py) avec les mêmes entrées. */
const RID = '11111111-2222-4333-8444-555555555555';
const REF = {
  hashKey: '76eeadffec85ec3d33f1d6ae06ffdd23',
  secret: '3ba6a52dd7987eeb',
  query: 'QUJDREVGR0hKS01Oo1gGoJq5vduMe+OvOS9SXK3li+pMQPioqmryX/GGQw==',
  sign: '3239bc082a655e8232f42a621dd53b1bb2102f7fb786c3a6b134e1d2387a94a9',
};

describe('signature identique au SDK officiel', () => {
  it('clés, chiffrement et signature', () => {
    expect(requestKeys(RID, 'refresh-token-test')).toEqual({ hashKey: REF.hashKey, secret: REF.secret });
    expect(encryptData('{"homeId":"42"}', REF.secret, 'ABCDEFGHJKMN')).toBe(REF.query);
    const headers = { 'X-appKey': 'APP', 'X-requestId': RID, 'X-sid': '', 'X-time': '1700000000000', 'X-token': 'access-token-test' };
    expect(signRequest(REF.hashKey, headers, REF.query)).toBe(REF.sign);
  });
});

describe('relier Smart Life', () => {
  const ok = (body: unknown) => ({ ok: true, json: async () => body });
  const LOGIN = { endpoint: 'https://eu.example', accessToken: 'a', refreshToken: 'r', terminalId: 'x' };

  it('demande le QR code et reconnaît un code faux', async () => {
    const urls: string[] = [];
    const good = tuyaCloud('id', 'schema', async (url) => (urls.push(url), ok({ success: true, result: { qrcode: 'T0' } })));
    expect(qrText(await good.askQr('ab 1'))).toBe('tuyaSmart--qrLogin?token=T0');
    expect(urls[0]).toContain('clientid=id&usercode=ab%201&schema=schema');
    const bad = tuyaCloud('id', 'schema', async () => ok({ success: false, code: 'USERCODE_INCORRECT' }));
    await expect(bad.askQr('x')).rejects.toEqual(new TuyaCloudError('USERCODE_INCORRECT'));
  });

  it('attend que le QR code soit accepté', async () => {
    const result = { access_token: 'a', refresh_token: 'r', terminal_id: 'x', endpoint: 'https://eu.example/' };
    expect(await tuyaCloud('id', 's', async () => ok({ success: false })).login('T', 'u')).toBeNull();
    expect(await tuyaCloud('id', 's', async () => ok({ success: true, result })).login('T', 'u')).toEqual(LOGIN);
  });

  it('ne garde que les lumières reliées directement au Wi-Fi', async () => {
    const answers: Record<string, unknown> = {
      '/v1.0/m/life/users/homes': [{ ownerId: 42, name: 'Maison' }],
      '/v1.0/m/life/ha/home/devices': [
        { id: 'lampe', name: 'Salon', local_key: '0123456789abcdef', category: 'dj', product_name: 'Bulb', sub: false },
        { id: 'prise', name: 'Prise', local_key: '0123456789abcdef', category: 'cz', sub: false },
        { id: 'zigbee', name: 'Zigbee', local_key: '0123456789abcdef', category: 'dj', sub: true },
      ],
      '/v1.1/m/life/lampe/specifications': { functions: [{ code: 'bright_value_v2', values: '{"min":10,"max":1000}' }] },
      '/v1.0/m/life/devices/lampe/status': { dpStatusRelationDTOS: [{ dpId: 20, statusCode: 'switch_led' }, { dpId: 22, statusCode: 'bright_value_v2' }] },
      '/v1.1/m/life/prise/specifications': { functions: [] },
      '/v1.0/m/life/devices/prise/status': { dpStatusRelationDTOS: [{ dpId: 1, statusCode: 'switch_1' }] },
    };
    // Le faux serveur vérifie la question et chiffre sa réponse comme le vrai.
    const api = tuyaCloud('id', 's', async (url, init) => {
      const u = new URL(url);
      const { secret } = requestKeys(init.headers!['X-requestId'], 'r');
      if (u.pathname.endsWith('/devices')) expect(JSON.parse(decryptSent(u.searchParams.get('encdata')!, secret))).toEqual({ homeId: '42' });
      return ok({ success: true, result: joined(JSON.stringify(answers[u.pathname]), secret) });
    });
    const got = await api.lights(LOGIN);
    expect(got.lights).toEqual([{ id: 'lampe', name: 'Salon', key: '0123456789abcdef', product: 'Bulb', category: 'dj', map: { power: '20', bright: ['22', 10, 1000] } }]);
    expect(got.others.sort()).toEqual(['prise', 'zigbee']);
  });
});

/** Envoi : nonce et contenu encodés à part ; réponse : d'un seul bloc. */
const joined = (text: string, secret: string): string => {
  const sent = encryptData(text, secret);
  return btoa(atob(sent.slice(0, 16)) + atob(sent.slice(16)));
};
const decryptSent = (data: string, secret: string): string => decryptData(btoa(atob(data.slice(0, 16)) + atob(data.slice(16))), secret);
