import { describe, expect, it } from 'vitest';
import { ELK_NEW_CHIP_SERVICE, elkBrightness, elkBrightnessFrames, elkColor, elkColorFrames, elkEffect, elkEffects, elkInit, elkPower, elkPowerFrames, elkSpeed, resolveElk } from '../elk';
import { elkModel, identifyBle, parseGoveeReply, parseMagicHomeReply, tuyaFromBroadcast } from '../identify';

const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, '0')).join('');

describe('identification Bluetooth', () => {
  it('reconnaît les deux bandeaux de Guillaume', () => {
    const melk = identifyBle({ id: 'BE:16:92:00:CA:92', name: 'MELK-OA21   92', rssi: -87 });
    expect(melk).toMatchObject({ family: 'elk-bledom', confidence: 'sure', model: 'melk', rawName: 'MELK-OA21   92' });
    const elk = identifyBle({ id: 'BE:60:B0:00:5F:37', name: 'ELK-BLEDOB' });
    expect(elk).toMatchObject({ family: 'elk-bledom', model: 'bledob', key: 'ble:BE:60:B0:00:5F:37' });
  });

  it.each([
    ['Triones-FFFF0012AB', 'triones'],
    ['QHM-1A2B', 'triones'],
    ['LEDnetWF02001D0C', 'zengge-ble'],
    ['SP110E', 'sp110e'],
    ['BJ_LED_M', 'mohuan'],
    ['ihoment_H6159_1A2B', 'govee'],
  ])('%s → %s', (name, family) => {
    expect(identifyBle({ id: 'x', name })?.family).toBe(family);
  });

  it('reconnaît les Raingel / VC-BLELIGHT au service AF30, au fabricant 0x5958 ou au nom', () => {
    const af30 = '0000af30-0000-1000-8000-00805f9b34fb';
    expect(identifyBle({ id: 'x', name: 'Light_A1B2', serviceUUIDs: [af30] })).toMatchObject({ family: 'raingel', rawName: 'Light_A1B2' });
    expect(identifyBle({ id: 'x', name: null, manufacturer: [0x58, 0x59, 0x10, 0x02] })).toMatchObject({ family: 'raingel', rawName: 'Raingel' });
    expect(identifyBle({ id: 'x', name: 'VC-BLELIGHT' })).toMatchObject({ family: 'raingel' });
    expect(identifyBle({ id: 'x', name: 'TONOR', serviceUUIDs: ['AF30'] })).toMatchObject({ family: 'raingel' });
  });

  it('reconnaît Daybetter (service C031) et Hello Fairy (nom, ou service sans nom)', () => {
    expect(identifyBle({ id: 'x', name: 'P075', serviceUUIDs: ['0000c031-0000-1000-8000-00805f9b34fb'] })).toMatchObject({ family: 'daybetter', confidence: 'sure' });
    expect(identifyBle({ id: 'x', name: 'Hello Fairy-1A2B' })).toMatchObject({ family: 'hello-fairy', confidence: 'sure' });
    const fairy = '49535343-fe7d-4ae5-8fa9-9fafd205e455';
    expect(identifyBle({ id: 'x', name: null, serviceUUIDs: [fairy] })).toMatchObject({ family: 'hello-fairy', confidence: 'probable' });
    expect(identifyBle({ id: 'x', name: 'Balance', serviceUUIDs: [fairy] })).toBeNull();
  });

  it('reconnaît sans nom les LEDDMX (service FFB0) et les Zengge récents (fabricant 0x5Axx)', () => {
    const ffb0 = '0000ffb0-0000-1000-8000-00805f9b34fb';
    expect(identifyBle({ id: 'x', name: null, serviceUUIDs: [ffb0] })).toMatchObject({ family: 'elk-bledom', model: 'xrocker', confidence: 'probable' });
    expect(identifyBle({ id: 'x', name: null, manufacturer: [0x02, 0x5a, 0x01] })).toMatchObject({ family: 'zengge-ble', confidence: 'probable' });
    // Un autre fabricant (Apple) ou un appareil qui a un nom inconnu : toujours ignorés.
    expect(identifyBle({ id: 'x', name: null, manufacturer: [0x4c, 0x00, 0x10] })).toBeNull();
    expect(identifyBle({ id: 'x', name: 'MX Master', serviceUUIDs: [ffb0] })).toBeNull();
  });

  it('ignore ce qui n’est pas un contrôleur LED', () => {
    expect(identifyBle({ id: 'x', name: 'MX Master' })).toBeNull();
    expect(identifyBle({ id: 'x', name: 'Bouygtel4K' })).toBeNull();
    expect(identifyBle({ id: 'x', name: null })).toBeNull();
  });
});

