"""Agrega a AndroidManifest.xml lo que Colita necesita:
micrófono (dictado y modo En vivo), cámara (escáner, traducir, identificar, códigos), vibración
y la visibilidad de los servicios de voz de Android 11+."""
import re, sys
p = sys.argv[1]
s = open(p, encoding='utf-8').read()

perms = ['android.permission.CAMERA', 'android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS', 'android.permission.VIBRATE', 'android.permission.INTERNET']
for perm in perms:
    if perm not in s:
        s = s.replace('<application', f'<uses-permission android:name="{perm}" />\n    <application', 1)

if 'android.hardware.camera' not in s:
    s = s.replace('<application', '<uses-feature android:name="android.hardware.camera" android:required="false" />\n    <application', 1)

if 'android.speech.RecognitionService' not in s:
    q = '''    <queries>
        <intent><action android:name="android.speech.RecognitionService" /></intent>
        <intent><action android:name="android.intent.action.TTS_SERVICE" /></intent>
    </queries>
'''
    s = s.replace('</manifest>', q + '</manifest>')

open(p, 'w', encoding='utf-8').write(s)
print('AndroidManifest parchado')
