"""Ajustes nativos para que Colita se vea igual en cualquier Android (probado pensando en Xiaomi / MIUI / HyperOS):
- textZoom 100: el tamaño de letra del sistema no agranda la app (Colita tiene su propio control de letra).
- Sin "modo oscuro forzado" de MIUI: ese modo invierte colores de la web y la deforma.
- Pantalla vertical fija y teclado que redimensiona la ventana."""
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
    }}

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
            final ArrayList<Uri> uris = new ArrayList<>();
            if (Intent.ACTION_SEND.equals(act)) {{
                Uri u = it.getParcelableExtra(Intent.EXTRA_STREAM);
                if (u != null) uris.add(u);
            }} else if (Intent.ACTION_SEND_MULTIPLE.equals(act)) {{
                ArrayList<Uri> l = it.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (l != null) uris.addAll(l);
            }}
            if (uris.isEmpty()) return;
            it.setAction(Intent.ACTION_MAIN);
            new Thread(new Runnable() {{
                public void run() {{
                    for (Uri u : uris) copyShared(u);
                    runOnUiThread(new Runnable() {{ public void run() {{
                        try {{ getBridge().getWebView().evaluateJavascript("window.__colitaShare&&window.__colitaShare()", null); }} catch (Throwable t) {{ }}
                    }} }});
                }}
            }}).start();
        }} catch (Throwable t) {{ /* nunca impedir que la app abra */ }}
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
