import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';

import type { DetectedDevice } from '../core/identify';
import { productName, ownName, stripKind } from '../core/describe';
import { FAMILIES } from '../core/families';
import { TUYA_LINKABLE } from '../core/tuya/config';
import { askBluetoothOn, hasBlePermissions, lastBleScan } from '../services/ble';
import { canPower } from '../services/control';
import { hasIrEmitter } from '../services/ir';
import { reportNotFound } from '../services/report';
import { findNewWifiLights, stopScan, useScan } from '../services/scan';
import { locationNeededButOff, type WaitingLight } from '../services/wifiSetup';
import { useSavedDevices, type SavedDevice } from '../services/store';
import { Button, Muted, Screen, SectionTitle, styles } from '../ui/kit';
import { kindLabel, signalText } from '../ui/labels';
import { LedRow } from '../ui/LedRow';
import { colors, radius, space } from '../ui/theme';
import { t } from '../i18n';

/**
 * Ajouter un ruban : la recherche démarre toute seule ; on touche un ruban trouvé pour l'ajouter.
 * Les appareils que l'appli ne sait pas piloter passent en dessous, en petit.
 */
export default function AddScreen() {
  const saved = useSavedDevices();
  const { scanning, found, waiting, warnings, wifiAsk, demo, bleOff, start } = useScan();
  // Première recherche : une phrase dit pourquoi Android va demander une autorisation, avant sa fenêtre.
  const [intro, setIntro] = useState(false);

  useEffect(() => {
    if (scanning || demo) return stopScan;
    void hasBlePermissions().then((ok) => (ok ? start() : setIntro(true)));
    return stopScan;
    // Une seule recherche à l'ouverture de l'écran.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (intro) {
    return (
      <Screen>
        <View style={{ alignItems: 'center', gap: space.md, paddingTop: space.lg }}>
          <LedRow mode="off" count={9} size={14} />
          <Text style={[styles.title, { textAlign: 'center' }]}>
            {Number(Platform.Version) >= 31
              ? t('Pour trouver ton ruban, Android va te demander l’accès aux appareils à proximité.')
              : t('Pour trouver ton ruban en Bluetooth, Android va te demander l’accès à la position. L’appli ne s’en sert pas pour te localiser.')}
          </Text>
        </View>
        <Button
          label={t('Continuer')}
          onPress={() => {
            setIntro(false);
            start();
          }}
        />
      </Screen>
    );
  }

  const nothing = !scanning && !found.length && !waiting.length;

  const savedOf = (d: DetectedDevice): SavedDevice | undefined => saved.find((s) => s.key === d.key);
  // Un pont Hue dont les lampes sont déjà listées n'a plus besoin d'apparaître.
  const linked = new Set(found.filter((d) => d.family === 'hue').map((d) => d.key.split(':')[1]));
  const visible = found.filter((d) => !(d.family === 'hue-bridge' && linked.has(d.meta?.bridge ?? '')));
  const pairable = (d: DetectedDevice): boolean => !!FAMILIES[d.family].pairing && !canPower(d) && !d.meta?.notLight;
  const ready = visible.filter((d) => canPower(d) || pairable(d));
  const others = visible.filter((d) => !canPower(d) && !pairable(d));

  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: space.xs }}>
        <LedRow mode={scanning ? 'chase' : found.length || waiting.length ? 'lit' : 'off'} count={9} size={14} />
        <Text style={[styles.title, { textAlign: 'center' }]}>{scanning ? t('Recherche en cours…') : found.length || waiting.length ? t('Touche une lumière pour l’ajouter') : t('Rien trouvé pour l’instant.')}</Text>
        {!nothing && <Muted>{t('Allume tes lumières et approche-toi.')}</Muted>}
      </View>
      {warnings.map((w) => (
        <Text key={w} style={[styles.muted, { color: colors.warn }]}>
          {w}
        </Text>
      ))}
      {bleOff && Platform.OS === 'android' && (
        <Button label={t('Allumer le Bluetooth')} onPress={() => void askBluetoothOn().then((on) => on && start())} />
      )}
      {nothing && <NothingFound onRetry={start} />}

      {waiting.map((w) => (
        <WaitingRow key={w.ssid} light={w} />
      ))}

      {ready.map((d) => (
        <FoundRow key={d.key} device={d} saved={savedOf(d)} />
      ))}

      {!scanning && !nothing && <Button label={t('Chercher encore')} variant="secondary" onPress={start} />}

      {wifiAsk && (
        <View style={{ gap: space.xs }}>
          <Muted>{t('Une lumière Wi-Fi neuve, jamais configurée ? Pour la voir, Android demande l’accès à la position. L’appli ne s’en sert pas pour te localiser.')}</Muted>
          <Button label={t('Chercher les lumières Wi-Fi neuves')} variant="secondary" onPress={() => void findNewWifiLights()} />
        </View>
      )}

      {/* Une lumière Smart Life peut ne pas s'être encore annoncée ; si l'une est là, elle propose déjà « Relier ». */}
      {TUYA_LINKABLE && !scanning && !found.some((d) => d.family === 'tuya') && (
        <Button label={t('Relier Smart Life')} variant="secondary" onPress={() => router.push('/smart-life')} />
      )}

      {others.length > 0 && (
        <>
          <SectionTitle>{t('Autres appareils')}</SectionTitle>
          {others.map((d) => (
            <FoundRow key={d.key} device={d} saved={savedOf(d)} quiet />
          ))}
        </>
      )}

      {/* Toujours là : sans émetteur, on dit pourquoi au lieu de cacher la section (« Rien trouvé » le dit déjà). */}
      {(hasIrEmitter() || !nothing) && (
        <>
          <SectionTitle>{t('Ruban à télécommande')}</SectionTitle>
          {hasIrEmitter() ? (
            <Button label={t('Ajouter un ruban à télécommande')} variant="secondary" onPress={() => router.push('/ir-new')} />
          ) : (
            <Muted>{t('Ruban à télécommande infrarouge : il faut un téléphone avec émetteur infrarouge, et celui-ci n’en a pas.')}</Muted>
          )}
        </>
      )}

      {/* Pour les bricoleurs (Tasmota, WLED sans mDNS…) : discret, en bas, jamais sur le chemin. */}
      <Pressable accessibilityRole="link" hitSlop={10} onPress={() => router.push('/add-ip')} style={{ alignSelf: 'center', paddingVertical: space.md }}>
        <Text style={[styles.muted, { textDecorationLine: 'underline' }]}>{t('Ajouter par adresse IP')}</Text>
      </Pressable>
    </Screen>
  );
}

