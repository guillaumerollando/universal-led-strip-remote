/**
 * Identifiant client de la connexion par QR code Smart Life (Tuya le donne à chaque intégration, ADR-005). Il est mis
 * à la construction, dans `.env.local` (hors du dépôt) : `EXPO_PUBLIC_TUYA_CLIENT_ID` et `EXPO_PUBLIC_TUYA_SCHEMA`.
 * Sans lui, l'appli reste entière : les appareils Tuya sont seulement reconnus, comme avant.
 *
 * iPhone : le build GitHub ne le reçoit pas, exprès. Sans l'autorisation « multicast » d'Apple, l'appli n'entend pas ces
 * lumières s'annoncer ; et piloter en AES demanderait de revoir la déclaration de chiffrement (ITSAppUsesNonExemptEncryption).
 */
export const TUYA_CLIENT_ID = process.env.EXPO_PUBLIC_TUYA_CLIENT_ID ?? '';
export const TUYA_SCHEMA = process.env.EXPO_PUBLIC_TUYA_SCHEMA ?? '';
export const TUYA_LINKABLE = !!TUYA_CLIENT_ID && !!TUYA_SCHEMA;
