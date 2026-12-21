import { AppRegistry } from 'react-native';

import { checkTimers } from './timers';
import { startWidgetSync } from './widget';
import { loadDevices } from './store';

/** Lancé par `TimerService.kt` à l'heure d'un horaire, même appli fermée. */
AppRegistry.registerHeadlessTask('ledstrip-timers', () => async () => {
  await loadDevices();
  startWidgetSync();
  await checkTimers();
  // Les widgets se mettent à jour 400 ms après le dernier changement.
  await new Promise((r) => setTimeout(r, 800));
});