/** Rien trouvé : trois conseils courts plutôt qu'un cul-de-sac, et on recommence. */
function NothingFound({ onRetry }: { onRetry: () => void }) {
  // Aucun appareil Bluetooth vu du tout (même pas un casque ou une montre) : la recherche est bloquée par le téléphone,
  // souvent la localisation éteinte sur certains Android (vivo, Xiaomi…). Retours « rien trouvé » du 2026-12-11 et 12.
  const ble = lastBleScan();
  const blind = Platform.OS === 'android' && ble.ran && !ble.error && ble.devices.size === 0;
  const locationOff = blind && locationNeededButOff();
  const tips = [
    t('Allume le ruban et reste à côté.'),
    ...(blind ? [] : [t('Vérifie que le Bluetooth est activé.')]),
    t('Ferme l’appli d’origine du ruban : tant qu’elle est connectée, il reste invisible.'),
    hasIrEmitter()
      ? t('Ruban à télécommande ? Ajoute-le plus bas, en infrarouge.')
      : t('Ruban à télécommande infrarouge : il faut un téléphone avec émetteur infrarouge, et celui-ci n’en a pas.'),
  ];
  return (
    <View style={{ gap: space.md }}>
      <View style={{ backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.sm }}>
        {tips.map((tip) => (
          <View key={tip} style={{ flexDirection: 'row', gap: space.sm }}>
            <Text style={[styles.text, { color: colors.accent }]}>•</Text>
            <Text style={[styles.text, { flex: 1 }]}>{tip}</Text>
          </View>
        ))}
      </View>
      {blind && (
        <Text style={[styles.text, { color: colors.warn }]}>
          {locationOff
            ? t('Ton téléphone ne voit aucun appareil Bluetooth. Active la localisation, puis réessaie.')
            : t('Ton téléphone ne voit aucun appareil Bluetooth. Éteins puis rallume le Bluetooth, puis réessaie.')}
        </Text>
      )}
      {locationOff && (
        <Button label={t('Activer la localisation')} variant="secondary" onPress={() => void Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS').catch(() => Linking.openSettings())} />
      )}
      <Button label={t('Réessayer')} onPress={onRetry} />
      <Pressable accessibilityRole="link" hitSlop={10} onPress={reportNotFound} style={{ alignSelf: 'center', paddingVertical: space.sm }}>
        <Text style={[styles.muted, { textAlign: 'center', textDecorationLine: 'underline' }]}>{t('Ton ruban n’apparaît pas ? Écris-nous : on l’ajoute.')}</Text>
      </Pressable>
    </View>
  );
}

/** Une lumière Wi-Fi neuve qui attend le Wi-Fi de la maison : on la touche pour le lui donner. */
function WaitingRow({ light }: { light: WaitingLight }) {
  const family = FAMILIES[light.ap.family];
  const closed = light.ap.method === 'closed';
  const detail = [signalText(light.level), t('Attend ton Wi-Fi')].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/setup-wifi', params: { ssid: light.ssid } })}
      style={({ pressed }) => ({
        backgroundColor: pressed ? colors.surfaceHigh : colors.surface,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: closed ? colors.border : colors.accent,
        paddingHorizontal: space.lg,
        paddingVertical: space.md,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
      })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.title} numberOfLines={1}>
          {family.brand ?? t('Lumière Wi-Fi')}
        </Text>
        <Text style={styles.muted} numberOfLines={1}>
          {detail}
        </Text>
      </View>
      <Text style={[styles.muted, !closed && { color: colors.accent, fontWeight: '700', fontSize: 15 }]}>
        {closed ? (family.apps[0] ? t('Via {app}', { app: family.apps[0].name }) : '') : t('Configurer')}
      </Text>
    </Pressable>
  );
}

