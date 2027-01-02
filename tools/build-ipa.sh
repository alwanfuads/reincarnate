#!/usr/bin/env bash
# Builds the iPhone app on a Mac: tools/build-ipa.sh <file.ipa>, or `simulator <folder>` for the simulator.
# The .ipa is not signed: whoever installs it signs it with an Apple account of their own, or a paid one goes here later.
set -euo pipefail
cd "$(dirname "$0")/.."
read -r version number < <(node -p "const r = require('./app/release.json'); r.version + ' ' + (r.ios ?? 1)")
npm run sync:ios -w app
out="$(mktemp -d)"
sdk=iphoneos; where='generic/platform=iOS'
if [ "$1" = simulator ]; then sdk=iphonesimulator; where='generic/platform=iOS Simulator'; fi
xcodebuild -project app/ios/App/App.xcodeproj -scheme App -configuration Release -sdk "$sdk" -destination "$where" -derivedDataPath "$out" -quiet \
  MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$number" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= build
app="$out/Build/Products/Release-$sdk/App.app"
if [ "$1" = simulator ]; then mkdir -p "$2"; cp -R "$app" "$2/"; exit; fi
mkdir "$out/Payload"
cp -R "$app" "$out/Payload/"
mkdir -p "$(dirname "$1")"
file="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
(cd "$out" && zip -qry "$file" Payload)
