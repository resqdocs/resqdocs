#!/usr/bin/env bash
# Prüft jedes Regex-Muster im Android-Code mit ICU, der Regex-Bibliothek von Android. Die JVM (Kotlin-Compiler,
# JVM-Tests) ist nachsichtiger: Build 44 stürzte beim Öffnen ab, weil ICU „[:;,]“ als POSIX-Eigenschaft las.
# Ohne g++ oder ICU-Header (z. B. am Mac ohne Homebrew-ICU) wird übersprungen; die Textprüfung in
# apps/pico-pwa/src/diagnostics/diagnosticsNative.test.ts greift trotzdem.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="$ROOT/apps/pico-pwa/android/app/src/main/java"
if command -v pkg-config >/dev/null && pkg-config --exists icu-i18n icu-uc; then
  ICU_FLAGS="$(pkg-config --cflags --libs icu-i18n icu-uc)"
elif [ -f /usr/include/unicode/regex.h ]; then
  ICU_FLAGS="-licui18n -licuuc"
else
  echo "übersprungen: ICU-Header fehlen"; exit 0
fi
command -v g++ >/dev/null || { echo "übersprungen: g++ fehlt"; exit 0; }
BIN="$(mktemp -d)/icu-regex-check"
g++ -O0 -o "$BIN" "$ROOT/scripts/android/icu-regex-check.cpp" $ICU_FLAGS
# Muster aus Regex("…")/safeRegex("…")/Pattern.compile("…"), Kotlin/Java-Escapes (\\ -> \) aufgelöst.
grep -rhoE '(Regex|safeRegex|Pattern\.compile)\("([^"\\]|\\.)*"' "$SRC" --include='*.kt' --include='*.java' \
  | sed -E 's/^(Regex|safeRegex|Pattern\.compile)\("//; s/"$//; s/\\\\/\\/g' | sort -u > "$BIN.txt"
COUNT=$(wc -l < "$BIN.txt" | tr -d ' ')
if "$BIN" < "$BIN.txt" > "$BIN.out"; then echo "ok: $COUNT Muster ICU-gültig"; else grep '^FEHLER' "$BIN.out"; exit 1; fi
