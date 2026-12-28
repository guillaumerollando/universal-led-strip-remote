import { describe, expect, it } from 'vitest';

import { checkDue, GAP_MS, isNewer, offerDue, parseInfo } from '../updatePolicy';

const NOW = 1_800_000_000_000;
const seen = (offered: number, checked = 0) => ({ offered, checked });

describe('mise à jour proposée', () => {
  it('ne propose rien à la première ouverture, puis tous les 7 jours au plus', () => {
    expect(offerDue(null, NOW)).toBe(false);
    expect(offerDue(seen(0), NOW)).toBe(true);
    expect(offerDue(seen(NOW - GAP_MS + 1), NOW)).toBe(false);
    expect(offerDue(seen(NOW - GAP_MS), NOW)).toBe(true);
    expect(offerDue(seen(NOW + 1000), NOW)).toBe(true); // horloge reculée
  });
  it("lit l'App Store une fois par jour", () => {
    expect(checkDue(null, NOW)).toBe(true);
    expect(checkDue(seen(0, NOW - 3_600_000), NOW)).toBe(false);
    expect(checkDue(seen(0, NOW - 86_400_000), NOW)).toBe(true);
  });
  it('compare les versions nombre par nombre', () => {
    expect(isNewer('1.10', '1.9')).toBe(true);
    expect(isNewer('1.2.0', '1.2')).toBe(false);
    expect(isNewer('1.2.1', '1.2')).toBe(true);
    expect(isNewer('1.9.9', '2.0')).toBe(false);
  });
  it('lit la réponse du module, et une réponse inconnue ne montre rien', () => {
    expect(parseInfo('available|4|true|false')).toEqual({ state: 'available', priority: 4, flexible: true, immediate: false });
    expect(parseInfo('none').state).toBe('none');
    expect(parseInfo('')).toEqual({ state: 'none', priority: 0, flexible: false, immediate: false });
  });
});
