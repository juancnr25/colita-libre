"""v2.7: agrega Vosk (reconocimiento de voz sin internet) a la app de Android.
- dependencia vosk-android (con jna como aar, que es lo que pide Android)
- solo arm64-v8a: el modelo y las librerías nativas pesan, y todo teléfono actual es de 64 bits"""
import sys, re, pathlib
p = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'android/app/build.gradle')
s = p.read_text(encoding='utf-8')
if 'vosk-android' not in s:
    dep = """    implementation('com.alphacephei:vosk-android:0.3.47') { exclude group: 'net.java.dev.jna' }
    implementation 'net.java.dev.jna:jna:5.13.0@aar'
"""
    m = re.search(r'^dependencies\s*\{\s*\n', s, re.M)
    if not m: sys.exit('no encontré el bloque dependencies en build.gradle')
    s = s[:m.end()] + dep + s[m.end():]
if "abiFilters" not in s:
    m = re.search(r'^(\s*)defaultConfig\s*\{\s*\n', s, re.M)
    if not m: sys.exit('no encontré defaultConfig en build.gradle')
    ind = m.group(1) + '    '
    s = s[:m.end()] + f"{ind}ndk {{ abiFilters 'arm64-v8a' }}\n" + s[m.end():]
if 'COLITA_KS' not in s:
    # v2.7.3: firma explicita. Antes se confiaba en ~/.android/debug.keystore y Gradle generaba una clave nueva en cada compilacion.
    m = re.search(r'^android\s*\{[ \t]*\n', s, re.M)
    if not m: sys.exit('no encontre el bloque android en build.gradle')
    blk = """    signingConfigs {
        debug {
            def colitaKs = System.getenv('COLITA_KS')
            if (colitaKs) { storeFile file(colitaKs); storePassword 'android'; keyAlias 'androiddebugkey'; keyPassword 'android' }
        }
    }
"""
    s = s[:m.end()] + blk + s[m.end():]
p.write_text(s, encoding='utf-8')
print('build.gradle parchado:', p)
