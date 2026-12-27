"""Agrega a AndroidManifest.xml lo que Colita necesita:
micrófono (dictado y modo En vivo), cámara (escáner, traducir, identificar, códigos), vibración
y la visibilidad de los servicios de voz de Android 11+."""
import re, sys
p = sys.argv[1]
s = open(p, encoding='utf-8').read()

perms = ['android.permission.CAMERA', 'android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS', 'android.permission.VIBRATE', 'android.permission.INTERNET',
         'android.permission.POST_NOTIFICATIONS', 'android.permission.RECEIVE_BOOT_COMPLETED',
         'android.permission.CALL_PHONE', 'android.permission.ANSWER_PHONE_CALLS', 'android.permission.READ_PHONE_STATE',
         'android.permission.READ_CONTACTS', 'com.android.alarm.permission.SET_ALARM',
         'android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_MICROPHONE', 'android.permission.WAKE_LOCK',
         'android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS']
for perm in perms:
    if perm not in s:
        s = s.replace('<application', f'<uses-permission android:name="{perm}" />\n    <application', 1)

if 'android.hardware.telephony' not in s:
    s = s.replace('<application', '<uses-feature android:name="android.hardware.telephony" android:required="false" />\n    <application', 1)

if 'android.hardware.camera' not in s:
    s = s.replace('<application', '<uses-feature android:name="android.hardware.camera" android:required="false" />\n    <application', 1)

if 'android.speech.RecognitionService' not in s:
    q = '''    <queries>
        <intent><action android:name="android.speech.RecognitionService" /></intent>
        <intent><action android:name="android.intent.action.TTS_SERVICE" /></intent>
    </queries>
'''
    s = s.replace('</manifest>', q + '</manifest>')

# v2.7: servicio que escucha «Colita» (micrófono en primer plano)
if 'WakeService' not in s:
    s = s.replace('</application>', '    <service android:name=".WakeService" android:exported="false" android:foregroundServiceType="microphone" />\n    </application>', 1)

# v2.6: Android 11+ oculta las demás apps; esto deja a Colita verlas y abrirlas
if 'colita-visibilidad' not in s:
    q2 = '''    <!-- colita-visibilidad -->
    <queries>
        <intent><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.LAUNCHER" /></intent>
        <intent><action android:name="android.intent.action.VIEW" /><data android:scheme="tel" /></intent>
        <intent><action android:name="android.intent.action.VIEW" /><data android:scheme="https" /></intent>
        <intent><action android:name="android.media.action.STILL_IMAGE_CAMERA" /></intent>
        <intent><action android:name="android.media.action.VIDEO_CAMERA" /></intent>
        <intent><action android:name="android.media.action.MEDIA_PLAY_FROM_SEARCH" /></intent>
        <intent><action android:name="android.intent.action.SET_ALARM" /></intent>
        <intent><action android:name="android.intent.action.SET_TIMER" /></intent>
        <package android:name="com.whatsapp" />
        <package android:name="com.whatsapp.w4b" />
        <package android:name="com.google.android.apps.youtube.music" />
        <package android:name="com.google.android.youtube" />
        <package android:name="com.spotify.music" />
        <package android:name="com.google.android.apps.maps" />
    </queries>
'''
    s = s.replace('</manifest>', q2 + '</manifest>')

# v2.5: Colita aparece en "Compartir" de WhatsApp, Galería, Archivos, etc. (fotos, PDF y documentos de Office)
# v3.0: también audios (notas de voz) y texto o enlaces
MIMES = ['image/*', 'audio/*', 'text/plain', 'application/pdf', 'application/msword',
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
