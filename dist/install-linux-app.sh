#!/bin/sh
# Installs the Planet X app for this Linux user (no root needed).
# It opens in its own window using Chromium, Chrome, Brave or Edge if one is installed,
# otherwise in your normal browser.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
BIN="$HOME/.local/bin"; APPS="$HOME/.local/share/applications"; ICONS="$HOME/.local/share/icons/hicolor"
mkdir -p "$BIN" "$APPS" "$ICONS"
ARCH="$(uname -m)"
if [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ]; then SRC="$HERE/planetx-arm64"; else SRC="$HERE/planetx"; fi
install -m 755 "$SRC" "$BIN/planetx"
cp -r "$HERE/icons/hicolor/." "$ICONS/"
sed "s#^Exec=.*#Exec=$BIN/planetx#" "$HERE/planetx.desktop" > "$APPS/planetx.desktop"
command -v update-desktop-database >/dev/null && update-desktop-database "$APPS" || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q "$ICONS" || true
echo "Planet X is installed. Find it in your apps menu, or run: $BIN/planetx"
