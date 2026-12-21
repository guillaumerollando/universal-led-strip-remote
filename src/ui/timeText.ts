import { WEEKDAYS, WEEKEND } from '../core/timers';
import { ALL_DAYS } from '../core/schedule';
import { lang, t } from '../i18n';

/** Heures et jours écrits dans la langue de l'appli. */
export const clockText = (at: number): string => new Date(at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
export const minuteText = (m: number): string => clockText(new Date(2026, 0, 5, Math.floor(m / 60), m % 60).getTime());
/** Lundi (0) à dimanche (6) : le 5 janvier 2026 est un lundi. */
export const dayName = (i: number, weekday: 'short' | 'long'): string => new Date(2026, 0, 5 + i).toLocaleDateString(lang, { weekday });
export const shortDay = (i: number): string => dayName(i, 'short').replace('.', '');
export const durationText = (m: number): string => (m < 60 ? t('{n} min', { n: m }) : t('{n} h', { n: m / 60 }));

export function daysText(days: number): string {
  if (days === ALL_DAYS) return t('Tous les jours');
  if (days === WEEKDAYS) return t('Du lundi au vendredi');
  if (days === WEEKEND) return t('Le week-end');
  return [0, 1, 2, 3, 4, 5, 6].filter((i) => days & (1 << i)).map(shortDay).join(', ');
}
