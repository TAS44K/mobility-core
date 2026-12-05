#!/bin/bash
set -euo pipefail
umask 077

test "$(uname -m)" = aarch64
test "$(id -un)" = runner
grep -qx enabled /proc/sys/fs/binfmt_misc/rosetta

sdk_work="$RUNNER_TEMP/trackstar-android"
export ANDROID_HOME="$sdk_work/sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-arm64
export GRADLE_OPTS=-Dorg.gradle.caching=true
export PATH="$sdk_work/flutter/bin:$JAVA_HOME/bin:$PATH"
mkdir -p "$ANDROID_HOME/cmdline-tools" "$HOME/.gradle"
cp -R "$HOME/android-sdk-licenses/licenses" "$ANDROID_HOME/"

# Match the resource limits of the local unsigned pilot.
cat > "$HOME/.gradle/gradle.properties" <<'GRADLE'
org.gradle.jvmargs=-Xmx5g -XX:MaxMetaspaceSize=1536m -XX:ReservedCodeCacheSize=512m
org.gradle.workers.max=3
kotlin.compiler.execution.strategy=in-process
GRADLE

git -c advice.detachedHead=false clone --quiet --depth 1 --branch 3.44.1 \
  https://github.com/flutter/flutter.git "$sdk_work/flutter"
test "$(git -C "$sdk_work/flutter" rev-parse HEAD)" = 924134a44c189315be2148659913dda1671cbe99
flutter config --no-analytics
flutter --version

curl -fsSL --retry 0 --max-time 180 \
  https://dl.google.com/android/repository/commandlinetools-linux-17093898_latest.zip \
  -o "$sdk_work/command-line-tools.zip"
printf '%s  %s\n' 004febf4fc1c08a429c3a8bb9811ce5b48c69652 \
  "$sdk_work/command-line-tools.zip" | sha1sum -c -
unzip -q "$sdk_work/command-line-tools.zip" -d "$sdk_work"
mv "$sdk_work/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$ANDROID_HOME" --install \
  platform-tools 'platforms;android-36' 'build-tools;36.0.0'

flutter precache --android
# Flutter 3.44.1 fetches x86 Android AOT tools on Linux ARM but looks for an ARM path.
for android_arch in arm arm64 x64; do
  engine_dir="$sdk_work/flutter/bin/cache/artifacts/engine/android-${android_arch}-release"
  test -x "$engine_dir/linux-x64/gen_snapshot"
  mkdir -p "$engine_dir/linux-arm64"
  ln -s ../linux-x64/gen_snapshot "$engine_dir/linux-arm64/gen_snapshot"
done

bash tool/get_bundletool.sh
export BUNDLETOOL_JAR="$RUNNER_TEMP/bundletool-all-1.18.3.jar"
python3 tool/mobile_package.py android --app commuter --mode validation --number 1 --version 0.0.0
sha256sum release-artifacts/app-release.aab
