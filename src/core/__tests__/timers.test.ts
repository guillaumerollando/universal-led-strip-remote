import { describe, expect, it } from 'vitest';

import { ALL_DAYS } from '../schedule';
import { controllerSchedule, dueEvents, isTimer, nextEvent, nextOffAt, nextWake, WEEKDAYS, type LightTimer } from '../timers';

const evening: LightTimer = { id: 'a', kind: 'room', target: 'salon', onAt: 19 * 60, offAt: 23 * 60, days: ALL_DAYS, enabled: true };
// Lundi 21 décembre 2026.
const at = (h: number, m = 0, d = 21): number => new Date(2026, 11, d, h, m).getTime();

describe('horaires de toute l’appli', () => {
  it('trouve le prochain passage', () => {
    expect(nextEvent(evening, at(18))).toMatchObject({ on: true, at: at(19) });
    expect(nextEvent(evening, at(19))).toMatchObject({ on: false, at: at(23) });
    expect(nextEvent(evening, at(23))).toMatchObject({ on: true, at: at(19, 0, 22) });
    expect(nextEvent({ ...evening, enabled: false }, at(18))).toBeUndefined();
  });

  it('saute les jours non choisis, et finit la soirée du vendredi le samedi', () => {
    const week = { ...evening, days: WEEKDAYS, offAt: 60 };
    expect(nextEvent(week, at(20, 0, 25))).toMatchObject({ on: false, at: at(1, 0, 26) });
    expect(nextEvent(week, at(2, 0, 26))).toMatchObject({ on: true, at: at(19, 0, 28) });
  });

  it('réveille pour le plus proche, « tout éteindre » compris', () => {
    expect(nextWake([evening, { ...evening, id: 'b', onAt: 18 * 60 + 30 }], undefined, at(18))).toBe(at(18, 30));
    expect(nextWake([evening], at(18, 15), at(18))).toBe(at(18, 15));
    expect(nextWake([], at(17), at(18))).toBeUndefined();
  });

  it('rattrape un petit retard, jamais un grand, et ne passe qu’une fois', () => {
    expect(dueEvents([evening], at(18), at(19, 4)).due).toMatchObject([{ on: true, at: at(19) }]);
    expect(dueEvents([evening], at(19, 4), at(19, 5)).due).toEqual([]);
    const late = dueEvents([evening], at(18), at(21));
    expect(late.due).toEqual([]);
    expect(late.missed).toMatchObject([{ on: true, at: at(19) }]);
  });

  it('téléphone éteint toute la soirée : seul le dernier ordre compte', () => {
    expect(dueEvents([evening], at(18), at(23, 10)).due).toMatchObject([{ on: false, at: at(23) }]);
  });

  it('donne au ruban Bluetooth l’horaire de sa pièce', () => {
    expect(controllerSchedule([{ ...evening, enabled: false }, { ...evening, offAt: undefined }], 'k', 'salon')).toEqual({ onAt: 1140, onActive: true, offAt: 0, offActive: false, days: ALL_DAYS });
    expect(controllerSchedule([evening], 'k', undefined)).toBeUndefined();
  });

  it('dit quand la pièce allumée s’éteindra, même après minuit', () => {
    expect(nextOffAt([evening], 'salon', undefined, at(18))).toBe(at(23));
    expect(nextOffAt([{ ...evening, days: 1, offAt: 60 }], 'salon', undefined, at(20))).toBe(at(1, 0, 22));
    expect(nextOffAt([evening], 'salon', at(20, 30), at(20))).toBe(at(20, 30));
    expect(nextOffAt([evening], 'chambre', undefined, at(20))).toBeUndefined();
    expect(nextOffAt([{ ...evening, enabled: false }], 'salon', undefined, at(20))).toBeUndefined();
  });

  it('suit le changement d’heure', () => {
    // Passage à l'heure d'hiver le 25 octobre 2026 : toujours 19 h à la montre.
    const next = nextEvent(evening, new Date(2026, 9, 24, 23, 30).getTime())!;
    expect(new Date(next.at).getHours()).toBe(19);
  });

  it('refuse un horaire abîmé', () => {
    expect(isTimer(evening)).toBe(true);
    expect(isTimer({ ...evening, onAt: undefined, offAt: undefined })).toBe(false);
    expect(isTimer({ ...evening, days: 0 })).toBe(false);
  });
});