describe('identification Wi-Fi', () => {
  it('lit une réponse Magic Home', () => {
    expect(parseMagicHomeReply('192.168.1.20,ACCF23A1B2C3,AK001-ZJ2101', '192.168.1.20')).toMatchObject({
      family: 'magichome-wifi',
      key: 'wifi:ACCF23A1B2C3',
      address: '192.168.1.20',
      model: 'AK001-ZJ2101',
    });
    expect(parseMagicHomeReply('HF-A11ASSISTHREAD', '192.168.1.44')).toBeNull();
    expect(parseMagicHomeReply('n’importe quoi', '192.168.1.3')).toBeNull();
  });

  it('lit une réponse Govee', () => {
    const text = JSON.stringify({ msg: { cmd: 'scan', data: { ip: '192.168.1.30', device: '1F:80:C5:32', sku: 'H6159' } } });
    expect(parseGoveeReply(text, '192.168.1.30')).toMatchObject({ family: 'govee-lan', rawName: 'Govee H6159' });
    expect(parseGoveeReply('{', '1.2.3.4')).toBeNull();
  });

  it('range un paquet Tuya illisible sous son IP, et un lisible sous son identifiant', () => {
    expect(tuyaFromBroadcast('192.168.1.40')).toMatchObject({ family: 'tuya', key: 'wifi:192.168.1.40' });
    expect(tuyaFromBroadcast('192.168.1.40', { gwId: 'bf78', ip: '192.168.1.78', version: '3.4' })).toMatchObject({
      key: 'tuya:bf78',
      address: '192.168.1.78',
      model: '3.4',
      tuyaId: 'bf78',
    });
  });
});

describe('protocole ELK', () => {
  it('reprend les trames validées sur le MELK-OA21', () => {
    // La seconde trame éteint le ruban : on le rallume aussitôt.
    expect(elkInit('melk').map(hex)).toEqual(['7e0783', '7e0404', '7e0404f00001ff00ef']);
    expect(hex(elkPower('melk', true))).toBe('7e0404f00001ff00ef');
    expect(hex(elkPower('melk', false))).toBe('7e0404000000ff00ef');
    expect(hex(elkPower('elk', true))).toBe('7e0004f00001ff00ef');
    expect(hex(elkPower('bledob', true))).toBe('7e0704ff00010201ef');
  });

  it('encode effets et vitesse selon la variante', () => {
    expect(hex(elkEffect('melk', 61))).toBe('7e05033d06ffff00ef');
    expect(hex(elkEffect('elk', 0x88))).toBe('7e00038803000000ef');
    expect(hex(elkSpeed('melk', 150))).toBe('7e040264ffffff00ef');
    expect(elkEffects('melk').length).toBeGreaterThan(4);
  });

  it('borne les couleurs', () => {
    expect(hex(elkColor('elk', { r: 300, g: -4, b: 127.6 }))).toBe('7e000503ff008000ef');
  });
});

describe('ELK-BLEDOM : deux jeux de trames', () => {
  it('envoie aussi la variante « nouvelle puce » (elkbledom #111) pour un ELK-BLEDOM', () => {
    expect(elkPowerFrames('elk', true).map(hex)).toEqual(['7e0004f00001ff00ef', '7e0404f00001ff00ef']);
    expect(elkPowerFrames('elk', false).map(hex)).toEqual(['7e0004000000ff00ef', '7e0404000000ff00ef']);
    expect(elkColorFrames('elk', { r: 255, g: 0, b: 128 }).map(hex)).toEqual(['7e000503ff008000ef', '7e070503ff00800aef']);
    expect(elkBrightnessFrames('elk', 50).map(hex)).toEqual(['7e00013200000000ef', '7e04013201ff0201ef']);
  });
  it('ne change rien pour MELK et BLEDOB', () => {
    expect(elkPowerFrames('melk', true).map(hex)).toEqual(['7e0404f00001ff00ef']);
    expect(elkColorFrames('bledob', { r: 1, g: 2, b: 3 })).toHaveLength(1);
    expect(elkBrightnessFrames('melk', 10)).toHaveLength(1);
  });
});

