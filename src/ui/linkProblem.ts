import type { GroupResult } from '../services/control';
import { getDevices } from '../services/store';
import { t } from '../i18n';

/** Quelles lumières n'ont pas répondu, et pourquoi (chaque explication une seule fois). */
export function linkProblem(result: GroupResult): string | undefined {
  if (!result.failed.length) return undefined;
  const names = result.failed.map((f) => getDevices().find((d) => d.key === f.key)?.name ?? '?').join(', ');
  const reasons = [...new Set(result.failed.map((f) => f.message))];
  return [t('Pas de réponse : {names}', { names }), ...reasons].join('\n\n');
}
