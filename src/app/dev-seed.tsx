import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { Text, View } from 'react-native';

import { lang } from '../i18n';
import { showDemoScan } from '../services/scan';
import { showDemoNetworks } from '../services/wifiSetup';
import { saveTimer } from '../services/timers';
import { getFavorites, sceneFav, toggleFavorite } from '../services/favorites';
import { removeScene, saveScene } from '../services/scenes';
import { captureScene } from '../core/scenes';
import { setDemoPlace } from '../services/place';
import { ALL_DAYS } from '../core/schedule';
import { addRoom, getDevices, getRooms, loadDevices, rememberState, renameRoom, saveDevice } from '../services/store';
import { CREATION_EFFECT_ID } from '../core/protocols/openbeken';
import { DEFAULTS, encodeCreation, toFullStrip } from '../core/creations';
import { rainbow } from '../core/motifTools';
import { kelvinToRgb } from '../core/white';
import { styles } from '../ui/kit';

/** Noms de démonstration (données de l'utilisateur, pas des textes de l'interface : pas de `t()`). */
const NAMES = {
  fr: { salon: 'Salon', chambre: 'Chambre', neon: 'Néon canapé', tv: 'Derrière la télé', ir: 'Néon 220 V', tuya: 'Ruban Wi-Fi', lit: 'Tête de lit', bureau: 'Bureau', wall: 'Néon mural', lamp: 'Lampe de chevet', coin: 'Coin', box: 'Ma-Box', voisin: 'Voisin', invites: 'Wi-Fi-Invités', cine: 'Soirée ciné' },
  en: { salon: 'Living room', chambre: 'Bedroom', neon: 'Sofa neon', tv: 'Behind the TV', ir: 'Ceiling strip', tuya: 'Wi-Fi strip', lit: 'Headboard', bureau: 'Desk', wall: 'Wall neon', lamp: 'Bedside lamp', coin: 'Corner', box: 'Home', voisin: 'Neighbor', invites: 'Guest-WiFi', cine: 'Movie night' },
  es: { salon: 'Salón', chambre: 'Dormitorio', neon: 'Neón del sofá', tv: 'Detrás de la tele', ir: 'Neón 220 V', tuya: 'Tira Wi-Fi', lit: 'Cabecero', bureau: 'Escritorio', wall: 'Neón de pared', lamp: 'Lámpara de noche', coin: 'Rincón', box: 'MiCasa', voisin: 'Vecino', invites: 'Invitados', cine: 'Noche de cine' },
  de: { salon: 'Wohnzimmer', chambre: 'Schlafzimmer', neon: 'Sofa-Neon', tv: 'Hinter dem TV', ir: 'Neon 230 V', tuya: 'WLAN-Streifen', lit: 'Kopfteil', bureau: 'Schreibtisch', wall: 'Wand-Neon', lamp: 'Nachttischlampe', coin: 'Ecke', box: 'Zuhause', voisin: 'Nachbar', invites: 'Gäste-WLAN', cine: 'Filmabend' },
  it: { salon: 'Soggiorno', chambre: 'Camera', neon: 'Neon divano', tv: 'Dietro la TV', ir: 'Neon 220 V', tuya: 'Striscia Wi-Fi', lit: 'Testiera', bureau: 'Scrivania', wall: 'Neon a parete', lamp: 'Lampada da comodino', coin: 'Angolo', box: 'Casa', voisin: 'Vicino', invites: 'Ospiti', cine: 'Serata film' },
  nl: { salon: 'Woonkamer', chambre: 'Slaapkamer', neon: 'Bankneon', tv: 'Achter de tv', ir: 'Neon 230 V', tuya: 'Wifi-strip', lit: 'Hoofdeinde', bureau: 'Bureau', wall: 'Wandneon', lamp: 'Nachtlampje', coin: 'Hoek', box: 'Thuis', voisin: 'Buren', invites: 'Gasten', cine: 'Filmavond' },
  pt: { salon: 'Sala', chambre: 'Quarto', neon: 'Neon do sofá', tv: 'Atrás da TV', ir: 'Neon 220 V', tuya: 'Fita Wi-Fi', lit: 'Cabeceira', bureau: 'Escrivaninha', wall: 'Neon de parede', lamp: 'Abajur', coin: 'Canto', box: 'MinhaCasa', voisin: 'Vizinho', invites: 'Visitantes', cine: 'Noite de cinema' },
  ru: { salon: 'Гостиная', chambre: 'Спальня', neon: 'Неон у дивана', tv: 'За телевизором', ir: 'Неон 220 В', tuya: 'Wi-Fi лента', lit: 'Изголовье', bureau: 'Стол', wall: 'Неон на стене', lamp: 'Ночник', coin: 'Угол', box: 'Дом', voisin: 'Сосед', invites: 'Гости', cine: 'Вечер кино' },
};