/** Un appareil trouvé : ce que c'est, à quelle distance, et ce qu'on peut faire en le touchant. */
function FoundRow({ device, saved, quiet }: { device: DetectedDevice; saved?: SavedDevice; quiet?: boolean }) {
  const signal = signalText(device.rssi);
  const family = FAMILIES[device.family];
  const product = productName(device);
  const kind = stripKind(device);
  // Marque connue : son nom ; sinon ce que c'est (« Ruban à pixels », « Ruban Bluetooth »). Le nom propre de
  // l'appareil (« WLED-Bureau », « ELK-BLEDOM ») reste en petit pour distinguer deux appareils pareils.
  const title = saved?.name ?? product ?? (kind ? t(kind) : kindLabel(device));
  const detail = [signal, family.closed ? t('Système fermé') : ownName(device)].filter(Boolean).join(' · ');
  const open = (): void => {
    if (saved || quiet) router.push({ pathname: '/device/[key]', params: { key: device.key } });
    // Une lumière Smart Life : on relie le compte une fois, pour toutes.
    else if (family.pairing === 'smart-life' && !canPower(device)) router.push('/smart-life');
    else router.push({ pathname: '/new/[key]', params: { key: device.key } });
  };
  const action = saved ? t('déjà ajouté') : quiet ? (family.closed ? '' : t('Pas encore géré')) : family.pairing && !canPower(device) ? t('Relier') : t('Ajouter');

  return (
    <Pressable
      onPress={open}
      style={({ pressed }) => ({
        backgroundColor: pressed ? colors.surfaceHigh : colors.surface,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: !quiet && !saved ? colors.accent : colors.border,
        paddingHorizontal: space.lg,
        paddingVertical: quiet ? space.sm : space.md,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
      })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={quiet ? styles.text : styles.title} numberOfLines={1}>
          {title}
        </Text>
        {!!detail && (
          <Text style={styles.muted} numberOfLines={1}>
            {detail}
          </Text>
        )}
      </View>
      {!!action && <Text style={[styles.muted, !quiet && !saved && { color: colors.accent, fontWeight: '700', fontSize: 15 }]}>{action}</Text>}
    </Pressable>
  );
}
