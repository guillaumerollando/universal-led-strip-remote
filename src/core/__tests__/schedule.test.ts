import { describe, expect, it } from 'vitest';

import { ALL_DAYS, decodeSchedule, DEFAULT_SCHEDULE, elkClock, elkScheduleFrames, encodeSchedule, nextDays, offDays } from '../schedule';

// Lundi 21 décembre 2026, 18 h 05 min 09 s.
const now = new Date(2026, 11, 21, 18, 5, 9);
const evening = { ...DEFAULT_SCHEDULE, onActive: true, offActive: true };

describe('horaires', () => {
  it('donne l’heure et le jour (lundi = 1, dimanche = 7)', () => {
    expect(elkClock(now)).toEqual([0x7e, 0, 0x83, 18, 5, 9, 1, 0, 0xef]);
    expect(elkClock(new Date(2026, 11, 20))[6]).toBe(7);
  });

  it('envoie l’heure, l’allumage puis l’arrêt', () => {
    expect(elkScheduleFrames(evening, now).slice(1)).toEqual([
      [0x7e, 0, 0x82, 19, 0, 0, 0, 0xff, 0xef],
      [0x7e, 0, 0x82, 23, 0, 0, 1, 0xff, 0xef],
    ]);
  });

  it('coupe un horaire désactivé', () => {
    expect(elkScheduleFrames(DEFAULT_SCHEDULE, now).slice(1).map((f) => f[7])).toEqual([ALL_DAYS, ALL_DAYS]);
  });

  it('après minuit, éteint le lendemain du jour choisi', () => {
    expect(offDays({ ...evening, days: 1, offAt: 60 })).toBe(2);
    expect(offDays({ ...evening, days: 64, offAt: 60 })).toBe(1);
    expect(offDays({ ...evening, days: 1 })).toBe(1);
    expect(nextDays(ALL_DAYS)).toBe(ALL_DAYS);
  });

  it('se relit, et refuse un texte abîmé', () => {
    expect(decodeSchedule(encodeSchedule(evening))).toEqual(evening);
    expect(decodeSchedule('{')).toBeUndefined();
    expect(decodeSchedule('{"onAt":5000}')).toBeUndefined();
  });
});
