"""Ajustes nativos para que Colita se vea igual en cualquier Android (probado pensando en Xiaomi / MIUI / HyperOS):
- textZoom 100: el tamaño de letra del sistema no agranda la app (Colita tiene su propio control de letra).
- Sin "modo oscuro forzado" de MIUI: ese modo invierte colores de la web y la deforma.
- Pantalla vertical fija y teclado que redimensiona la ventana.
- Atajos al mantener presionado el ícono: hablar, escribir, escanear y grabar."""
import re, sys, pathlib
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'android')

# 1) MainActivity
acts = list(root.glob('app/src/main/java/**/MainActivity.java'))
if acts:
    a = acts[0]; pkg = re.search(r'package\s+([\w.]+);', a.read_text()).group(1)
    a.write_text(f'''package {pkg};

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {{
    /* archivos recibidos con "Compartir" desde otras apps: se copian a la caché y la web los recoge con ColitaShare.take() */
    private final ArrayList<String> shared = new ArrayList<>();

    private class ShareBridge {{
        @JavascriptInterface
        public String take() {{
            synchronized (shared) {{
                StringBuilder sb = new StringBuilder("[");
                for (int i = 0; i < shared.size(); i++) {{ if (i > 0) sb.append(','); sb.append(shared.get(i)); }}
                sb.append(']'); shared.clear();
                return sb.toString();
            }}
        }}
        /* v3.0: atajo del ícono (mantener presionado): hablar, escribir, escanear o grabar */
        @JavascriptInterface
        public String ir() {{ String q = atajo; atajo = ""; return q; }}
    }}
    private volatile String atajo = "";

    @Override
    public void onCreate(Bundle savedInstanceState) {{
        super.onCreate(savedInstanceState);
        fixWebView();
        try {{ if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().addJavascriptInterface(new ShareBridge(), "ColitaShare"); }} catch (Throwable t) {{ }}
        try {{ if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().addJavascriptInterface(new ColitaPhone(this), "ColitaPhone"); }} catch (Throwable t) {{ }}
        takeIntent(getIntent());
    }}

    @Override
    protected void onNewIntent(Intent intent) {{
        super.onNewIntent(intent);
        setIntent(intent);
        takeIntent(intent);
    }}

    @SuppressWarnings("deprecation")
    private void takeIntent(Intent it) {{
        try {{
            if (it == null) return;
            String act = it.getAction();
            String q = it.getStringExtra("ir");
            if (q != null && q.matches("[a-z]{{2,20}}")) {{ atajo = q; it.removeExtra("ir"); avisar("window.__colitaIr&&window.__colitaIr()"); return; }}
            final ArrayList<Uri> uris = new ArrayList<>();
            if (Intent.ACTION_SEND.equals(act)) {{
                Uri u = it.getParcelableExtra(Intent.EXTRA_STREAM);
                if (u != null) uris.add(u);
            }} else if (Intent.ACTION_SEND_MULTIPLE.equals(act)) {{
                ArrayList<Uri> l = it.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (l != null) uris.addAll(l);
            }}
            if (uris.isEmpty()) {{   // v3.0: texto o enlace compartido
                CharSequence tx = Intent.ACTION_SEND.equals(act) ? it.getCharSequenceExtra(Intent.EXTRA_TEXT) : null;
                if (tx != null && tx.length() > 0) {{
                    JSONObject o = new JSONObject(); o.put("texto", tx.toString());
                    synchronized (shared) {{ shared.add(o.toString()); }}
                    it.setAction(Intent.ACTION_MAIN); avisar("window.__colitaShare&&window.__colitaShare()");
                }}
                return;
            }}
            it.setAction(Intent.ACTION_MAIN);
            new Thread(new Runnable() {{
                public void run() {{
                    for (Uri u : uris) copyShared(u);
                    avisar("window.__colitaShare&&window.__colitaShare()");
                }}
            }}).start();
        }} catch (Throwable t) {{ /* nunca impedir que la app abra */ }}
    }}

    private void avisar(final String js) {{
        runOnUiThread(new Runnable() {{ public void run() {{
            try {{ getBridge().getWebView().evaluateJavascript(js, null); }} catch (Throwable t) {{ }}
        }} }});
    }}

    private void copyShared(Uri u) {{
        try {{
            String name = "archivo";
            Cursor c = getContentResolver().query(u, null, null, null, null);
            if (c != null) {{ try {{ if (c.moveToFirst()) {{ int ix = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (ix >= 0) name = c.getString(ix); }} }} finally {{ c.close(); }} }}
            String type = getContentResolver().getType(u);
            String safe = name.replaceAll("[^\\\\p{{L}}\\\\p{{N}} ._-]", "_");
            File dir = new File(getCacheDir(), "shared"); dir.mkdirs();
            File out = new File(dir, System.nanoTime() + "_" + safe);
            InputStream in = getContentResolver().openInputStream(u);
            if (in == null) return;
            FileOutputStream os = new FileOutputStream(out);
            byte[] buf = new byte[65536]; int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            os.close(); in.close();
            JSONObject o = new JSONObject();
            o.put("path", out.getAbsolutePath()); o.put("name", name); o.put("type", type == null ? "" : type);
            synchronized (shared) {{ shared.add(o.toString()); }}
        }} catch (Throwable t) {{ /* un archivo que no se pudo leer se omite */ }}
    }}

    @Override
    public void onResume() {{
        super.onResume();
        fixWebView();
    }}

    private void fixWebView() {{
        try {{
            if (getBridge() == null) return;
            WebView wv = getBridge().getWebView();
            if (wv == null) return;
            WebSettings s = wv.getSettings();
            s.setTextZoom(100);
            if (Build.VERSION.SDK_INT >= 33) s.setAlgorithmicDarkeningAllowed(false);
            else if (Build.VERSION.SDK_INT >= 29) s.setForceDark(WebSettings.FORCE_DARK_OFF);
            if (Build.VERSION.SDK_INT >= 29) wv.setForceDarkAllowed(false);
        }} catch (Throwable t) {{ /* nunca impedir que la app abra */ }}
    }}
}}
''')
    # v2.6: órdenes de teléfono (abrir apps, música, WhatsApp, llamadas, cámara, alarmas)
    src = (pathlib.Path(__file__).parent / 'ColitaPhone.java').read_text(encoding='utf-8')
    (a.parent / 'ColitaPhone.java').write_text(src.replace('__PKG__', pkg), encoding='utf-8')
    # v2.7: escucha «Colita» con la pantalla apagada (servicio + analizador de voz)
    for nm in ('VoiceCommands.java', 'WakeService.java'):
        t = (pathlib.Path(__file__).parent / nm).read_text(encoding='utf-8')
        (a.parent / nm).write_text(t.replace('__PKG__', pkg), encoding='utf-8')
    print('MainActivity parchado:', a)

