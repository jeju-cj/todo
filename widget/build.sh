#!/bin/sh
# 사용: KEYSTORE=키파일 PASS_FILE=비밀번호파일 ./build.sh 결과.apk
# 우분투 패키지: aapt apksigner zipalign android-sdk-platform-23 dalvik-exchange fonts-nanum fonts-nanum-extra, JDK
set -eu
here=$(cd "$(dirname "$0")" && pwd)
jar=/usr/lib/android-sdk/platforms/android-23/android.jar
fonts=/usr/share/fonts/truetype/nanum
# 길게 눌러 설정(widgetFeatures)은 새 SDK의 속성이라, 리소스 묶기에만 Maven의 android-all을 쓴다
res_jar="$here/.cache/android-res.jar"
if [ ! -f "$res_jar" ]; then
  mkdir -p "$here/.cache"
  curl -sSfL -o "$res_jar.part" https://repo.maven.apache.org/maven2/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
  mv "$res_jar.part" "$res_jar"
fi
tmp=$(mktemp -d)
mkdir "$tmp/assets" "$tmp/gen" "$tmp/classes"
cp "$here/../quotes.txt" "$tmp/assets/quotes.txt"
cp "$fonts/NanumMyeongjoBold.ttf" "$tmp/assets/myeongjo.ttf"
cp "$fonts/NanumPen.ttf" "$tmp/assets/pen.ttf"
cp "$fonts/NanumBrush.ttf" "$tmp/assets/brush.ttf"
cp "$fonts/NanumSquareRoundB.ttf" "$tmp/assets/round.ttf"
cp /usr/share/doc/fonts-nanum/copyright "$tmp/assets/FONTS-LICENSE.txt"
[ -f "$here/fonts/jua.ttf" ] || "$here/fonts.sh"
cp "$here"/fonts/* "$tmp/assets/"
aapt2 compile --dir "$here/res" -o "$tmp/res.zip"
aapt2 link -o "$tmp/base.apk" -I "$res_jar" --manifest "$here/AndroidManifest.xml" --java "$tmp/gen" -A "$tmp/assets" \
  --min-sdk-version 23 --target-sdk-version 34 --version-code 10 --version-name 4.3 "$tmp/res.zip"
javac -nowarn -encoding UTF-8 -source 8 -target 8 -bootclasspath "$jar" -d "$tmp/classes" $(find "$here/src" "$tmp/gen" -name '*.java')
dalvik-exchange --dex --output="$tmp/classes.dex" "$tmp/classes"
(cd "$tmp" && zip -q base.apk classes.dex)
zipalign -f 4 "$tmp/base.apk" "$tmp/aligned.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass "file:$PASS_FILE" --out "$1" "$tmp/aligned.apk"
rm -rf "$tmp"
