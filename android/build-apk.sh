#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
export PATH="/data/user/0/com.agy/files/usr/bin:/data/user/0/com.agy/files/usr/lib/jvm/java-17-openjdk/bin:$PATH"

ANDROID_JAR="/data/user/0/com.agy/files/usr/opt/android-sdk/platforms/android-34/android.jar"
BUILD_DIR="$SCRIPT_DIR/build"
ASSETS_WWW="$BUILD_DIR/assets/www"
KEYSTORE="$SCRIPT_DIR/kasirku.keystore"
OUT_APK="$BUILD_DIR/kasirku.apk"

if [ ! -f "$ANDROID_JAR" ]; then
  echo "ERROR: android.jar tidak ditemukan di $ANDROID_JAR"
  exit 1
fi

echo "==> 1. Build web bundle (dist/)"
cd "$ROOT_DIR"
npm run build

echo "==> 2. Menyiapkan folder build & assets/www"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/gen" "$BUILD_DIR/obj" "$BUILD_DIR/dex" "$ASSETS_WWW"
cp -r "$ROOT_DIR/dist/"* "$ASSETS_WWW/"

echo "==> 3. Compile Android resources (aapt2)"
aapt2 compile --dir "$SCRIPT_DIR/res" -o "$BUILD_DIR/res.zip"

echo "==> 4. Link manifest & assets (aapt2)"
aapt2 link \
  -I "$ANDROID_JAR" \
  --manifest "$SCRIPT_DIR/AndroidManifest.xml" \
  --java "$BUILD_DIR/gen" \
  -A "$BUILD_DIR/assets" \
  -o "$BUILD_DIR/unaligned.apk" \
  "$BUILD_DIR/res.zip"

echo "==> 5. Compile Java sources (javac)"
JAVA_FILES=$(find "$SCRIPT_DIR/src" "$BUILD_DIR/gen" -name "*.java")
javac -source 1.8 -target 1.8 -bootclasspath "$ANDROID_JAR" -d "$BUILD_DIR/obj" $JAVA_FILES

echo "==> 6. Convert bytecode ke DEX (d8)"
CLASS_FILES=$(find "$BUILD_DIR/obj" -name "*.class")
d8 --min-api 24 --lib "$ANDROID_JAR" --output "$BUILD_DIR/dex" $CLASS_FILES

echo "==> 7. Memasukkan classes.dex ke APK"
cp "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/unsigned.apk"
(cd "$BUILD_DIR/dex" && zip -q -r "$BUILD_DIR/unsigned.apk" classes.dex)

if [ ! -f "$KEYSTORE" ]; then
  echo "==> 8. Membuat keystore penandatanganan APK"
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -alias kasirku \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass kasirku123 -keypass kasirku123 \
    -dname "CN=KasirKu, OU=POS, O=KasirKu, L=Jakarta, S=DKI, C=ID"
fi

echo "==> 9. Menandatangani APK (apksigner)"
apksigner sign \
  --ks "$KEYSTORE" \
  --ks-key-alias kasirku \
  --ks-pass pass:kasirku123 \
  --key-pass pass:kasirku123 \
  --out "$OUT_APK" \
  "$BUILD_DIR/unsigned.apk"

apksigner verify --print-certs "$OUT_APK"
ls -lh "$OUT_APK"
echo "APK siap: $OUT_APK"
