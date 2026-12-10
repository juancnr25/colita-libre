#!/usr/bin/env bash
# Prueba el analizador de órdenes de voz (Java puro) en cualquier computador con JDK.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
W="$(mktemp -d)"
mkdir -p "$W/colita/test" "$W/out"
sed 's/__PKG__/colita.test/' "$ROOT/scripts/VoiceCommands.java" > "$W/colita/test/VoiceCommands.java"
cp "$ROOT/tests/java/VoiceTest.java" "$W/colita/test/"
javac -encoding UTF-8 -d "$W/out" "$W"/colita/test/*.java
java -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp "$W/out" colita.test.VoiceTest
