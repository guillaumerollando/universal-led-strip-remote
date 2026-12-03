import { useLocalSearchParams } from 'expo-router';

import { applyScene, findScene, markApplied, presetItems } from '../services/scenes';
import { getDevices, getRooms, loadDevices } from '../services/store';
import { LinkScreen, type LinkResult } from '../ui/LinkScreen';
import { linkProblem } from '../ui/linkProblem';
import { t } from '../i18n';

/**
 * Lien d'une ambiance de pièce (widgets) : `ledstrip://scene?room=<id>&scene=<id>&from=widget`.
 * Règle tous les rubans de la pièce, puis rend la main à l'écran d'accueil si on vient d'un widget.
 */
export default function SceneLink() {
  const { room, scene, from } = useLocalSearchParams<{ room?: string; scene?: string; from?: string }>();

  const run = async (progress: (title: string) => void): Promise<LinkResult> => {
    await loadDevices();
    const found = scene ? await findScene(scene) : undefined;
    const target = getRooms().find((r) => r.id === room);
    if (!found || !target) return { title: '', problem: t('Cette ambiance n’existe plus.') };
    const devices = getDevices().filter((d) => d.roomId === target.id);
    const items = 'items' in found ? found.items : presetItems(found, devices);
    const name = 'mine' in found && found.mine ? found.name : t(found.name);
    const title = t('{scene} · {room}', { scene: name, room: target.name });
    progress(title);
    const result = await applyScene(items);
    if (result.failed.length < items.length && scene) markApplied(target.id, scene, devices.map((d) => d.key));
    return { title, problem: linkProblem(result) };
  };

  return <LinkScreen request={JSON.stringify([room, scene])} from={from} run={run} />;
}
