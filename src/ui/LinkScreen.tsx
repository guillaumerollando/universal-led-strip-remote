import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, AppState, Text, View } from 'react-native';

import native from '../../modules/led-strip-native/src';
import { t } from '../i18n';
import { Button, styles } from './kit';
import { colors, space } from './theme';

/** Ce qu'a donné l'action d'un lien : le titre à montrer et, si elle a échoué, pourquoi. */
export interface LinkResult {
  title: string;
  problem?: string;
}

interface Props {
  /** Ce que demande le lien (ses paramètres) : un autre toucher sur un widget relance l'action. */
  request: string;
  from?: string;
  /** Exécute l'action ; `progress` annonce ce qui est en train d'être réglé. */
  run: (progress: (title: string) => void) => Promise<LinkResult>;
}

/**
 * Écran ouvert par un widget ou un raccourci : il montre l'envoi en cours, se ferme tout seul s'il réussit, et
 * reste affiché avec une explication (réessayer / fermer) s'il échoue. Jamais d'écran muet.
 */
export function LinkScreen({ request, from, run }: Props): ReactNode {
  const [attempt, setAttempt] = useState(0);
  const [title, setTitle] = useState('');
  const [result, setResult] = useState<LinkResult | null>(null);

  const leave = (): void => {
    router.replace('/');
    // Lancé depuis le widget : on rend la main à l'écran d'accueil du téléphone.
    if (from === 'widget') native?.moveToBack();
  };

  // Un échec laissé à l'écran puis quitté : on revient à l'accueil, pour que le prochain toucher du widget reparte de zéro.
  const failed = !!result?.problem;
  useEffect(() => {
    if (!failed) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') router.replace('/');
    });
    return () => sub.remove();
  }, [failed]);

  useEffect(() => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setResult(null);
    setTitle('');
    void run((text) => {
      if (!done) setTitle(text);
    })
      .catch((e: Error): LinkResult => ({ title: '', problem: e.message }))
      .then((r) => {
        // Écran quitté entre-temps : on ne renvoie pas à l'accueil.
        if (done) return;
        setResult(r);
        if (r.title) setTitle(r.title);
        if (!r.problem) timer = setTimeout(leave, from === 'widget' ? 700 : 1200);
      });
    return () => {
      done = true;
      if (timer) clearTimeout(timer);
    };
    // Une exécution par demande, et une par « Réessayer ».
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, request]);

  return (
    <View style={[styles.screen, { alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.lg }]}>
      {!!title && <Text style={[styles.big, { textAlign: 'center' }]}>{title}</Text>}
      {result === null && (
        <>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.muted}>{t('Envoi en cours…')}</Text>
        </>
      )}
      {!!result?.problem && (
        <>
          <Text style={[styles.text, { textAlign: 'center' }]}>{result.problem}</Text>
          <View style={{ alignSelf: 'stretch', gap: space.sm }}>
            <Button label={t('Réessayer')} onPress={() => setAttempt((n) => n + 1)} />
            <Button label={t('Fermer')} variant="secondary" onPress={leave} />
          </View>
        </>
      )}
    </View>
  );
}
