package __PKG__;

import android.app.Activity;
import android.app.SearchManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.AlarmClock;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.telecom.TelecomManager;
import android.telephony.TelephonyManager;
import android.webkit.JavascriptInterface;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/* Órdenes de teléfono de Colita: abrir apps, música, WhatsApp, llamadas, cámara, alarmas.
   La web las llama como window.ColitaPhone.metodo(...). Todo devuelve texto simple ("ok", "perm", "no"...). */
public class ColitaPhone {
    private final Activity act;
    private static final Map<String, String> PK = new HashMap<String, String>();
    static {
        PK.put("whatsapp", "com.whatsapp");
        PK.put("whatsapp business", "com.whatsapp.w4b");
        PK.put("youtube music", "com.google.android.apps.youtube.music");
        PK.put("yt music", "com.google.android.apps.youtube.music");
        PK.put("ytmusic", "com.google.android.apps.youtube.music");
        PK.put("youtube", "com.google.android.youtube");
        PK.put("spotify", "com.spotify.music");
        PK.put("maps", "com.google.android.apps.maps");
        PK.put("google maps", "com.google.android.apps.maps");
        PK.put("chrome", "com.android.chrome");
        PK.put("gmail", "com.google.android.gm");
        PK.put("telegram", "org.telegram.messenger");
        PK.put("facebook", "com.facebook.katana");
        PK.put("messenger", "com.facebook.orca");
        PK.put("instagram", "com.instagram.android");
        PK.put("tiktok", "com.zhiliaoapp.musically");
        PK.put("netflix", "com.netflix.mediaclient");
        PK.put("drive", "com.google.android.apps.docs");
        PK.put("google drive", "com.google.android.apps.docs");
        PK.put("fotos", "com.google.android.apps.photos");
        PK.put("google fotos", "com.google.android.apps.photos");
    }

    public ColitaPhone(Activity a) { this.act = a; }

    private static String fold(String s) {
        if (s == null) return "";
        return Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase().trim();
    }

