import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Text, TextInput, View } from 'react-native';

import { TUYA_SCHEMA } from '../core/tuya/config';
import { qrText } from '../core/tuya/cloud';
import { refreshTuyaFound } from '../services/scan';
import { askSmartLifeQr, receiveLights, smartLifeAccepted } from '../services/tuya';
import { showDialog } from '../ui/Dialog';
import { Button, Muted, Screen, styles } from '../ui/kit';
import { QrCode } from '../ui/QrCode';
import { colors, radius, space } from '../ui/theme';
import { t } from '../i18n';

/** Au-delà, Tuya n'accepte plus le QR code. */
const QR_LIFE_MS = 5 * 60_000;

/**
 * Relier Smart Life, une seule fois : on recopie un code de Smart Life, puis Smart Life lit le QR code affiché ici (sur
 * le même téléphone : une capture d'écran). L'appli reçoit les clés des lumières, qui deviennent ajoutables.
 */
export default function SmartLifeScreen() {
  const [code, setCode] = useState('');
  const [qr, setQr] = useState<{ token: string; code: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = (): void => {
    const userCode = code.trim();
    setBusy(true);
    setError(null);
    askSmartLifeQr(userCode)
      .then((res) => (res === 'wrong-code' ? setError(t('Ce code n’existe pas. Copie-le depuis Smart Life.')) : setQr({ token: res.token, code: userCode })))
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };

  useEffect(() => {
    if (!qr) return;
    const since = Date.now();
    let over = false;
    let asking = false;
    const stop = (message?: string): void => {
      over = true;
      setBusy(false);
      setQr(null);
      setError(message ?? null);
    };
    const look = async (): Promise<void> => {
      if (over || asking) return;
      asking = true;
      const login = await smartLifeAccepted(qr.token, qr.code);
      asking = false;
      if (over) return;
      if (!login) {
        if (Date.now() - since > QR_LIFE_MS) stop(t('Le QR code a expiré. Recommence.'));
        return;
      }
      over = true;
      setBusy(true);
      try {
        const count = await receiveLights(login);
        await refreshTuyaFound();
        if (!count) return stop(t('Aucune lumière Wi-Fi dans ce compte Smart Life.'));
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        router.back();
        showDialog(t('C’est relié !'), t('Tes lumières apparaissent dans la recherche dès qu’elles sont allumées.'));
      } catch (e) {
        stop((e as Error).message);
      }
    };
    const timer = setInterval(() => void look(), 2500);
    // Retour de Smart Life : on regarde tout de suite.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void look());
    return () => {
      over = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [qr]);

  if (qr) {
    return (
      <Screen>
        <View style={{ alignSelf: 'center', backgroundColor: '#FFFFFF', borderRadius: radius.md, padding: space.lg }}>
          <QrCode text={qrText(qr.token)} size={220} />
        </View>
        <Steps list={[t('Fais une capture d’écran de cette page.'), t('Dans Smart Life, touche « + », puis le scanner, et choisis la capture.'), t('Accepte, puis reviens ici.')]} />
        {TUYA_SCHEMA === 'haauthorize' && <Muted>{t('Smart Life peut afficher « Home Assistant » : c’est normal.')}</Muted>}
        <Button label={t('En attente de Smart Life…')} busy={busy} disabled onPress={() => undefined} variant="secondary" />
      </Screen>
    );
  }

  return (
    <Screen>
      <Text style={styles.text}>{t('À faire une seule fois. Ensuite, l’appli pilote tes lumières directement, sur ton Wi-Fi.')}</Text>
      <Steps list={[t('Dans Smart Life, ouvre Moi › Paramètres › Compte et sécurité.'), t('Copie le « User Code ».'), t('Colle-le ici.')]} />
      <TextInput
        style={styles.input}
        value={code}
        onChangeText={setCode}
        placeholder="User Code"
        placeholderTextColor={colors.textDim}
        autoCapitalize="none"
        autoCorrect={false}
        onSubmitEditing={() => code.trim() && ask()}
      />
      {error && <Text style={[styles.muted, { color: colors.warn }]}>{error}</Text>}
      <Button label={t('Continuer')} onPress={ask} busy={busy} disabled={!code.trim()} />
    </Screen>
  );
}

function Steps({ list }: { list: string[] }) {
  return (
    <View style={{ gap: space.sm }}>
      {list.map((step, i) => (
        <View key={step} style={{ flexDirection: 'row', gap: space.sm }}>
          <Text style={[styles.text, { color: colors.accent, fontWeight: '700' }]}>{i + 1}.</Text>
          <Text style={[styles.text, { flex: 1 }]}>{step}</Text>
        </View>
      ))}
    </View>
  );
}