/**
 * Développement seulement : remplit l'appli de pièces et de rubans de démonstration (allumés, en couleur),
 * pour vérifier l'interface sur l'émulateur, qui n'a ni Bluetooth ni infrarouge, et faire les captures du store.
 * `ledstrip://dev-seed` ; `ledstrip://dev-seed?scan=1` ouvre aussi la recherche avec des résultats de démonstration.
 * `ledstrip://dev-seed?creation=1` ouvre « Créer mon ambiance » sur la création dessinée du néon mural.
 * `ledstrip://dev-seed?wifi=1` : une lumière Wi-Fi neuve qui attend le Wi-Fi de la maison, et des réseaux autour.
 * `ledstrip://dev-seed?widgets=1` : renomme les pièces dans la langue du moment, pour photographier les widgets posés.
 * `ledstrip://dev-seed?favs=1` : une ambiance de pièce retenue et mise en favori, sur l'accueil.
 * `ledstrip://dev-seed?timers=1` ouvre la page Horaires avec trois horaires (deux au soleil, à Paris).
 * Noms dans la langue de l'appli (fr, en, es, de, it, nl, pt, ru), en anglais sinon.
 */
export default function DevSeed() {
  const { scan, wifi, creation, widgets, timers, favs } = useLocalSearchParams<{ favs?: string; timers?: string; widgets?: string; scan?: string; wifi?: string; creation?: string }>();
  useEffect(() => {
    if (!__DEV__) {
      router.replace('/');
      return;
    }
    void (async () => {
      await loadDevices();
      const n = lang in NAMES ? NAMES[lang as keyof typeof NAMES] : NAMES.en;
      // Mêmes pièces d'une langue à l'autre : les widgets déjà posés suivent (captures du store).
      if (widgets) {
        const [first, second] = getRooms();
        if (first) await renameRoom(first.id, n.salon);
        if (second) await renameRoom(second.id, n.chambre);
      }
      const salon = getRooms().find((r) => r.name === n.salon) ?? (await addRoom(n.salon));
      const chambre = getRooms().find((r) => r.name === n.chambre) ?? (await addRoom(n.chambre));
      const now = Date.now();
      await saveDevice({ key: 'demo:neon', name: n.neon, family: 'elk-bledom', transport: 'ble', rawName: 'MELK-OA21   92', address: 'demo', roomId: salon.id, state: { on: true, rgb: { r: 255, g: 0, b: 140 }, brightness: 80 }, addedAt: now });
      await saveDevice({ key: 'demo:tv', name: n.tv, family: 'elk-bledom', transport: 'ble', rawName: 'ELK-BLEDOB', address: 'demo2', roomId: salon.id, state: { on: true, rgb: { r: 0, g: 200, b: 255 }, brightness: 70 }, addedAt: now + 1 });
      await saveDevice({ key: 'demo:ir', name: n.ir, family: 'ir-nec', transport: 'ir', rawName: 'Infrarouge', address: 'ir', ir: { power: { address: [0x00, 0xff], on: 0x07, off: 0x06 }, layout: 'full44' }, roomId: salon.id, state: { on: true, rgb: { r: 255, g: 128, b: 0 } }, addedAt: now + 2 });
      await saveDevice({ key: 'demo:lit', name: n.lit, family: 'wled', transport: 'wifi', rawName: 'WLED-Lit', address: '10.0.2.99', roomId: chambre.id, state: { on: true, rgb: { r: 140, g: 60, b: 255 }, brightness: 60 }, addedAt: now + 3 });
      await saveDevice({ key: 'demo:bureau', name: n.bureau, family: 'elk-bledom', transport: 'ble', rawName: 'ELK-BLE', address: 'demo4', roomId: chambre.id, state: { on: false, rgb: { r: 255, g: 220, b: 180 } }, addedAt: now + 4 });
      // Ruban à pixels (OpenBeken) en ambiance Aurore, avec une création dessinée pour l'éditeur ; ampoule Hue en Cocooning.
      const drawing = toFullStrip({ ...DEFAULTS, style: 'motif', mode: 'flow', cell: 1, colors: rainbow(42, 14) }, 84);
      await saveDevice({ key: 'demo:pixels', name: n.wall, family: 'openbeken', transport: 'wifi', rawName: 'obkDEMO', address: '10.0.2.98', roomId: salon.id, meta: { pixels: '84', length: '84', creation: encodeCreation(drawing) }, state: { on: true, brightness: 100, effect: 'obk-amb:aurora' }, addedAt: now + 6 });
      await saveDevice({ key: 'demo:lamp', name: n.lamp, family: 'hue', transport: 'wifi', rawName: n.lamp, address: '10.0.2.97', roomId: chambre.id, meta: { user: 'demo', light: '1', product: 'Hue color lamp', color: '1', ct: '1' }, state: { on: true, brightness: 75, kelvin: 2700, rgb: kelvinToRgb(2700) }, addedAt: now + 7 });
      await saveDevice({ key: 'demo:tuya', name: n.tuya, family: 'tuya', transport: 'wifi', rawName: 'Appareil Tuya', address: '192.168.1.78', addedAt: now + 5 });
      if (favs) {
        // Une ambiance de pièce retenue et mise en favori : elle passe en tête des ambiances du salon.
        const scene = captureScene(salon.id, n.cine, getDevices().filter((d) => d.roomId === salon.id), 'demo-cine');
        await removeScene(scene.id);
        await saveScene(scene);
        if (!getFavorites().includes(sceneFav(scene.id))) await toggleFavorite(sceneFav(scene.id));
        router.replace('/');
        return;
      }
      if (timers) {
        // Salon au coucher du soleil −30 min jusqu'à 23 h, chambre au lever −30 min (Paris).
        await setDemoPlace({ lat: 48.9, lon: 2.4 });
        await saveTimer({ id: 'demo-1', kind: 'room', target: salon.id, onAt: 16 * 60 + 26, onSun: { kind: 'set', offset: -30 }, offAt: 23 * 60, days: ALL_DAYS, scene: 'cosy', enabled: true });
        await saveTimer({ id: 'demo-2', kind: 'room', target: chambre.id, onAt: 8 * 60 + 12, onSun: { kind: 'rise', offset: -30 }, offAt: 9 * 60, days: 0b0011111, enabled: true });
        await saveTimer({ id: 'demo-3', kind: 'device', target: 'demo:pixels', onAt: 21 * 60, offAt: 30, days: 0b1100000, scene: 'party', enabled: true });
        router.replace('/');
        router.push('/timers');
        return;
      }
      if (creation) {
        // Le néon mural joue la création dessinée : « Créer mon ambiance » s'ouvre dessus.
        await rememberState('demo:pixels', { effect: CREATION_EFFECT_ID, on: true });
        router.replace('/');
        router.push('/motif/demo:pixels');
        return;
      }
      if (wifi) {
        // Lumière OpenBeken sortie d'usine (son petit réseau) et un ruban déjà ajouté, loin.
        await saveDevice({ key: 'ble:demo:coin', name: n.coin, family: 'elk-bledom', transport: 'ble', rawName: 'MELK-OA21   92', address: 'demo5', roomId: chambre.id, state: { on: false, rgb: { r: 255, g: 0, b: 140 } }, addedAt: now + 8 });
        const waiting = showDemoNetworks([
          { ssid: 'OpenBK7231N_1A2B3C4D', frequency: 2437, level: -42, secure: false },
          { ssid: n.box, frequency: 2412, level: -50, secure: true },
          { ssid: `${n.box}-5G`, frequency: 5180, level: -48, secure: true },
          { ssid: n.voisin, frequency: 2462, level: -71, secure: true },
          { ssid: n.invites, frequency: 2412, level: -55, secure: true },
          { ssid: 'Studio', frequency: 2437, level: -78, secure: true },
          { ssid: `${n.voisin}-2`, frequency: 2462, level: -82, secure: true },
        ]);
        showDemoScan([{ key: 'ble:demo:coin', family: 'elk-bledom', confidence: 'sure', transport: 'ble', rawName: 'MELK-OA21   92', address: 'demo5', rssi: -88 }], waiting);
        router.replace('/');
        router.push('/add');
        return;
      }
      if (scan) {
        showDemoScan([
          { key: 'ble:BE:16:F8:22:0A:31', family: 'elk-bledom', confidence: 'sure', transport: 'ble', rawName: 'ELK-BLEDOM', address: 'BE:16:F8:22:0A:31', rssi: -58 },
          { key: 'wifi:yeelight:demo', family: 'yeelight', confidence: 'sure', transport: 'wifi', rawName: 'Yeelight', address: '192.168.1.33', model: 'color4' },
          { key: 'wifi:govee:demo', family: 'govee-lan', confidence: 'sure', transport: 'wifi', rawName: 'Govee H6159', address: '192.168.1.31', model: 'H6159' },
          { key: 'wifi:wled:demo', family: 'wled', confidence: 'sure', transport: 'wifi', rawName: 'WLED-Bureau', address: '192.168.1.40' },
          { key: 'hue-bridge:demo', family: 'hue-bridge', confidence: 'sure', transport: 'wifi', rawName: 'Philips Hue', address: '192.168.1.20', meta: { bridge: 'DEMO' } },
          { key: 'wifi:nanoleaf:demo', family: 'nanoleaf', confidence: 'sure', transport: 'wifi', rawName: 'Shapes 4A1B', address: '192.168.1.50', model: 'NL42' },
          { key: 'ble:FF:FF:10:4C:7E:02', family: 'sp110e', confidence: 'sure', transport: 'ble', rawName: 'SP110E', address: 'FF:FF:10:4C:7E:02', rssi: -74 },
          { key: 'wifi:192.168.1.78', family: 'tuya', confidence: 'probable', transport: 'wifi', rawName: 'Tuya 3.3', address: '192.168.1.78' },
        ]);
        router.replace('/');
        router.push('/add');
        return;
      }
      router.replace('/');
    })().catch((e: unknown) => console.warn('dev-seed', e));
  }, [scan, wifi, creation, widgets, timers, favs]);
  return (
    <View style={[styles.screen, { alignItems: 'center', justifyContent: 'center' }]}>
      <Text style={styles.text}>Démo…</Text>
    </View>
  );
}
