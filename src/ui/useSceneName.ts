import { useSyncExternalStore } from 'react';

import { PRESET_SCENES } from '../core/scenes';
import { allScenes, subscribeScenes } from '../services/scenes';
import { WARM } from '../services/timers';
import { t } from '../i18n';

/** Le nom d'une ambiance choisie dans un horaire ; `undefined` si aucune, ou si elle a été oubliée depuis. */
export function useSceneName(): (id: string | undefined) => string | undefined {
  const mine = useSyncExternalStore(subscribeScenes, allScenes);
  return (id) => {
    if (!id) return undefined;
    if (id === WARM) return t('Blanc chaud');
    const preset = PRESET_SCENES.find((p) => p.id === id);
    return preset ? t(preset.name) : mine.find((s) => s.id === id)?.name;
  };
}
