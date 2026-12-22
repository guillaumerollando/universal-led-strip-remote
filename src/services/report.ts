import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';

import native from '../../modules/led-strip-native/src';
import { FAMILIES } from '../core/families';
import { lang, t } from '../i18n';
import { getDevices } from './store';
import { askBluetoothOn, hasBlePermissions, isBluetoothOn, lastBleLink, lastBleScan } from './ble';
import { hasIrEmitter } from './ir';
import { locationNeededButOff } from './wifiSetup';
import { showDialog } from '../ui/Dialog';

/**
 * « Signaler un problème » (standard du studio) : mail déjà rempli à l'adresse du studio, avec ce qui aide à corriger
 * (version, Android, modèle, langue, écran, types de lumières) et rien de personnel.
 */
export const SUPPORT_MAIL = 'support@rollandostudio.com';

/** Ouvre l'appli de mail ; false s'il n'y en a pas (l'appelant montre alors l'adresse). */
export async function reportProblem(screen?: string, details: string[] = []): Promise<boolean> {
  const version = Constants.expoConfig?.version ?? '';
  const android = Platform.constants as { Release?: string; Brand?: string; Model?: string };
  const devices = getDevices();
  const lights = [...new Set(devices.map((d) => FAMILIES[d.family]?.label ?? d.family))].join(', ') || '—';
  const blePerm = await hasBlePermissions().catch(() => undefined);
  const bleOn = await isBluetoothOn().catch(() => undefined);
  const subject = `[Bug] Universal LED Strip Remote ${version}`;
  const body = [
    ...details,
    t('Décris ce qui s’est passé :'),
    '',
    '',
    '',
    '———',
    `Version : ${version}`,
    `Android : ${android.Release ?? Platform.Version}`,
    `${t('Appareil')} : ${[android.Brand, android.Model].filter(Boolean).join(' ')}`,
    `${t('Langue')} : ${lang}`,
    ...(screen ? [`${t('Écran')} : ${screen}`] : []),
    `${t('Lumières')} : ${devices.length} (${lights})`,
    `Bluetooth : ${blePerm === false ? 'not allowed' : blePerm ? 'allowed' : '—'}, ${bleOn === false ? 'off' : bleOn ? 'on' : '—'}`,
    `Infrared : ${hasIrEmitter() ? 'yes' : 'no'}`,
    ...diagnostics(),
  ].join('\n');
  const url = `mailto:${SUPPORT_MAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return Linking.openURL(url).then(
    () => true,
    () => false,
  );
}

/**
 * Ce qu'a vu la dernière recherche Bluetooth : sans ça, un « rien trouvé » ne se diagnostique pas (retours du
 * 2026-12-11 et 12 : message vide, 0 lumière). Noms d'appareils Bluetooth seulement (ce que tout le monde autour voit).
 */
function diagnostics(): string[] {
  const ble = lastBleScan();
  const link = lastBleLink();
  const lines = [
    `Location : ${locationNeededButOff() ? 'off' : 'on/—'}`,
    // Services du dernier contrôleur joint : disent quel protocole il parle (même nom, puces différentes).
    ...(link ? [`Bluetooth link : ${link.name ?? '?'} [${link.services.join(' ')}]${link.error ? ` (${link.error.slice(0, 80)})` : ''}`] : []),
  ];
  if (!ble.ran) return [...lines, 'Bluetooth scan : —'];
  const names = [...ble.names].slice(0, 15).join(', ') || '—';
  return [...lines, `Bluetooth scan : ${ble.devices.size} ${ble.error ? `(${ble.error})` : ''}`.trim(), `Bluetooth names : ${names}`, ...(ble.unnamed.size ? [`Bluetooth unnamed : ${[...ble.unnamed].join(', ')}`] : [])];
}

/**
 * Avant de signaler : Bluetooth éteint (et des rubans Bluetooth, ou aucune lumière encore), on le dit et on propose de
 * l'allumer ; on peut quand même écrire. Retour nubia du 2026-12-22 : « rien trouvé » avec le Bluetooth éteint.
 */
export async function beforeReport(send: () => void): Promise<void> {
  const devices = getDevices();
  const needsBle = devices.length === 0 || devices.some((d) => d.transport === 'ble');
  const off = Platform.OS === 'android' && needsBle && (await isBluetoothOn().catch(() => true)) === false;
  if (!off) return send();
  showDialog(t('Le Bluetooth est éteint'), t('Les rubans Bluetooth restent invisibles tant qu’il est éteint. Allume-le, puis réessaie.'), [
    { text: t('Signaler quand même'), style: 'cancel', onPress: send },
    { text: t('Allumer le Bluetooth'), onPress: () => void askBluetoothOn() },
  ]);
}

const noMailApp = (): void => showDialog(t('Signaler un problème'), t('Aucune appli de mail trouvée : écris-nous à {mail}', { mail: SUPPORT_MAIL }));

/**
 * « Rien trouvé » : une question avant d'ouvrir le mail. Les gens l'envoient tel quel, sans rien écrire (4 retours vides
 * sur 5, décembre 2026) : la réponse part ainsi avec le rapport, et il reste une ligne à compléter.
 */
export function reportNotFound(): void {
  void beforeReport(askNotFound);
}

function askNotFound(): void {
  const send = (answer: string): void => {
    const details = [`${t('Comment commandes-tu ce ruban d’habitude ?')} ${answer}`, `${t('Marque du ruban, ou nom de son appli :')} `, ''];
    void reportProblem(t('Rien trouvé pour l’instant.'), details).then((ok) => ok || noMailApp());
  };
  showDialog(t('Comment commandes-tu ce ruban d’habitude ?'), undefined, [
    { text: t('Télécommande'), onPress: () => (hasIrEmitter() ? send(t('Télécommande')) : explainNoIr(() => send(t('Télécommande')))) },
    { text: t('Une appli'), onPress: () => send(t('Une appli')) },
  ]);
}

/**
 * Ruban à télécommande sur un téléphone sans émetteur infrarouge : on le dit tout de suite, avant le mail (retour du
 * 2026-12-18, Motorola edge 60 : rapport « Télécommande », aucun ruban en Bluetooth). Il peut quand même écrire.
 */
function explainNoIr(send: () => void): void {
  showDialog(t('Télécommande infrarouge'), t('Ce téléphone n’a pas d’émetteur infrarouge : il ne peut pas remplacer une télécommande.'), [
    { text: t('Annuler'), style: 'cancel' },
    { text: t('Signaler'), onPress: send },
  ]);
}

let asking = false;

/**
 * Secouer le téléphone = signaler un problème (standard du studio, toutes les applis). Une petite question d'abord :
 * une secousse peut venir d'une poche ou d'un sac. `screen()` dit sur quel écran on était.
 */
export function listenForShake(screen: () => string): () => void {
  const sub = native?.addListener?.('onShake', () => {
    if (asking) return;
    asking = true;
    showDialog(
      t('Signaler un problème ?'),
      t('Tu as secoué le téléphone. Dis-nous ce qui ne va pas, on lit tout et on répond.'),
      [
        { text: t('Annuler'), style: 'cancel', onPress: () => void (asking = false) },
        {
          text: t('Signaler'),
          onPress: () => {
            asking = false;
            void beforeReport(() => void reportProblem(screen()).then((ok) => ok || noMailApp()));
          },
        },
      ],
    );
  });
  return () => sub?.remove();
}
