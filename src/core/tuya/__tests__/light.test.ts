import { describe, expect, it } from 'vitest';

import { mapFromAccount, mapFromDps, NEW_MAP, OLD_MAP, readMap, tuyaBrightness, tuyaColor, tuyaOn, tuyaPower, tuyaWhite } from '../light';

const RED = { r: 255, g: 0, b: 0 };

describe('réglages d’une lumière Tuya', () => {
  it('lit la correspondance du compte, bornes comprises', () => {
    const relations = [
      { dpId: 20, statusCode: 'switch_led' },
      { dpId: 21, statusCode: 'work_mode' },
      { dpId: 22, statusCode: 'bright_value_v2' },
      { dpId: 23, statusCode: 'temp_value_v2' },
      { dpId: 24, statusCode: 'colour_data_v2' },
    ];
    expect(mapFromAccount([{ code: 'bright_value_v2', values: '{"min":10,"max":1000}' }], relations)).toEqual(NEW_MAP);
    const old = relations.map((r, i) => ({ dpId: i + 1, statusCode: r.statusCode.replace('_v2', '') }));
    expect(mapFromAccount([], old)).toEqual(OLD_MAP);
    expect(mapFromAccount([], [{ dpId: 1, statusCode: 'switch_1' }])).toBeUndefined();
  });

  it('la devine sinon sur la lampe, sans confondre avec une prise', () => {
    expect(mapFromDps({ '20': true, '21': 'white', '22': 500 })).toEqual({ power: '20', mode: '21', bright: ['22', 10, 1000] });
    expect(mapFromDps({ '1': false, '2': 'colour', '3': 80, '5': 'ff00000000ffff' })).toEqual({ power: '1', mode: '2', bright: ['3', 25, 255], color: ['5', 'rgb8'] });
    expect(mapFromDps({ '1': true, '9': 0 })).toBeUndefined();
  });

  it('allume, colore, varie', () => {
    expect(tuyaPower(NEW_MAP, false)).toEqual({ '20': false });
    expect(tuyaColor(NEW_MAP, RED)).toEqual({ '20': true, '21': 'colour', '24': '000003e803e8' });
    expect(tuyaColor(OLD_MAP, RED, 50)).toEqual({ '1': true, '2': 'colour', '5': '8000000000ff80' });
    expect(tuyaWhite(NEW_MAP, 2700)).toEqual({ '20': true, '21': 'white', '22': 1000, '23': 0 });
    expect(tuyaWhite(NEW_MAP, 6500, 1)).toEqual({ '20': true, '21': 'white', '22': 10, '23': 1000 });
    expect(tuyaBrightness(NEW_MAP, 50, RED)).toEqual({ '20': true, '21': 'colour', '24': '000003e801f4' });
    expect(tuyaBrightness(NEW_MAP, 100)).toEqual({ '20': true, '21': 'white', '22': 1000 });
  });

  it('dit si elle est allumée', () => {
    expect(tuyaOn(NEW_MAP, { '20': false })).toBe(false);
    expect(tuyaOn(NEW_MAP, undefined)).toBeUndefined();
    expect(readMap(JSON.stringify(NEW_MAP))).toEqual(NEW_MAP);
    expect(readMap('{')).toBeUndefined();
  });
});
