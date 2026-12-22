import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Pressable, Switch, Text, View } from 'react-native';

import type { LightTimer } from '../core/timers';
import { useSavedDevices } from '../services/store';
import { askPunctual, isPunctual, isStale, needsAutostart, openAutostart, saveTimer, setSleep, timerTargetName, useTimers } from '../services/timers';
import { t } from '../i18n';
import { Button, Muted, Screen, SectionTitle, styles } from '../ui/kit';
import { Chip } from '../ui/light';
import { colors, radius, space } from '../ui/theme';
import { clockText, dayName, daysText, durationText, minuteText, sunText, timerTimeText } from '../ui/timeText';
import { useSceneName } from '../ui/useSceneName';

const SLEEP = [15, 30, 60, 120];
const card = { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.xs } as const;

/** Tous les horaires de la maison, et « Tout éteindre dans ». */
export default function TimersScreen() {
  const { timers, sleepAt } = useTimers();
  const devices = useSavedDevices();
  const stale = devices.filter(isStale).map((d) => d.name);
  const sleeping = sleepAt !== undefined && sleepAt > Date.now();
  const sleep = (minutes: number): void => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void setSleep(minutes);
  };

  return (
    <Screen>
      {timers.length === 0 && (
        <View style={{ gap: space.xs, marginBottom: space.sm }}>
          <Text style={styles.title}>{t('Tes lumières s’allument toutes seules')}</Text>
          <Muted>{t('Par exemple : le salon de {from} à {to}, tous les jours.', { from: minuteText(19 * 60), to: minuteText(23 * 60) })}</Muted>
        </View>
      )}
      {(timers.some((s) => s.enabled) || sleeping) && <Permissions />}
      {timers.map((s) => (
        <TimerCard key={s.id} timer={s} />
      ))}
      {stale.length > 0 && <Text style={[styles.muted, { color: colors.warn }]}>{t('{names} n’a pas reçu le changement : allume-la depuis l’appli, sinon son ancien horaire peut encore jouer.', { names: stale.join(', ') })}</Text>}
      <Button label={t('Ajouter un horaire')} variant={timers.length ? 'secondary' : 'primary'} onPress={() => router.push({ pathname: '/timer/[id]', params: { id: 'new' } })} />

      {sleeping ? (
        <View style={[card, styles.row, { justifyContent: 'space-between', marginTop: space.lg }]}>
          <Text style={[styles.text, { flex: 1 }]}>{t('Tout s’éteint à {time}', { time: clockText(sleepAt) })}</Text>
          <Chip label={t('Annuler')} onPress={() => sleep(0)} />
        </View>
      ) : (
        <>
          <SectionTitle>{t('Tout éteindre dans')}</SectionTitle>
          <View style={[styles.row, { flexWrap: 'wrap' }]}>
            {SLEEP.map((m) => (
              <Chip key={m} label={durationText(m)} onPress={() => sleep(m)} />
            ))}
          </View>
        </>
      )}
      <View style={{ marginTop: space.lg }}>
        <Muted>{t('C’est ton téléphone qui envoie l’ordre : à l’heure prévue, il doit être allumé et chez toi.')}</Muted>
      </View>
    </Screen>
  );
}

function TimerCard({ timer }: { timer: LightTimer }) {
  const sceneName = useSceneName();
  const { onAt, offAt, problem } = timer;
  const time =
    onAt !== undefined && offAt !== undefined
      ? `${timerTimeText(onAt, timer.onSun)} → ${timerTimeText(offAt, timer.offSun)}`
      : onAt !== undefined
        ? t('Allume à {time}', { time: timerTimeText(onAt, timer.onSun) })
        : t('Éteint à {time}', { time: timerTimeText(offAt!, timer.offSun) });
  const what = [timerTargetName(timer), onAt !== undefined ? sceneName(timer.scene) : undefined].filter(Boolean).join(' · ');
  const dim = timer.enabled ? 1 : 0.5;
  const when = problem && `${dayName((new Date(problem.at).getDay() + 6) % 7, 'long')} ${clockText(problem.at)}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${time}, ${what}`}
      onPress={() => router.push({ pathname: '/timer/[id]', params: { id: timer.id } })}
      style={({ pressed }) => [card, pressed && { backgroundColor: colors.surfaceHigh }]}
    >
      <View style={styles.row}>
        <View style={{ flex: 1, gap: 2, opacity: dim }}>
          <Text style={styles.big}>{time}</Text>
          <Text style={styles.text}>{what}</Text>
          <Text style={styles.muted}>
            {[daysText(timer.days), onAt !== undefined && timer.onSun && sunText(timer.onSun), offAt !== undefined && timer.offSun && sunText(timer.offSun)]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
        <Switch
          accessibilityLabel={`${time}, ${what}`}
          value={timer.enabled}
          onValueChange={(enabled) => void saveTimer({ ...timer, enabled, problem: undefined })}
          trackColor={{ false: colors.off, true: 'rgba(255,181,71,0.45)' }}
          thumbColor={timer.enabled ? colors.accent : colors.textDim}
        />
      </View>
      {problem && timer.enabled && (
        <Text style={[styles.muted, { color: colors.warn }]}>
          {problem.names.length
            ? t('{when} : pas de réponse de {names}', { when: when!, names: problem.names.join(', ') })
            : t('{when} : le téléphone n’a pas pu envoyer l’ordre', { when: when! })}
        </Text>
      )}
    </Pressable>
  );
}

/** Ce qu'il faut autoriser une fois pour que les horaires partent à l'heure, appli fermée. */
function Permissions() {
  const [punctual, setPunctual] = useState(isPunctual);
  const [autostart, setAutostart] = useState(false);
  useEffect(() => {
    const look = (): void => {
      setPunctual(isPunctual());
      void needsAutostart().then(setAutostart);
    };
    look();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && look());
    return () => sub.remove();
  }, []);
  if (punctual && !autostart) return null;
  return (
    <View style={[card, { borderColor: colors.accent, gap: space.md }]}>
      <Text style={styles.text}>
        {punctual
          ? t('Active « démarrage automatique » pour l’appli : sans ça, ton téléphone bloque les horaires quand elle est fermée.')
          : t('Autorise l’appli à se réveiller à l’heure, sinon l’ordre peut partir bien plus tard.')}
      </Text>
      <Button label={punctual ? t('Ouvrir le réglage') : t('Autoriser')} onPress={punctual ? () => void openAutostart() : askPunctual} />
    </View>
  );
}
