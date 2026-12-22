import { describe, expect, it } from 'vitest';

import { controllerSchedule, nextEvent, nextOffAt, isTimer, type LightTimer } from '../timers';
import { ALL_DAYS } from '../schedule';
import { isPlace, sunAt } from '../sun';

const paris = { lat: 48.86, lon: 2.35 };
const utc = (m: number, d: number, h: number, min: number): number => Date.UTC(2026, m, d, h, min);
const near = (a: number | undefined, b: number): void => expect(Math.abs((a ?? 0) - b)).toBeLessThan(3 * 60_000);

describe('lever et coucher du soleil', () => {
  it('donne les heures connues à Paris, été comme hiver', () => {
    near(sunAt(new Date(2026, 5, 21), paris, 'set'), utc(5, 21, 19, 58));
    near(sunAt(new Date(2026, 5, 21), paris, 'rise'), utc(5, 21, 3, 47));
    near(sunAt(new Date(2026, 11, 21), paris, 'set'), utc(11, 21, 15, 56));
    near(sunAt(new Date(2026, 11, 21), paris, 'rise'), utc(11, 21, 7, 42));
  });

  it('trouve le bon jour loin de Greenwich', () => {
    // San Francisco, 21 juin : coucher à 20 h 35 (heure d'été du Pacifique), soit 3 h 35 UTC le lendemain.
    near(sunAt(new Date(2026, 5, 21), { lat: 37.77, lon: -122.42 }, 'set'), utc(5, 22, 3, 35));
    // Tokyo, 21 décembre : lever à 6 h 47, soit 21 h 47 UTC la veille.
    near(sunAt(new Date(2026, 11, 21), { lat: 35.68, lon: 139.69 }, 'rise'), utc(11, 20, 21, 47));
  });

  it('se tait pendant la nuit polaire', () => {
    expect(sunAt(new Date(2026, 11, 21), { lat: 69.65, lon: 18.96 }, 'set')).toBeUndefined();
  });

  it('refuse une position abîmée', () => {
    expect(isPlace({ lat: 48.9, lon: 2.4 })).toBe(true);
    expect(isPlace({ lat: 120, lon: 2 })).toBe(false);
    expect(isPlace(null)).toBe(false);
  });
});

describe('horaires au soleil', () => {
  const dusk: LightTimer = { id: 's', kind: 'room', target: 'salon', onAt: 17 * 60, onSun: { kind: 'set', offset: -30 }, offAt: 60, days: ALL_DAYS, enabled: true };

  it('allume une demi-heure avant le coucher, et éteint à 1 h le lendemain', () => {
    const before = new Date(2026, 11, 21, 12).getTime();
    const on = nextEvent(dusk, before, paris)!;
    near(on.at, utc(11, 21, 15, 26));
    const off = nextEvent(dusk, on.at, paris)!;
    expect(off).toMatchObject({ on: false, at: new Date(2026, 11, 22, 1).getTime() });
    expect(nextOffAt([dusk], 'salon', undefined, before, paris)).toBe(off.at);
  });

  it('suit les saisons', () => {
    const june = nextEvent(dusk, new Date(2026, 5, 21, 12).getTime(), paris)!;
    near(june.at, utc(5, 21, 19, 28));
  });

  it('sans position, garde l’heure du réglage', () => {
    expect(nextEvent(dusk, new Date(2026, 11, 21, 12).getTime())).toMatchObject({ at: new Date(2026, 11, 21, 17).getTime() });
  });

  it('laisse le téléphone envoyer ce que le ruban ne sait pas faire', () => {
    const s = controllerSchedule([{ ...dusk, days: 1 }], 'x', 'salon')!;
    expect(s).toMatchObject({ onActive: false, offActive: true, offAt: 60, days: 2 });
    expect(controllerSchedule([{ ...dusk, onSun: undefined, offSun: { kind: 'rise', offset: 0 } }], 'x', 'salon')).toMatchObject({ onActive: true, offActive: false });
  });

  it('se relit, et refuse un soleil abîmé', () => {
    expect(isTimer(dusk)).toBe(true);
    expect(isTimer({ ...dusk, onSun: { kind: 'midi', offset: 0 } })).toBe(false);
    expect(isTimer({ ...dusk, onAt: undefined })).toBe(false);
  });
});
