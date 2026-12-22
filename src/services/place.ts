/**
 * Position approximative, pour les horaires au lever ou au coucher du soleil. Demandée une seule fois, à ce moment-là,
 * arrondie à un dixième de degré (une dizaine de kilomètres) et gardée sur le téléphone.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PermissionsAndroid, Platform } from 'react-native';

import native from '../../modules/led-strip-native/src';
import { isPlace, type Place } from '../core/sun';
import { safeParse } from './safeParse';
import { getStored } from './storage';

const KEY = 'ledstrip.place.v1';
let place: Place | undefined;
let loading: Promise<void> | undefined;

export const loadPlace = (): Promise<void> =>
  (loading ??= getStored(KEY).then((text) => {
    const saved = text === null ? undefined : safeParse<unknown>(text, undefined);
    if (isPlace(saved)) place = saved;
  }));
export const getPlace = (): Place | undefined => place;
/** Le téléphone sait donner sa position (Android). */
export const canLocate = Platform.OS === 'android' && !!native?.approxPlace;

const round = (x: number): number => Math.round(x * 10) / 10;

/** Demande l'autorisation puis la position : `denied` (refusée) ou `none` (localisation coupée, rien trouvé). */
export async function locate(): Promise<'ok' | 'denied' | 'none'> {
  if (!canLocate) return 'none';
  const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION).catch(() => 'denied');
  if (res !== PermissionsAndroid.RESULTS.GRANTED) return 'denied';
  const found = await native!.approxPlace!().catch(() => null);
  if (!found) return 'none';
  place = { lat: round(found[0]), lon: round(found[1]) };
  await AsyncStorage.setItem(KEY, JSON.stringify(place));
  return 'ok';
}

/** Développement seulement (captures du store) : une position donnée, sans rien demander. */
export async function setDemoPlace(demo: Place): Promise<void> {
  place = demo;
  await AsyncStorage.setItem(KEY, JSON.stringify(place));
}
