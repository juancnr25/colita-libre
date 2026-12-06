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

import android.os.Build;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {{
    @Override
    public void onCreate(Bundle savedInstanceState) {{
        super.onCreate(savedInstanceState);
        fixWebView();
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
