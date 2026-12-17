#!/usr/bin/env bash
# Host-Test von Knopfgesten, Kopplungsautomat, Anti-Replay und BLE-Rahmen ohne Hardware. Braucht nur g++ (C++17).
# Laeuft zusammen mit den uebrigen Firmware-Host-Tests (Knopf, Tipp-Auftrag), damit Aenderungen an
# ButtonPress.h deren bisherige Faelle nicht still brechen.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$(mktemp -d)"
g++ -std=c++17 -Wall -Wextra -I "$HERE/stub" -I "$HERE/../../bridge/bridge_s2" "$HERE/pairing_test.cpp" -o "$OUT/pairing_test"
"$OUT/pairing_test"
# PairingStore.h (Verwalter, Gaeste, Lebensdauer, atomares Speichern) mit nachgebildetem LittleFS und SHA-256
# (storestub/); ECDH wird dort nicht gebraucht, das prueft der Serial-Selbsttest am Geraet.
g++ -std=c++17 -Wall -Wextra -I "$HERE/storestub" -I "$HERE/../../bridge/bridge_s2" "$HERE/pairing_store_test.cpp" -o "$OUT/pairing_store_test"
"$OUT/pairing_store_test"
bash "$HERE/../button/run.sh"
bash "$HERE/../typejob/run.sh"