describe('variantes ELK (models.json d’elkbledom)', () => {
  it('choisit la variante d’après le nom, du plus précis au plus vague', () => {
    expect(elkModel('MELK-OA21   92')).toBe('melk');
    expect(elkModel('MELK-OF21')).toBe('melk-of21');
    expect(elkModel('MELK-OG10W')).toBe('melk-og10');
    expect(elkModel('MELK-OC10')).toBe('melk-ox');
    expect(elkModel('ELK-BLEDDM')).toBe('bleddm');
    expect(elkModel('ELK-BULB2')).toBe('bulb2');
    expect(elkModel('ELK-BULB')).toBe('bulb');
    expect(elkModel('ELK-BTCW')).toBe('btcw');
    expect(elkModel('KS03-12AB')).toBe('ks03');
    expect(elkModel('JACKYLED')).toBe('jacky');
    expect(elkModel('LEDDMX-00-1234')).toBe('xrocker');
    expect(elkModel('ELK-BLEDOM   ')).toBe('elk');
  });

  it('reconnaît la nouvelle puce ELK-BLEDOM à son service de mise à jour', () => {
    expect(resolveElk('elk', new Set([ELK_NEW_CHIP_SERVICE]))).toBe('elk13');
    expect(resolveElk('elk', new Set())).toBe('elk');
    expect(resolveElk('melk', new Set([ELK_NEW_CHIP_SERVICE]))).toBe('melk');
    expect(elkPowerFrames('elk13', true).map(hex)).toEqual(['7e0404f00001ff00ef']);
    expect(hex(elkEffect('elk13', 0x88))).toBe('7e07038803ffff00ef');
  });

  it('reprend les trames sourcées des autres variantes', () => {
    expect(hex(elkColor('bledob', { r: 1, g: 2, b: 3 }))).toBe('7e0705030102030aef');
    expect(hex(elkEffect('bledob', 0x88))).toBe('7e07038803ffff00ef');
    expect(hex(elkBrightness('bleddm', 50))).toBe('7e040132ff00ff00ef');
    expect(hex(elkPower('bulb2', false))).toBe('7e00040100000000ef');
    expect(hex(elkPower('melk-og10', true))).toBe('7e0704ff00010201ef');
    expect(hex(elkPower('melk-og10', false))).toBe('7e07040000000200ef');
    expect(elkInit('melk-of21')).toHaveLength(2);
    expect(hex(elkColor('jacky', { r: 1, g: 2, b: 3 }))).toBe('7e07050301030200ef');
    expect(elkColorFrames('xrocker', { r: 1, g: 2, b: 3 }).map(hex)).toEqual(['7bff0503010203ffbf', '7bff0701020300ffbf']);
    expect(elkColorFrames('btcw', { r: 1, g: 2, b: 3 })).toEqual([]);
    expect(elkEffects('melk-ox').map((e) => e.code)).toContain(16);
    expect(elkPowerFrames('ledble', true).map(hex)).toEqual(['7e00040100000000ef', '7eff0401ffffffffef']);
  });
});

describe('reconnaissance par nom et par données', () => {
  const adv = (name: string | null, extra: object = {}) => identifyBle({ id: 'AA', name, ...extra });
  it('sépare SP110E, SP107E et BanlanX', () => {
    expect(adv('SP110E')?.family).toBe('sp110e');
    expect(adv('SP107E')?.family).toBe('sp107e');
    expect(adv('SP621E')?.family).toBe('banlanx');
    expect(adv('SP601E')).toBeNull();
  });
  it('reconnaît un BanlanX renommé à ses données de fabricant', () => {
    expect(adv('Salon', { manufacturer: [0x53, 0x50, 0x0d, 0x00] })).toMatchObject({ family: 'banlanx', model: 'v2' });
    expect(adv(null, { manufacturer: [0x53, 0x50, 0x09, 0x00] })).toMatchObject({ family: 'banlanx', model: 'v3' });
  });
  it('reconnaît une lampe Govee sans nom', () => {
    expect(adv(null, { serviceUUIDs: ['00010203-0405-0607-0809-0a0b0c0d2b11'] })?.family).toBe('govee');
  });
  it('ajoute les préfixes manquants', () => {
    expect(adv('KS03~A1B2')?.family).toBe('keepsmile');
    expect(adv('KS03-A1B2')?.family).toBe('elk-bledom');
    expect(adv('LEDBLE-01-9201')?.family).toBe('zengge-ble');
    expect(adv('IOTWF123')?.family).toBe('zengge-ble');
    expect(adv('LD-0003')?.family).toBe('triones');
    expect(adv('MOONSIDE-S1')?.family).toBe('nus-led');
    expect(adv('XSL-0001')?.family).toBe('elk-bledom');
  });
});
