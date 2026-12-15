#!/bin/sh
set -eu

# Artwork and sizing: .agents/notes/workbench/appearance/slate-logo-redesign.md
cd "$(dirname "$0")/.."
assets=resources/macos
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

xcrun actool "$assets/JanusX.icon" --compile "$scratch" --app-icon JanusX \
  --include-all-app-icons --platform macosx --target-device mac --minimum-deployment-target 15.0 \
  --output-partial-info-plist "$scratch/info.plist" --output-format human-readable-text --warnings

# The catalog's Mac renditions include the system margins and all ten standard/Retina sizes.
iconutil -c iconset -o "$scratch/JanusX.iconset" "$scratch/Assets.car" JanusX
iconutil -c icns -o "$scratch/icon.icns" "$scratch/JanusX.iconset"
cp "$scratch/icon.icns" resources/icon.icns
cp "$scratch/Assets.car" "$assets/Assets.car"
cp "$scratch/JanusX.iconset/icon_512x512@2x.png" "$assets/dock-icon.png"
