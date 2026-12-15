#!/bin/sh
# Controlla la firma della release macOS. Senza la firma dell'intero
# pacchetto macOS non chiede il permesso Rete locale e l'app non trova la
# stampante (vedi src-tauri/tests/bundle.rs).
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
app="${1:-$root/src-tauri/target/release/bundle/macos/PrintDesk.app}"

fail() {
  echo "Firma non valida: $1" >&2
  exit 1
}

[ -d "$app" ] || fail "manca il pacchetto $app (prima: pnpm build:mac)"

info=$(codesign -dv "$app" 2>&1) || fail "codesign non legge $app"

printf '%s\n' "$info" | grep -qxF 'Identifier=com.printdesk.app' ||
  fail "l'identità non è com.printdesk.app: il pacchetto è firmato solo dal linker"
if printf '%s\n' "$info" | grep -q 'Info.plist=not bound'; then
  fail "l'Info.plist non è legato alla firma: macOS non chiederà il permesso Rete locale"
fi
printf '%s\n' "$info" | grep -q '^Info.plist entries=' || fail "la firma non contiene l'Info.plist"
printf '%s\n' "$info" | grep -q 'flags=.*runtime' || fail "manca l'hardened runtime"
codesign --verify --strict --deep "$app" 2>&1 || fail "codesign --verify --strict --deep non passa"

echo "Firma ok: $app"
printf '%s\n' "$info" | grep -E '^(Identifier|Info.plist|CodeDirectory|Signature)'
