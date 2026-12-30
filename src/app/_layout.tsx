import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { refreshStates } from '../services/control';
import { listenForShake } from '../services/report';
import { refreshWifiAddresses } from '../services/scan';
import { getDevices, loadDevices } from '../services/store';
import { useStoreUpdate } from '../services/storeUpdate';
import '../services/storeUpdateSetup';
import { startTimers } from '../services/timers';
import { startWidgetSync } from '../services/widget';
import { DialogHost } from '../ui/Dialog';
import { colors } from '../ui/theme';
import { t } from '../i18n';

export default function RootLayout() {
  // Secouer le téléphone = signaler un problème, sur n'importe quel écran (standard du studio).
  const pathname = usePathname();
  const screen = useRef(pathname);
  screen.current = pathname;
  useEffect(() => listenForShake(() => screen.current), []);
  // Mise à jour proposée par le store, sur l'accueil seulement (standard du studio).
  useStoreUpdate(pathname === '/');

  useEffect(() => {
    void loadDevices().then(() => {
      startWidgetSync();
      startTimers();
      const devices = getDevices();
      refreshWifiAddresses(
        devices.some((d) => d.transport === 'wifi' && (d.family !== 'tuya' || !!d.meta?.localKey)),
        devices.some((d) => d.family === 'openbeken'),
      );
    });
  }, []);

  // L'affichage suit les vraies lumières : relues à l'ouverture et à chaque retour dans l'appli.
  useEffect(() => {
    const look = (): void => void loadDevices().then(() => refreshStates(getDevices()));
    look();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && look());
    return () => sub.remove();
  }, []);

  return (
    <KeyboardProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: '700' },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="add" options={{ title: t('Ajouter une lumière') }} />
        <Stack.Screen name="add-ip" options={{ title: t('Ajouter par adresse IP') }} />
        <Stack.Screen name="smart-life" options={{ title: t('Relier Smart Life') }} />
        <Stack.Screen name="setup-wifi" options={{ title: t('Configurer la lumière') }} />
        <Stack.Screen name="device/[key]" options={{ title: t('Lumière') }} />
        <Stack.Screen name="room/[id]" options={{ title: t('Pièce') }} />
        <Stack.Screen name="motif/[key]" options={{ title: t('Créer mon ambiance') }} />
        <Stack.Screen name="calibrate/[key]" options={{ title: t('Caler le dessin sur le ruban') }} />
        <Stack.Screen name="new/[key]" options={{ headerShown: false, animation: 'fade_from_bottom' }} />
        <Stack.Screen name="timers" options={{ title: t('Horaires') }} />
        <Stack.Screen name="timer/[id]" options={{ title: t('Horaire') }} />
        <Stack.Screen name="about" options={{ title: t('À propos') }} />
        <Stack.Screen name="ir-new" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="power" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="scene" options={{ headerShown: false, animation: 'fade' }} />
      </Stack>
      <DialogHost />
    </KeyboardProvider>
  );
}