    private void go(Intent i) { i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); act.startActivity(i); }

    /* ---- permisos ---- */
    private String[] perms(String k) {
        if ("call".equals(k)) return new String[]{"android.permission.CALL_PHONE"};
        if ("contacts".equals(k)) return new String[]{"android.permission.READ_CONTACTS"};
        if ("answer".equals(k)) return new String[]{"android.permission.ANSWER_PHONE_CALLS", "android.permission.READ_PHONE_STATE"};
        return new String[0];
    }

    @JavascriptInterface
    public boolean hasPerm(String k) {
        try {
            if (Build.VERSION.SDK_INT < 23) return true;
            String[] ps = perms(k);
            if (ps.length == 0) return false;
            for (String p : ps) if (act.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) return false;
            return true;
        } catch (Throwable t) { return false; }
    }

    @JavascriptInterface
    public void ask(final String k) {
        try {
            final String[] ps = perms(k);
            if (ps.length == 0 || Build.VERSION.SDK_INT < 23) return;
            act.runOnUiThread(new Runnable() { public void run() {
                try { act.requestPermissions(ps, 7311); } catch (Throwable t) { }
            } });
        } catch (Throwable t) { }
    }

    /* ---- abrir una app por nombre ---- */
    @JavascriptInterface
    public String open(String name) {
        try {
            String q = fold(name);
            if (q.length() < 2) return "no";
            PackageManager pm = act.getPackageManager();
            String pkg = PK.get(q);
            Intent li = null; String label = name;
            if (pkg != null) {
                li = pm.getLaunchIntentForPackage(pkg);
                if (li != null) { try { label = String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0))); } catch (Throwable t) { } }
            }
            if (li == null) {
                Intent main = new Intent(Intent.ACTION_MAIN); main.addCategory(Intent.CATEGORY_LAUNCHER);
                List<ResolveInfo> l = pm.queryIntentActivities(main, 0);
                ResolveInfo best = null; int bs = 0;
                for (ResolveInfo r : l) {
                    String lb = fold(String.valueOf(r.loadLabel(pm)));
                    int sc = 0;
                    if (lb.equals(q)) sc = 100;
                    else if (lb.startsWith(q)) sc = 70 - Math.min(40, lb.length() - q.length());
                    else if (lb.contains(q)) sc = 40 - Math.min(30, lb.length() - q.length());
                    else if (lb.length() >= 4 && q.contains(lb)) sc = 25;
                    if (sc > bs) { bs = sc; best = r; }
                }
                if (best == null) return "no";
                li = pm.getLaunchIntentForPackage(best.activityInfo.packageName);
                label = String.valueOf(best.loadLabel(pm));
            }
            if (li == null) return "no";
            go(li);
            return "ok:" + label;
        } catch (Throwable t) { return "no"; }
    }

    /* ---- música: pide al reproductor que busque y reproduzca (misma orden que usa Google Assistant) ---- */
    @JavascriptInterface
    public String music(String query, String app) {
        String a = fold(app);
        String pkg = PK.get(a);
        if (pkg == null) pkg = PK.get("youtube music");
        try {
            Intent i = new Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH);
            i.setPackage(pkg);
            i.putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*");
            i.putExtra(SearchManager.QUERY, query);
            go(i);
            return "ok";
        } catch (Throwable t) { /* la app no acepta la orden: se abre su búsqueda */ }
        try {
            Uri u = pkg.equals("com.spotify.music") ? Uri.parse("spotify:search:" + Uri.encode(query))
                    : Uri.parse("https://music.youtube.com/search?q=" + Uri.encode(query));
            Intent i = new Intent(Intent.ACTION_VIEW, u); i.setPackage(pkg);
            go(i); return "fallback";
        } catch (Throwable t) { return "no"; }
    }

    @JavascriptInterface
    public String youtube(String query) {
        try {
            Uri u = Uri.parse("https://www.youtube.com/results?search_query=" + Uri.encode(query));
            Intent i = new Intent(Intent.ACTION_VIEW, u); i.setPackage("com.google.android.youtube");
            go(i); return "ok";
        } catch (Throwable t) { }
        try { go(new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=" + Uri.encode(query)))); return "ok"; }
        catch (Throwable t) { return "no"; }
    }

    /* ---- WhatsApp: abre el chat con el mensaje escrito; la persona toca Enviar ---- */
    @JavascriptInterface
    public String whatsapp(String number, String text) {
        String d = number == null ? "" : number.replaceAll("[^0-9]", "");
        if (d.length() < 7) return "no";
        Uri u = Uri.parse("https://wa.me/" + d + ((text != null && text.length() > 0) ? "?text=" + Uri.encode(text) : ""));
        String[] pkgs = {"com.whatsapp", "com.whatsapp.w4b"};
        for (String p : pkgs) {
            try { Intent i = new Intent(Intent.ACTION_VIEW, u); i.setPackage(p); go(i); return "ok"; }
            catch (ActivityNotFoundException e) { }
            catch (Throwable t) { }
        }
        return "no";
    }

    /* ---- llamadas ---- */
    private String tel(String number) {
        String n = number == null ? "" : number.replaceAll("[^0-9+]", "");
        return n;
    }

    @JavascriptInterface
    public String call(String number) {
        String n = tel(number);
        if (n.length() < 3) return "no";
        if (!hasPerm("call")) return "perm";
        try { go(new Intent(Intent.ACTION_CALL, Uri.parse("tel:" + Uri.encode(n)))); return "ok"; }
        catch (SecurityException e) { return "perm"; }
        catch (Throwable t) { return "no"; }
    }

    @JavascriptInterface
    public String dial(String number) {
        String n = tel(number);
        if (n.length() < 3) return "no";
        try { go(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(n)))); return "ok"; }
        catch (Throwable t) { return "no"; }
    }

    @JavascriptInterface
    public String answer() {
        try {
            if (Build.VERSION.SDK_INT < 26) return "err";
            if (!hasPerm("answer")) return "perm";
            TelephonyManager tm = (TelephonyManager) act.getSystemService(Context.TELEPHONY_SERVICE);
            if (tm.getCallState() != TelephonyManager.CALL_STATE_RINGING) return "none";
            TelecomManager tc = (TelecomManager) act.getSystemService(Context.TELECOM_SERVICE);
            tc.acceptRingingCall();
            return "ok";
        } catch (SecurityException e) { return "perm"; }
        catch (Throwable t) { return "err"; }
    }

    @JavascriptInterface
    public String hangup() {
        try {
            if (Build.VERSION.SDK_INT < 28) return "err";
            if (!hasPerm("answer")) return "perm";
            TelephonyManager tm = (TelephonyManager) act.getSystemService(Context.TELEPHONY_SERVICE);
            if (tm.getCallState() == TelephonyManager.CALL_STATE_IDLE) return "none";
            TelecomManager tc = (TelecomManager) act.getSystemService(Context.TELECOM_SERVICE);
            return tc.endCall() ? "ok" : "err";
        } catch (SecurityException e) { return "perm"; }
        catch (Throwable t) { return "err"; }
    }

    /* ---- cámara del teléfono ---- */
    @JavascriptInterface
    public String camera(boolean video) {
        try { go(new Intent(video ? MediaStore.INTENT_ACTION_VIDEO_CAMERA : MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA)); return "ok"; }
        catch (Throwable t) { return "no"; }
    }

    /* ---- reloj: alarma y temporizador reales ---- */
    @JavascriptInterface
    public String alarm(int hour, int minute, String msg) {
        try {
            Intent i = new Intent(AlarmClock.ACTION_SET_ALARM);
            i.putExtra(AlarmClock.EXTRA_HOUR, hour); i.putExtra(AlarmClock.EXTRA_MINUTES, minute);
            i.putExtra(AlarmClock.EXTRA_MESSAGE, msg == null ? "Colita" : msg);
            i.putExtra(AlarmClock.EXTRA_SKIP_UI, true);
            go(i); return "ok";
        } catch (Throwable t) { return "no"; }
    }

    @JavascriptInterface
    public String timer(int seconds, String msg) {
        try {
            Intent i = new Intent(AlarmClock.ACTION_SET_TIMER);
            i.putExtra(AlarmClock.EXTRA_LENGTH, seconds);
            i.putExtra(AlarmClock.EXTRA_MESSAGE, msg == null ? "Colita" : msg);
            i.putExtra(AlarmClock.EXTRA_SKIP_UI, true);
            go(i); return "ok";
        } catch (Throwable t) { return "no"; }
    }

    /* ---- mapas ---- */
    @JavascriptInterface
    public String navigate(String dest) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("google.navigation:q=" + Uri.encode(dest)));
            i.setPackage("com.google.android.apps.maps"); go(i); return "ok";
        } catch (Throwable t) { }
        try { go(new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(dest)))); return "ok"; }
        catch (Throwable t) { return "no"; }
    }

    /* ---- contactos: busca por nombre ("mamá") y devuelve [{name, number}] ---- */
    @JavascriptInterface
    public String contacts(String query) {
        JSONArray exact = new JSONArray(), part = new JSONArray();
        Cursor c = null;
        try {
            if (!hasPerm("contacts")) return "[]";
            String fq = fold(query);
            if (fq.length() < 2) return "[]";
            c = act.getContentResolver().query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER}, null, null, null);
            HashSet<String> seen = new HashSet<String>();
            while (c != null && c.moveToNext()) {
                String n = c.getString(0), p = c.getString(1);
                if (n == null || p == null) continue;
                String fn = fold(n);
                boolean ex = fn.equals(fq);
                boolean pa = fn.contains(fq) || (fn.length() >= 3 && fq.contains(fn));
                if (!ex && !pa) continue;
                String dg = p.replaceAll("[^0-9+]", "");
                String digits = dg.replace("+", "");
                String tail = digits.length() > 9 ? digits.substring(digits.length() - 9) : digits;
                if (!seen.add(fn + "|" + tail)) continue;
                JSONObject o = new JSONObject(); o.put("name", n); o.put("number", dg);
                if (ex) exact.put(o); else if (part.length() < 5) part.put(o);
            }
        } catch (Throwable t) { }
        finally { try { if (c != null) c.close(); } catch (Throwable t) { } }
        return (exact.length() > 0 ? exact : part).toString();
    }
}
