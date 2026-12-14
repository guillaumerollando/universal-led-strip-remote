import { describe, expect, it } from 'vitest';
import { fromKasa, fromWiz } from '../discover';
import { productName, lightKind } from '../describe';
import { KASA_PROBE, kasaColor, kasaDecrypt, kasaEncrypt, kasaPower, kasaTcpFrame, parseKasaReply } from '../protocols/kasa';
import { parseWizReply, wizBrightness, wizColor, wizPower } from '../protocols/wiz';
import { parseTwinklyReply, twinklyBrightness, twinklyMode } from '../protocols/twinkly';

describe('WiZ', () => {
  it('lit la réponse à la découverte et le nom du module', () => {
    expect(parseWizReply('{"method":"registration","env":"pro","result":{"mac":"a8bb50aabbcc","success":true}}')).toEqual({ mac: 'A8BB50AABBCC', moduleName: undefined, signed: true });
    expect(parseWizReply('{"method":"getSystemConfig","result":{"mac":"a8bb50aabbcc","moduleName":"ESP25_SHORGB_01"}}')?.moduleName).toBe('ESP25_SHORGB_01');
    expect(parseWizReply('{"method":"setPilot","result":{"success":true}}')).toBeNull();
    expect(parseWizReply('pas du json')).toBeNull();
  });
  it('fabrique les commandes setPilot (luminosité ≥ 10 %)', () => {
    expect(JSON.parse(wizPower(false))).toEqual({ method: 'setPilot', params: { state: false } });
    expect(JSON.parse(wizColor({ r: 255, g: 0, b: 10 }, 50)).params).toEqual({ state: true, r: 255, g: 0, b: 10, dimming: 50 });
    expect(JSON.parse(wizBrightness(2)).params.dimming).toBe(10);
  });
  it('reconnaît un ruban WiZ', () => {
    const d = fromWiz('A8BB50AABBCC', '192.168.1.5', 'ESP25_SHORGB_01');
    expect(lightKind(d)).toBe('strip');
    expect(productName(d)).toBe('WiZ');
  });
});

describe('Kasa', () => {
  it('chiffre comme python-kasa (clé 171 roulante)', () => {
    const hex = kasaEncrypt(KASA_PROBE).slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join(' ');
    expect(hex).toBe('d0 f2 81 f8 8b ff 9a f7');
    expect(kasaDecrypt(kasaEncrypt('{"a":"é"}'))).toBe('{"a":"é"}');
    expect(kasaTcpFrame('ab').slice(0, 4)).toEqual([0, 0, 0, 2]);
  });
  it('ne garde que les lumières', () => {
    const strip = kasaEncrypt(JSON.stringify({ system: { get_sysinfo: { alias: 'Salon', model: 'KL430(US)', mic_type: 'IOT.SMARTBULB', is_color: 1, light_state: {}, deviceId: 'ABC123' } } }));
    const plug = kasaEncrypt(JSON.stringify({ system: { get_sysinfo: { alias: 'Prise', model: 'HS100(EU)', type: 'IOT.SMARTPLUGSWITCH', deviceId: 'P1' } } }));
    const info = parseKasaReply(strip);
    expect(info).toEqual({ id: 'ABC123', alias: 'Salon', model: 'KL430', strip: true, color: true });
    expect(parseKasaReply(plug)).toBeNull();
    expect(productName(fromKasa(info!, '10.0.0.2'))).toBe('TP-Link Kasa KL430');
  });
  it('parle au bon service selon ruban ou ampoule', () => {
    expect(JSON.parse(kasaPower(true, true))).toEqual({ 'smartlife.iot.lightStrip': { set_light_state: { on_off: 1 } } });
    expect(Object.keys(JSON.parse(kasaColor(false, { r: 255, g: 0, b: 0 })))).toEqual(['smartlife.iot.smartbulb.lightingservice']);
  });
});

describe('Twinkly', () => {
  it('lit la réponse à la découverte (IP à l’envers, « OK », nom)', () => {
    const bytes = [5, 1, 168, 192, 0x4f, 0x4b, ...Array.from('Twinkly_ABC123', (c) => c.charCodeAt(0)), 0];
    expect(parseTwinklyReply(bytes)).toEqual({ ip: '192.168.1.5', name: 'Twinkly_ABC123' });
    expect(parseTwinklyReply([1, 2, 3])).toBeNull();
  });
  it('passe le jeton et l’URL de la bonne version d’API', () => {
    expect(twinklyMode(2, 'tok', 'off')).toMatchObject({ path: '/xled/v2/application/mode', body: { mode: 'off' }, headers: { 'X-Auth-Token': 'tok' } });
    expect(twinklyMode(1, 'tok', 'color').path).toBe('/xled/v1/led/mode');
    expect(twinklyBrightness(1, 'tok', 50).body).toEqual({ type: 'A', value: 50 });
  });
});
