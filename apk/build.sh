#!/bin/sh
# 사용: KEYSTORE=키파일 PASS_FILE=비밀번호파일 ./build.sh 결과.apk
# 우분투 패키지: aapt apksigner zipalign android-sdk-platform-23 dalvik-exchange, JDK
set -eu
here=$(cd "$(dirname "$0")" && pwd)
jar=/usr/lib/android-sdk/platforms/android-23/android.jar
tmp=$(mktemp -d)
aapt2 compile --dir "$here/res" -o "$tmp/res.zip"
aapt2 link -o "$tmp/base.apk" -I "$jar" --manifest "$here/AndroidManifest.xml" \
  --min-sdk-version 21 --target-sdk-version 34 --version-code 1 --version-name 1.0 "$tmp/res.zip"
javac -nowarn -source 8 -target 8 -bootclasspath "$jar" -d "$tmp/classes" $(find "$here/src" -name '*.java')
dalvik-exchange --dex --output="$tmp/classes.dex" "$tmp/classes"
(cd "$tmp" && zip -q base.apk classes.dex)
zipalign -f 4 "$tmp/base.apk" "$tmp/aligned.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass "file:$PASS_FILE" --out "$1" "$tmp/aligned.apk"
rm -rf "$tmp"
