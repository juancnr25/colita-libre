"""Agrega a AndroidManifest.xml lo que Colita necesita:
micrófono (dictado y modo En vivo), cámara (escáner, traducir, identificar, códigos), vibración
y la visibilidad de los servicios de voz de Android 11+."""
import re, sys
p = sys.argv[1]
s = open(p, encoding='utf-8').read()

perms = ['android.permission.CAMERA', 'android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS', 'android.permission.VIBRATE', 'android.permission.INTERNET',
         'android.permission.POST_NOTIFICATIONS', 'android.permission.RECEIVE_BOOT_COMPLETED']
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

# v2.5: Colita aparece en "Compartir" de WhatsApp, Galería, Archivos, etc. (fotos, PDF y documentos de Office)
MIMES = ['image/*', 'application/pdf', 'application/msword',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation']
if 'android.intent.action.SEND_MULTIPLE' not in s:
    data = ''.join(f'\n                <data android:mimeType="{m}" />' for m in MIMES)
    flt = ''
    for act in ('android.intent.action.SEND', 'android.intent.action.SEND_MULTIPLE'):
        flt += f'''
            <intent-filter>
                <action android:name="{act}" />
                <category android:name="android.intent.category.DEFAULT" />{data}
            </intent-filter>'''
    i = s.find('</activity>')
    if i < 0: sys.exit('no encontré </activity> en el manifest')
    s = s[:i] + flt + '\n        ' + s[i:]

open(p, 'w', encoding='utf-8').write(s)
print('AndroidManifest parchado')
