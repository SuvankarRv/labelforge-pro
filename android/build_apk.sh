#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="$SDK/build-tools/35.0.0"
PLATFORM_JAR="$SDK/platforms/android-35/android.jar"
WORK="$APP_DIR/build"
OUT_APK="${1:-/home/antigravity/CropMate.apk}"
KEYSTORE="${CROPMATE_KEYSTORE:-$HOME/.android/cropmate-release.jks}"
KEY_ALIAS="${CROPMATE_KEY_ALIAS:-cropmate}"
STORE_PASS="${CROPMATE_KEYSTORE_PASS:-}"
if [ -z "$STORE_PASS" ]; then
  echo "Error: set CROPMATE_KEYSTORE_PASS environment variable to sign the APK." >&2
  exit 1
fi

rm -rf "$WORK"
mkdir -p "$WORK/gen" "$WORK/classes" "$WORK/dex" "$WORK/res_compiled"

# Ensure signing keystore exists
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v -keystore "$KEYSTORE" -alias "$KEY_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$STORE_PASS" -keypass "$STORE_PASS" \
    -dname "CN=CropMate, OU=OpenSource, O=Suvankar, C=IN"
fi

# 1. Compile Android resources
"$BUILD_TOOLS/aapt2" compile --dir "$APP_DIR/res" -o "$WORK/res_compiled/res.zip"

# 2. Link resources + AndroidManifest + assets -> base unsigned APK + R.java
"$BUILD_TOOLS/aapt2" link \
  -o "$WORK/unsigned.apk" \
  -I "$PLATFORM_JAR" \
  --manifest "$APP_DIR/AndroidManifest.xml" \
  --java "$WORK/gen" \
  -A "$APP_DIR/assets" \
  "$WORK/res_compiled/res.zip" \
  --auto-add-overlay

# 3. Compile Java sources
javac --release 11 -cp "$PLATFORM_JAR" -d "$WORK/classes" \
  $(find "$APP_DIR/src" "$WORK/gen" -name "*.java")

# 4. Convert bytecode to classes.dex
"$BUILD_TOOLS/d8" --lib "$PLATFORM_JAR" --min-api 24 --output "$WORK/dex" \
  $(find "$WORK/classes" -name "*.class")

# 5. Add classes.dex into APK
(cd "$WORK/dex" && zip -q "$WORK/unsigned.apk" classes.dex)

# 6. Align APK
"$BUILD_TOOLS/zipalign" -f -p 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"

# 7. Sign APK (v1 + v2 + v3)
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$STORE_PASS" \
  --key-pass "pass:$STORE_PASS" \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --out "$OUT_APK" \
  "$WORK/aligned.apk"

# 8. Verify APK signature & metadata
"$BUILD_TOOLS/apksigner" verify --verbose "$OUT_APK"
"$BUILD_TOOLS/aapt2" dump badging "$OUT_APK" | head -n 12
ls -lh "$OUT_APK"