# 2) tema sin oscuro forzado
for st in root.glob('app/src/main/res/values*/styles.xml'):
    t = st.read_text()
    if 'forceDarkAllowed' not in t:
        t = re.sub(r'(<style name="AppTheme[^"]*"[^>]*>)', r'\1\n        <item name="android:forceDarkAllowed">false</item>', t)
        st.write_text(t); print('styles parchado:', st)

# 3) actividad: vertical y teclado que redimensiona
m = root / 'app/src/main/AndroidManifest.xml'
t = m.read_text()
act = re.search(r'<activity\b[^>]*MainActivity[^>]*>', t, re.S)
if act:
    tag = act.group(0); new = tag
    if 'screenOrientation' not in new: new = new.replace('<activity', '<activity\n            android:screenOrientation="portrait"', 1)
    if 'windowSoftInputMode' not in new: new = new.replace('<activity', '<activity\n            android:windowSoftInputMode="adjustResize"', 1)
    t = t.replace(tag, new); m.write_text(t); print('manifest de la actividad parchado')

# 4) v3.0: atajos del ícono (mantener presionado). Los dibujos son los mismos de la app (Lucide, licencia ISC)
import json
app_id = json.loads((pathlib.Path(__file__).parent.parent / 'capacitor.config.json').read_text(encoding='utf-8'))['appId']
clase = (pkg if acts else app_id) + '.MainActivity'
ATAJOS = [
    ('voz', 'Hablar', 'Hablar con Colita', '#F5B53F', ['M2 10v3', 'M6 6v11', 'M10 3v18', 'M14 8v7', 'M18 5v13', 'M22 10v3']),
    ('nueva', 'Escribir', 'Nueva conversación', '#4CC2E8', ['M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7', 'M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-0.853 0.505l-2.873 0.84a0.5 0.5 0 0 1-0.62-0.62l0.84-2.873a2 2 0 0 1 0.506-0.852z']),
    ('escanear', 'Escanear', 'Escanear un documento', '#3CCBA8', ['M3 7V5a2 2 0 0 1 2-2h2', 'M17 3h2a2 2 0 0 1 2 2v2', 'M21 17v2a2 2 0 0 1-2 2h-2', 'M7 21H5a2 2 0 0 1-2-2v-2', 'M7 12h10']),
    ('grabar', 'Grabar', 'Grabar una reunión', '#FF8A4C', ['M12 19v3', 'M19 10v2a7 7 0 0 1-14 0v-2', 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z']),
]
res = root / 'app/src/main/res'
for d in ('xml', 'values', 'drawable', 'drawable-anydpi-v26'): (res / d).mkdir(parents=True, exist_ok=True)
sc, st = '', ''
for k, corto, largo, color, trazos in ATAJOS:
    ps = ''.join(f'\n        <path android:pathData="{t}" android:strokeColor="#FF0B0D10" android:strokeWidth="2" android:strokeLineCap="round" android:strokeLineJoin="round" android:fillColor="#00000000" />' for t in trazos)
    def vec(esc, off, fondo=''): return ('<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">'
        + fondo + f'\n    <group android:scaleX="{esc}" android:scaleY="{esc}" android:translateX="{off}" android:translateY="{off}">{ps}\n    </group>\n</vector>\n')
    (res / f'drawable/sc_{k}_fg.xml').write_text(vec(1.75, 33), encoding='utf-8')
    (res / f'drawable/sc_{k}.xml').write_text(vec(2.6, 22.8, f'\n    <path android:fillColor="{color}" android:pathData="M8 8h92v92h-92z" />'), encoding='utf-8')
    (res / f'drawable-anydpi-v26/sc_{k}.xml').write_text(f'<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/sc_{k}" />\n    <foreground android:drawable="@drawable/sc_{k}_fg" />\n</adaptive-icon>\n', encoding='utf-8')
    st += f'    <string name="sc_{k}">{corto}</string>\n    <string name="sc_{k}_l">{largo}</string>\n    <color name="sc_{k}">{color}</color>\n'
    sc += f"""    <shortcut android:shortcutId="{k}" android:enabled="true" android:icon="@drawable/sc_{k}" android:shortcutShortLabel="@string/sc_{k}" android:shortcutLongLabel="@string/sc_{k}_l">
        <intent android:action="android.intent.action.VIEW" android:targetPackage="{app_id}" android:targetClass="{clase}">
            <extra android:name="ir" android:value="{k}" />
        </intent>
    </shortcut>
"""
(res / 'values/colita_atajos.xml').write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n' + st + '</resources>\n', encoding='utf-8')
(res / 'xml/atajos.xml').write_text('<?xml version="1.0" encoding="utf-8"?>\n<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">\n' + sc + '</shortcuts>\n', encoding='utf-8')
t = m.read_text()
if 'android.app.shortcuts' not in t:
    i = t.find('</activity>')
    t = t[:i] + '    <meta-data android:name="android.app.shortcuts" android:resource="@xml/atajos" />\n        ' + t[i:]
    m.write_text(t); print('atajos del ícono listos')
