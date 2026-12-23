#!/bin/bash
# Stages unsigned artifacts. The separate signing workflow owns all identity and notary operations.
set -euo pipefail
cd "$(dirname "$0")"
[[ "$(uname -s)" == Darwin ]]
case "$(uname -m)" in
  arm64) arch=arm64; cpu=arm64; opts=(); target=darwin-arm64 ;;
  x86_64) arch=x64; cpu=x86_64; opts=(--baseline); target=darwin-x64-baseline ;;
  *) exit 1 ;;
esac
case "${1:-release}" in
  dev) profile=debug; cargo_args=(); suffix=.rune-dev ;;
  release) profile=release; cargo_args=(--release); suffix="" ;;
  *) exit 1 ;;
esac
version=$(bun -p 'require("./package.json").version')
grep -Fxq "version = \"$version\"" ../desktop/apps/cowork/Cargo.toml
export OPENCODE_VERSION="$version" OPENCODE_CHANNEL=prod OPENCODE_TARGET="$target"
export OPENCODE_RUNE_BUNDLE_ID="com.trustedrouter.cowork.opencodedesktop$suffix"
export OPENCODE_RUNE_URL_SCHEME="trustedcowork"
export OPENCODE_RUNE_VERSION="$version"
(cd ../cli && bun run script/build.ts --single --skip-web-ui --skip-install ${opts[@]+"${opts[@]}"})
engine="../cli/dist/cli-$target/bin/opencode"
bun run build
(cd ../desktop && cargo build --locked -p trusted-cowork ${cargo_args[@]+"${cargo_args[@]}"})
bun confidential-runtime-smoke.ts "$engine"
stage="$(mktemp -d "${TMPDIR:-/tmp}/cowork-stage.XXXXXX")"
app="$stage/Trusted Cowork.app"
bin="$app/Contents/MacOS"
mkdir -p "$bin" "$app/Contents/Resources"
install -m755 "../desktop/target/$profile/trusted-cowork" "$bin/Trusted Cowork"
install -m755 "$engine" "$bin/cowork-engine"
install -m755 dist/cowork-host "$bin/cowork-host"
for binary in "$bin"/*; do
  [[ "$(lipo -archs "$binary")" == "$cpu" ]]
done
install -m644 ../desktop/apps/desktop/assets/nyte.icns "$app/Contents/Resources/Cowork.icns"
plist="$app/Contents/Info.plist"
plutil -create xml1 "$plist"
field() { plutil -insert "$1" -string "$2" "$plist"; }
field CFBundleIdentifier "com.trustedrouter.cowork.opencodedesktop$suffix"
field CFBundleName "TrustedCowork"
field CFBundleDisplayName "TrustedCowork"
field CFBundleExecutable "Trusted Cowork"
field CFBundlePackageType "APPL"
field CFBundleIconFile "Cowork"
field CFBundleShortVersionString "${version%%-*}"
field CFBundleVersion "${version##*.}"
field LSMinimumSystemVersion "14.0"
plutil -insert NSHighResolutionCapable -bool YES "$plist"
plutil -lint "$plist"
dest="dist/$profile-$arch"
mkdir -p "$dest"
if [[ -e "$dest/Trusted Cowork.app" ]]; then
  mv "$dest/Trusted Cowork.app" "$stage/previous.app"
fi
mv "$app" "$dest/Trusted Cowork.app"
printf 'Staged %s/Trusted Cowork.app (%s)\n' "$dest" "$version"
