#!/bin/bash
# Builds the Android app with the tools in the Android SDK: no Gradle and no libraries.
#   APP_VERSION   the version, such as 1.3.12        VERSION_CODE  a number that grows with every release
#   UPDATE_REPO   where "Check for updates" looks    ANDROID_KEY   "password:base64 of a PKCS12 key store", never kept in the code
# Makes Newspaper-Reader.apk (or Newspaper-Reader-unsigned.apk without a key), and with TEST=1 also reader-test.apk for the emulator.
set -euo pipefail; cd "$(dirname "$0")"
: "${APP_VERSION:?}" "${VERSION_CODE:?}" "${UPDATE_REPO:?}" "${ANDROID_HOME:?}"
API=36; MIN=29
TOOLS=$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | grep -E '^3[5-9]\.[0-9.]+$' | sort -V | tail -1); JAR=$ANDROID_HOME/platforms/android-$API/android.jar
[ -f "$JAR" ] || { echo "Android $API isn't installed"; exit 1; }
./prepare-web.sh
rm -rf build; mkdir -p build/gen/reader build/classes build/dex
printf 'package reader;\n\nfinal class Built {\n    static final String VERSION = "%s", REPO = "%s";\n}\n' "$APP_VERSION" "$UPDATE_REPO" > build/gen/reader/Built.java
javac -Xlint:all,-serial,-options,-deprecation,-classfile -encoding UTF-8 --release 17 -cp "$JAR" -d build/classes build/gen/reader/*.java src/reader/*.java
"$TOOLS/d8" --release --lib "$JAR" --min-api $MIN --output build/dex $(find build/classes -name '*.class')
"$TOOLS/aapt2" compile --dir res -o build/res.zip
pack() {      # pack out.apk folder-with-assets extra-aapt2-options
  local out=$1 assets=$2; shift 2
  "$TOOLS/aapt2" link -I "$JAR" --manifest AndroidManifest.xml -A "$assets" --min-sdk-version $MIN --target-sdk-version $API --version-code "$VERSION_CODE" --version-name "$APP_VERSION" "$@" -o build/part.apk build/res.zip
  (cd build/dex && zip -q ../part.apk classes.dex); "$TOOLS/zipalign" -f -P 16 4 build/part.apk "$out"; rm build/part.apk
}
pack Newspaper-Reader-unsigned.apk app
rm -f Newspaper-Reader.apk
if [ -n "${ANDROID_KEY:-}" ]; then
  (umask 077; printf '%s' "${ANDROID_KEY#*:}" | tr -d ' \r\n' | base64 -d > build/key.p12); export KEY_PASS="${ANDROID_KEY%%:*}"
  "$TOOLS/apksigner" sign --ks build/key.p12 --ks-type PKCS12 --ks-pass env:KEY_PASS --out Newspaper-Reader.apk Newspaper-Reader-unsigned.apk; rm -f build/key.p12 Newspaper-Reader.apk.idsig
  "$TOOLS/apksigner" verify --print-certs Newspaper-Reader.apk | grep -i 'SHA-256' | head -1; rm Newspaper-Reader-unsigned.apk
fi
if [ -n "${TEST:-}" ]; then      # the same program, open to the test on the emulator
  # it also trusts the certificate of the pretend AI service that the test runs (tests/pretend-cloud.py)
  [ -f ../tests/pretend.pem ] || ../tests/pretend-cloud.py --certificate
  mkdir -p build/test-res/raw build/test-res/xml; cp ../tests/pretend.pem build/test-res/raw/pretend.pem
  printf '<network-security-config><base-config cleartextTrafficPermitted="false"><trust-anchors><certificates src="system"/><certificates src="@raw/pretend"/></trust-anchors></base-config></network-security-config>' > build/test-res/xml/network.xml
  "$TOOLS/aapt2" compile --dir build/test-res -o build/test-res.zip
  pack build/test.apk app --debug-mode --auto-add-overlay -R build/test-res.zip
  keytool -genkeypair -keystore build/test.p12 -storetype PKCS12 -storepass testtest -alias t -keyalg RSA -keysize 2048 -dname CN=test 2>/dev/null
  "$TOOLS/apksigner" sign --ks build/test.p12 --ks-type PKCS12 --ks-pass pass:testtest --out reader-test.apk build/test.apk; rm -f reader-test.apk.idsig
fi
ls -la *.apk
