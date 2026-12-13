#!/usr/bin/env bash
# Release GitHub de la version en cours (app.json) avec l'APK libre signé, une fois la version publiée sur le Play Store.
#
#   tools/release_github.sh            → construit l'APK libre, le signe, crée l'étiquette vX.Y.Z et la Release
#
# APK libre (LSR_FLAVOR=libre : sans service Google, lecteur QR ZXing), signé avec la clé d'envoi du studio
# (~/Dev/Utils/keystore/led-strip-remote-upload.env). Notes : store/metadata/android/en-US/changelogs/<versionCode>.txt.
# Public : à lancer seulement avec l'accord de Guillaume. Le projet revient sur la variante Play à la fin.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(node -p "require('./app.json').expo.version")
CODE=$(node -p "require('./app.json').expo.android.versionCode")
TAG="v$VERSION"
APK="export/UniversalLEDStripRemote-$VERSION-libre.apk"
NOTES_SRC="store/metadata/android/en-US/changelogs/$CODE.txt"
BT="$HOME/Android/Sdk/build-tools/$(ls "$HOME/Android/Sdk/build-tools" | sort -V | tail -1)"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

[ -z "$(git status --porcelain -- src app.json package.json)" ] || { echo "Changements non commités dans src/ ou app.json : commiter d'abord."; exit 1; }
[ -f "$NOTES_SRC" ] || { echo "Notes manquantes : $NOTES_SRC"; exit 1; }
gh release view "$TAG" >/dev/null 2>&1 && { echo "La Release $TAG existe déjà."; exit 1; }

# Build lourd : sous le verrou commun, Gradle sans démon.
flock "$HOME/Dev/.verrou-lourd" bash -c '
  set -e
  LSR_FLAVOR=libre pnpm prebuild >/dev/null
  cd android
  ./gradlew assembleRelease --no-daemon --max-workers=4 -Dorg.gradle.workers.max=4 -q
  ./gradlew --stop >/dev/null 2>&1 || true
'
cp android/app/build/outputs/apk/release/app-release-unsigned.apk "$TMP/unsigned.apk"
flock "$HOME/Dev/.verrou-lourd" pnpm prebuild >/dev/null   # retour à la variante Play

# shellcheck disable=SC1091
source "$HOME/Dev/Utils/keystore/led-strip-remote-upload.env"
"$BT/zipalign" -f -p 4 "$TMP/unsigned.apk" "$TMP/aligned.apk"
"$BT/apksigner" sign --ks "$LSR_UPLOAD_STORE_FILE" --ks-key-alias "$LSR_UPLOAD_KEY_ALIAS" \
  --ks-pass env:LSR_UPLOAD_STORE_PASSWORD --key-pass env:LSR_UPLOAD_KEY_PASSWORD --out "$APK" "$TMP/aligned.apk"
"$BT/apksigner" verify "$APK"

{
  cat "$NOTES_SRC"
  echo
  echo "---"
  echo
  echo "**APK**: \`$(basename "$APK")\` is the libre build (no Google services, open-source QR reader), the flavor prepared for F-Droid. It is signed with the Rollando Studio key, so it cannot update an install from Google Play (and vice versa): uninstall first to switch."
  echo
  echo "Also on Google Play: https://play.google.com/store/apps/details?id=com.rollandostudio.ledstripremote"
} > "$TMP/notes.md"

git tag -a "$TAG" -m "Version $VERSION (code $CODE)"
git push origin "$TAG"
gh release create "$TAG" "$APK" --title "$VERSION" --notes-file "$TMP/notes.md" --verify-tag
