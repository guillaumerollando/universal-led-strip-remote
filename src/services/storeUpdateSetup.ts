import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { getLocales } from 'expo-localization';
import { Linking } from 'react-native';

import native from '../../modules/led-strip-native/src';
import { t } from '../i18n';
import { showDialog } from '../ui/Dialog';
import { setupStoreUpdate } from './storeUpdate';

/** Ce que la mise à jour proposée (`storeUpdate.ts`, commun au studio) a de propre à cette appli. */
const KEY = 'ledstrip.update.v1';
const APP_ID = 'com.rollandostudio.ledstripremote';

setupStoreUpdate({
  native,
  read: () => AsyncStorage.getItem(KEY),
  write: (text) => AsyncStorage.setItem(KEY, text),
  version: Constants.expoConfig?.version ?? '0',
  bundleId: APP_ID,
  country: getLocales()[0]?.regionCode,
  openStore: () => void Linking.openURL(`market://details?id=${APP_ID}`).catch(() => undefined),
  askRestart: (restart) =>
    showDialog(t('Mise à jour prête'), t('L’appli redémarre en quelques secondes.'), [
      { text: t('Plus tard'), style: 'cancel' },
      { text: t('Redémarrer'), onPress: restart },
    ]),
  askStore: (open) =>
    showDialog(t('Mise à jour disponible'), undefined, [
      { text: t('Plus tard'), style: 'cancel' },
      { text: t('Mettre à jour'), onPress: open },
    ]),
});
