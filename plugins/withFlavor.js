// Variante de l'appli, choisie au prebuild par la variable d'environnement LSR_FLAVOR :
//   - « play » (par défaut) : version Google Play (lecteur de QR code de Google, fenêtre d'avis du Play Store) ;
//   - « libre » : version F-Droid, sans aucune bibliothèque non libre (QR code par ZXing, pas d'avis, lien GitHub).
// Écrit `lsrFlavor` dans android/gradle.properties (lu par modules/led-strip-native/android/build.gradle). Le JS
// demande la variante au module natif (`flavor()`), donc rien à fixer au moment du bundle.
const { withAndroidManifest, withGradleProperties } = require('expo/config-plugins');

const FLAVORS = ['play', 'libre'];

function flavor() {
  const value = (process.env.LSR_FLAVOR || 'play').trim();
  if (!FLAVORS.includes(value)) throw new Error(`LSR_FLAVOR inconnu : « ${value} » (play ou libre)`);
  return value;
}

module.exports = function withFlavor(config) {
  const value = flavor();
  config = withGradleProperties(config, (cfg) => {
    const item = cfg.modResults.find((p) => p.type === 'property' && p.key === 'lsrFlavor');
    if (item) item.value = value;
    else cfg.modResults.push({ type: 'property', key: 'lsrFlavor', value });
    return cfg;
  });
  if (value !== 'libre') return config;
  // Lecteur de ZXing : en portrait comme le reste de l'appli (il est déclaré en paysage par la bibliothèque).
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
    const app = manifest.application[0];
    app.activity = (app.activity || []).filter((a) => a.$['android:name'] !== 'com.journeyapps.barcodescanner.CaptureActivity');
    app.activity.push({
      $: {
        'android:name': 'com.journeyapps.barcodescanner.CaptureActivity',
        'android:screenOrientation': 'fullSensor',
        'tools:replace': 'screenOrientation',
      },
    });
    return cfg;
  });
};
