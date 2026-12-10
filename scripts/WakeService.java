package __PKG__;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Calendar;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;
import org.vosk.LibVosk;
import org.vosk.LogLevel;
import org.vosk.Model;
import org.vosk.Recognizer;

/* Escucha "Colita" con la pantalla apagada, sin internet (Vosk) y ejecuta la orden con ColitaPhone.
   Corre como servicio en primer plano con una notificación fija y un botón para detenerlo. */
public class WakeService extends Service {
    public static final String ACTION_START = "colita.wake.START";
    public static final String ACTION_STOP = "colita.wake.STOP";
    private static final int NOTIF_ID = 4471;
    private static final String CH = "colita_wake";
    private static final int RATE = 16000;

    /* estado que lee la app para mostrarlo en Ajustes */
    static volatile boolean running = false;
    static volatile String state = "detenido", heard = "", last = "", reply = "", err = "", wakeMode = "", modelInfo = "";
    static volatile int level = 0;
    static volatile long beat = 0, started = 0, wakes = 0;
    static volatile boolean learning = false, wantLearn = false, wantForget = false;
    static volatile String learnLog = "";
    static volatile int phrases = 0;

    public static String statusJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("running", running); o.put("state", state); o.put("heard", heard); o.put("last", last); o.put("reply", reply);
            o.put("err", err); o.put("wakeMode", wakeMode); o.put("model", modelInfo); o.put("level", level);
            o.put("age", beat == 0 ? -1 : (int) (SystemClock.elapsedRealtime() - beat)); o.put("wakes", wakes);
            o.put("gain", Math.round(curGain * 10) / 10.0); o.put("learning", learning); o.put("learnLog", learnLog); o.put("phrases", phrases);
            return o.toString();
        } catch (Throwable t) { return "{}"; }
    }

    private static final int S_WAKE = 0, S_CMD = 1, S_YESNO = 2, S_TIME = 3;

    private volatile boolean stop = false;
    private Thread worker;
    private Model vModel;
    private Recognizer wakeRec, cmdRec, yesRec;
    private AudioRecord rec;
    private TextToSpeech tts;
    private volatile boolean ttsOk = false, speaking = false;
    private volatile long speakStart = 0, quietUntil = 0, deadline = 0;
    private ToneGenerator tone;
    private PowerManager.WakeLock wl;
    private ColitaPhone phone;
    private boolean strictWake = true;
    private volatile int st = S_WAKE;
    private long cmdStart = 0;
    private boolean gotSpeech = false;
    private VoiceCommands.Cmd pend;
    private String pendNumber = "", pendName = "";
    private int uid = 0;
    private float gain = 6f, peakEma = 1500f;
    static volatile float curGain = 6f;
    private final HashSet<String> vocab = new HashSet<String>();
    private final ArrayList<String> learnedNow = new ArrayList<String>();
    private long learnEnd = 0;

    @Override public IBinder onBind(Intent i) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        phone = new ColitaPhone(getApplicationContext());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            getSharedPreferences("colita", MODE_PRIVATE).edit().putBoolean("wake_on", false).apply();
            stop = true; stopSelf();
            return START_NOT_STICKY;
        }
        startFg();
        if (worker == null || !worker.isAlive()) {
            stop = false;
            worker = new Thread(new Runnable() { public void run() { loop(); } }, "colita-escucha");
            worker.start();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stop = true;
        super.onDestroy();
    }

    /* ---- notificación fija ---- */
    private void startFg() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel(CH, "Colita escucha", NotificationManager.IMPORTANCE_LOW));
            int fl = Build.VERSION.SDK_INT >= 23 ? (PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT) : PendingIntent.FLAG_UPDATE_CURRENT;
            Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
            PendingIntent openPi = open == null ? null : PendingIntent.getActivity(this, 0, open, fl);
            Intent stopI = new Intent(this, WakeService.class); stopI.setAction(ACTION_STOP);
            PendingIntent stopPi = PendingIntent.getService(this, 1, stopI, fl);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
            b.setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("Colita te escucha")
                    .setContentText("Di «Colita» y tu orden. Toca para abrir; Detener la apaga.")
                    .setOngoing(true).addAction(android.R.drawable.ic_menu_close_clear_cancel, "Detener", stopPi);
            if (openPi != null) b.setContentIntent(openPi);
            Notification n = b.build();
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(NOTIF_ID, n);
        } catch (Throwable t) { err = "notificación: " + t.getClass().getSimpleName() + " " + t.getMessage(); }
    }

    /* ---- modelo de voz: viene dentro de la APK y se copia una vez ---- */
    private String appVersion() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName + "-" + getPackageManager().getPackageInfo(getPackageName(), 0).lastUpdateTime; }
        catch (Throwable t) { return "x"; }
    }

    private void copyAssets(String path, File dest) throws IOException {
        String[] l = getAssets().list(path);
        if (l == null || l.length == 0) {
            InputStream in = getAssets().open(path);
            FileOutputStream os = new FileOutputStream(dest);
            byte[] buf = new byte[65536]; int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            os.close(); in.close();
        } else {
            dest.mkdirs();
            for (String x : l) copyAssets(path + "/" + x, new File(dest, x));
        }
    }

    private void deleteRec(File f) {
        File[] k = f.listFiles();
        if (k != null) for (File c : k) deleteRec(c);
        f.delete();
    }

    private File ensureModel() throws IOException {
        File dir = new File(getFilesDir(), "vosk-model-es");
        File mark = new File(dir, ".ok-" + appVersion().replaceAll("[^A-Za-z0-9._-]", "_"));
        if (mark.exists() && new File(dir, "am").isDirectory()) return dir;
        String[] top = getAssets().list("model-es");
        if (top == null || top.length == 0) throw new IOException("esta APK no trae el modelo de voz");
        state = "copiando el modelo de voz";
        deleteRec(dir);
        copyAssets("model-es", dir);
        mark.createNewFile();
        return dir;
    }

    private void loadVocab(File dir) {
        BufferedReader br = null;
        try {
            File f = new File(dir, "graph/words.txt");
            if (!f.exists()) return;
            br = new BufferedReader(new FileReader(f));
            String line;
            while ((line = br.readLine()) != null) { int i = line.indexOf(' '); vocab.add(i > 0 ? line.substring(0, i) : line); }
        } catch (Throwable t) { }
        finally { try { if (br != null) br.close(); } catch (Throwable t) { } }
    }

    /* Reconocedor de la palabra de llamado: «colita» si el modelo la trae, y las formas que Android le oyó a TU voz
       cuando le enseñaste (el modelo pequeño no trae la palabra «colita»). */
    private void buildWake() throws IOException {
        ArrayList<String> list = new ArrayList<String>();
        boolean exact = vocab.contains("colita");
        if (exact) list.add("colita");
        try {
            JSONArray a = new JSONArray(getSharedPreferences("colita", MODE_PRIVATE).getString("wake_phrases", "[]"));
            for (int i = 0; i < a.length(); i++) {
                String ph = a.optString(i, "").trim();
                if (ph.isEmpty() || list.contains(ph)) continue;
                boolean ok = true;
                for (String tk : ph.split(" ")) if (!vocab.contains(tk)) ok = false;
                if (ok) list.add(ph);
            }
        } catch (Throwable t) { }
        phrases = list.size() - (exact ? 1 : 0);
        try { if (wakeRec != null) wakeRec.close(); } catch (Throwable t) { }
        if (list.isEmpty()) {
            strictWake = false;
            wakeMode = "aproximado: el modelo no trae «colita». Toca «Enseñarle mi voz».";
            wakeRec = new Recognizer(vModel, (float) RATE);
        } else {
            strictWake = true;
            StringBuilder g = new StringBuilder("[");
            for (String p : list) g.append('"').append(p.replace("\"", "")).append("\", ");
            g.append("\"[unk]\"]");
            wakeMode = exact ? "exacto" : "aprendido de tu voz (" + phrases + " formas)";
            wakeRec = new Recognizer(vModel, (float) RATE, g.toString());
        }
    }

    private void finishLearn() {
        learning = false;
        try {
            SharedPreferences sp = getSharedPreferences("colita", MODE_PRIVATE);
            JSONArray old = new JSONArray(sp.getString("wake_phrases", "[]"));
            JSONArray all = new JSONArray();
            ArrayList<String> seen = new ArrayList<String>();
            for (int i = 0; i < old.length(); i++) { String x = old.optString(i, ""); if (!x.isEmpty() && !seen.contains(x)) { seen.add(x); all.put(x); } }
            int added = 0;
            for (String x : learnedNow) if (!seen.contains(x)) { seen.add(x); all.put(x); added++; }
            sp.edit().putString("wake_phrases", all.toString()).apply();
            buildWake();
            say(learnedNow.isEmpty() ? "No te oí. Inténtalo otra vez en un lugar tranquilo." : "Listo, aprendí " + learnedNow.size() + " formas de oírte decir Colita.");
        } catch (Throwable t) { err = "aprender: " + t.getClass().getSimpleName() + " " + t.getMessage(); }
        try { wakeRec.reset(); } catch (Throwable t) { }
        st = S_WAKE;
    }

    private static String field(String json, String key) {
        try { return new JSONObject(json).optString(key, "").trim(); } catch (Throwable t) { return ""; }
    }

    private static int rms(byte[] b, int n) {
        long sum = 0; int c = 0;
        for (int i = 0; i + 1 < n; i += 2) { int v = (short) ((b[i] & 0xff) | (b[i + 1] << 8)); sum += (long) v * v; c++; }
        if (c == 0) return 0;
        return (int) Math.min(100, Math.sqrt(sum / (double) c) / 40.0);
    }

    private static long now() { return SystemClock.elapsedRealtime(); }

    private void beep(int type) { try { if (tone != null) tone.startTone(type, 110); } catch (Throwable t) { } }

    private void initTts() {
        tts = new TextToSpeech(getApplicationContext(), new TextToSpeech.OnInitListener() {
            public void onInit(int status) {
                if (status != TextToSpeech.SUCCESS) { err = "la voz de Android no arrancó"; return; }
                int r = tts.setLanguage(new Locale("es", "PE"));
                if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) tts.setLanguage(new Locale("es"));
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    public void onStart(String id) { speaking = true; }
                    public void onDone(String id) { spoken(); }
                    public void onError(String id) { spoken(); }
                });
                ttsOk = true;
            }
        });
    }

    private void spoken() {
        speaking = false; quietUntil = now() + 400;
        if (st == S_YESNO || st == S_TIME) deadline = now() + 7000;
    }

    private void say(String text) {
        reply = text;
        if (!ttsOk) return;
        try {
            speaking = true; speakStart = now();
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, new Bundle(), "c" + (++uid));
        } catch (Throwable t) { speaking = false; }
    }

    /* ---- el hilo que escucha ---- */
    private void loop() {
        try {
            state = "preparando"; err = ""; started = now();
            File dir = ensureModel();
            LibVosk.setLogLevel(LogLevel.WARNINGS);
            state = "cargando el modelo de voz";
            vModel = new Model(dir.getAbsolutePath());
            loadVocab(dir);
            cmdRec = new Recognizer(vModel, (float) RATE);
            buildWake();
            yesRec = new Recognizer(vModel, (float) RATE, "[\"sí\", \"si\", \"no\", \"dale\", \"claro\", \"cancela\", \"cancelar\", \"llama\", \"llámala\", \"[unk]\"]");
            modelInfo = "listo";
            initTts();
            try { tone = new ToneGenerator(AudioManager.STREAM_MUSIC, 70); } catch (Throwable t) { }
            try {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "colita:escucha"); wl.acquire();
            } catch (Throwable t) { }

            int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            rec = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, 16000) * 2);
            if (rec.getState() != AudioRecord.STATE_INITIALIZED) throw new IllegalStateException("el micrófono no se pudo abrir (¿otra app lo está usando?)");
            rec.startRecording();
            running = true; state = "escuchando"; st = S_WAKE;

            byte[] buf = new byte[3200];
            ArrayDeque<byte[]> ring = new ArrayDeque<byte[]>();
            while (!stop) {
                int n = rec.read(buf, 0, buf.length);
                if (n <= 0) { if (n < 0) { err = "micrófono: error " + n; try { Thread.sleep(400); } catch (InterruptedException e) { } } continue; }
                long t = now(); beat = t; level = rms(buf, n);
                int pk = VoiceCommands.amplify(buf, n, gain);
                peakEma = Math.max(pk, peakEma * 0.97f); gain = VoiceCommands.gainFor(peakEma); curGain = gain;
                if (speaking && t - speakStart > 15000) speaking = false;
                if (speaking || t < quietUntil) { ring.clear(); continue; }

                if (wantForget) { wantForget = false; getSharedPreferences("colita", MODE_PRIVATE).edit().remove("wake_phrases").apply(); try { buildWake(); } catch (Throwable e) { err = "olvidar: " + e.getMessage(); } say("Olvidé lo que había aprendido."); continue; }
                if (wantLearn && !learning && st == S_WAKE) {
                    wantLearn = false; learning = true; learnEnd = 0; learnedNow.clear(); learnLog = ""; cmdRec.reset();
                    state = "aprendiendo tu voz"; say("Di Colita, con una pausa entre cada vez."); continue;
                }
                if (learning) {
                    if (learnEnd == 0) learnEnd = t + 24000;
                    boolean fin = cmdRec.acceptWaveForm(buf, n);
                    if (fin) {
                        String tx = field(cmdRec.getResult(), "text");
                        String[] tk = tx.split("\\s+");
                        boolean okp = !tx.isEmpty() && tk.length <= 3;
                        for (String x : tk) if (x.length() < 2 || x.equals("[unk]")) okp = false;
                        if (okp && !learnedNow.contains(tx)) { learnedNow.add(tx); beep(ToneGenerator.TONE_PROP_BEEP); }
                        learnLog = String.join(" | ", learnedNow);
                    }
                    if (learnedNow.size() >= 5 || t > learnEnd) { finishLearn(); state = "escuchando"; }
                    continue;
                }
                if (st == S_WAKE) {
                    byte[] cp = new byte[n]; System.arraycopy(buf, 0, cp, 0, n);
                    ring.addLast(cp); while (ring.size() > 6) ring.removeFirst();
                    boolean fin = wakeRec.acceptWaveForm(buf, n);
                    String tx = fin ? field(wakeRec.getResult(), "text") : field(wakeRec.getPartialResult(), "partial");
                    if (!tx.isEmpty() && !tx.equals("[unk]")) heard = tx;
                    if (isWake(tx)) {
                        wakes++; wakeRec.reset(); beep(ToneGenerator.TONE_PROP_BEEP);
                        st = S_CMD; cmdStart = t; gotSpeech = false; state = "te escucho";
                        cmdRec.reset();
                        for (byte[] c : ring) cmdRec.acceptWaveForm(c, c.length);
                        ring.clear();
                    }
                } else if (st == S_CMD || st == S_TIME) {
                    boolean fin = cmdRec.acceptWaveForm(buf, n);
                    if (fin) { onText(field(cmdRec.getResult(), "text")); }
                    else {
                        String p = field(cmdRec.getPartialResult(), "partial");
                        if (!p.isEmpty()) { gotSpeech = true; heard = p; }
                        long limit = st == S_TIME ? deadline : cmdStart + 9000;
                        if (t > limit || (!gotSpeech && t - cmdStart > 5500 && st == S_CMD)) { onText(field(cmdRec.getFinalResult(), "text")); }
                    }
                } else if (st == S_YESNO) {
                    boolean fin = yesRec.acceptWaveForm(buf, n);
                    String tx = fin ? field(yesRec.getResult(), "text") : "";
                    if (fin && !tx.isEmpty()) { onYesNo(tx); }
                    else if (t > deadline) { say("No te escuché, no llamo."); resetToWake(); }
                }
            }
        } catch (Throwable t) {
            err = t.getClass().getSimpleName() + ": " + t.getMessage();
        } finally {
            running = false; state = "detenido";
            try { if (rec != null) { rec.stop(); rec.release(); } } catch (Throwable t) { }
            try { if (wakeRec != null) wakeRec.close(); if (cmdRec != null) cmdRec.close(); if (yesRec != null) yesRec.close(); if (vModel != null) vModel.close(); } catch (Throwable t) { }
            try { if (tts != null) { tts.stop(); tts.shutdown(); } } catch (Throwable t) { }
            try { if (tone != null) tone.release(); } catch (Throwable t) { }
            try { if (wl != null && wl.isHeld()) wl.release(); } catch (Throwable t) { }
            try { stopForeground(true); } catch (Throwable t) { }
            stopSelf();
        }
    }

    private boolean isWake(String t) {
        if (t == null || t.isEmpty()) return false;
        String f = VoiceCommands.fold(t);
        if (strictWake) return !f.replace("[unk]", " ").trim().isEmpty();
        return VoiceCommands.isWakeWord(f);
    }

    private void resetToWake() {
        st = S_WAKE; pend = null; state = "escuchando";
        try { wakeRec.reset(); } catch (Throwable t) { }
    }

    /* ---- orden dicha ---- */
    private void onText(String text) {
        boolean wasTime = st == S_TIME;
        if (text == null || text.trim().isEmpty()) { beep(ToneGenerator.TONE_PROP_NACK); resetToWake(); return; }
        last = text; heard = text;
        if (wasTime && pend != null) { followTime(text); return; }
        VoiceCommands.Cmd c = VoiceCommands.parseLoose(text, Calendar.getInstance());
        if (c == null) { String h = text.length() > 70 ? text.substring(0, 70) : text; say("Oí: " + h + ". No sé qué hacer con eso."); resetToWake(); return; }
        try { run(c); } catch (Throwable t) { err = "orden: " + t.getClass().getSimpleName() + " " + t.getMessage(); say("No pude hacerlo."); resetToWake(); }
    }

    private void followTime(String text) {
        VoiceCommands.Cmd c = pend; pend = null;
        if ("alarma".equals(c.type)) {
            int[] t = VoiceCommands.parseTime(VoiceCommands.fold(text), Calendar.getInstance());
            if (t == null) { say("No entendí la hora."); resetToWake(); return; }
            c.n1 = t[0]; c.n2 = t[1];
        } else if ("temporizador".equals(c.type)) {
            int s = VoiceCommands.timerSeconds(VoiceCommands.fold(text));
            if (s <= 0) { say("No entendí el tiempo."); resetToWake(); return; }
            c.n1 = s;
        }
        st = S_WAKE; run(c);
    }

    private void askTime(VoiceCommands.Cmd c, String q) {
        pend = c; st = S_TIME; cmdStart = now(); gotSpeech = false; deadline = now() + 20000; state = "esperando tu respuesta";
        cmdRec.reset(); say(q);
    }

    private static String nm(int h, int m) {
        int hh = ((h + 11) % 12) + 1;
        return hh + (m == 0 ? "" : ":" + (m < 10 ? "0" : "") + m) + (h < 12 ? " de la mañana" : (h < 19 ? " de la tarde" : " de la noche"));
    }

    private String needOverlay() {
        try { if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(this)) return " Si no se abre, activa «Mostrar sobre otras apps» en la guía de Colita."; } catch (Throwable t) { }
        return "";
    }

    private void run(VoiceCommands.Cmd c) {
        String t = c.type;
        if ("contestar".equals(t)) {
            String r = phone.answer();
            say("ok".equals(r) ? "Contesté." : "none".equals(r) ? "Ahora no suena ninguna llamada." : "perm".equals(r) ? "Me falta el permiso para contestar llamadas. Dámelo desde la app." : "Android no me dejó contestar.");
            resetToWake(); return;
        }
        if ("colgar".equals(t)) {
            String r = phone.hangup();
            say("ok".equals(r) ? "Listo, corté." : "none".equals(r) ? "No hay ninguna llamada." : "perm".equals(r) ? "Me falta el permiso para cortar llamadas. Dámelo desde la app." : "Android no me dejó cortar la llamada.");
            resetToWake(); return;
        }
        if ("hora".equals(t)) {
            Calendar n = Calendar.getInstance(); say("Son las " + nm(n.get(Calendar.HOUR_OF_DAY), n.get(Calendar.MINUTE)) + "."); resetToWake(); return;
        }
        if ("fecha".equals(t)) {
            Calendar n = Calendar.getInstance();
            String[] d = {"domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"};
            String[] mo = {"enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"};
            say("Hoy es " + d[n.get(Calendar.DAY_OF_WEEK) - 1] + " " + n.get(Calendar.DAY_OF_MONTH) + " de " + mo[n.get(Calendar.MONTH)] + "."); resetToWake(); return;
        }
        if ("temporizador".equals(t)) {
            if (c.n1 <= 0) { askTime(c, "¿De cuánto es el temporizador?"); return; }
            String r = phone.timer(c.n1, "Colita");
            int m = c.n1 / 60;
            say("ok".equals(r) ? "Temporizador de " + (c.n1 >= 3600 ? (c.n1 / 3600) + " hora" + (c.n1 >= 7200 ? "s" : "") + (m % 60 > 0 ? " y " + (m % 60) + " minutos" : "") : m > 0 ? m + " minuto" + (m == 1 ? "" : "s") : c.n1 + " segundos") + "." + "" : "No pude poner el temporizador." + needOverlay());
            resetToWake(); return;
        }
        if ("alarma".equals(t)) {
            if (c.n1 < 0) { askTime(c, "¿A qué hora pongo la alarma?"); return; }
            String r = phone.alarm(c.n1, c.n2, "Colita");
            say("ok".equals(r) ? "Alarma puesta a las " + nm(c.n1, c.n2) + "." : "No pude poner la alarma." + needOverlay());
            resetToWake(); return;
        }
        if ("camara".equals(t)) { String r = phone.camera(c.flag); say("ok".equals(r) ? "Abriendo la cámara." + needOverlay() : "No pude abrir la cámara."); resetToWake(); return; }
        if ("ir".equals(t)) { String r = phone.navigate(c.a); say("ok".equals(r) ? "Abriendo la ruta." + needOverlay() : "No pude abrir el mapa."); resetToWake(); return; }
        if ("abrir".equals(t)) {
            String r = phone.open(VoiceCommands.appName(c.a));
            say(r.startsWith("ok:") ? "Abriendo " + r.substring(3) + "." + needOverlay() : "No encuentro la app " + c.a + ".");
            resetToWake(); return;
        }
        if ("musica".equals(t)) {
            if (c.a.isEmpty()) { phone.open(VoiceCommands.appName(c.b)); say("Abriendo la música." + needOverlay()); resetToWake(); return; }
            String r = "youtube".equals(c.b) ? phone.youtube(c.a) : phone.music(c.a, c.b);
            say(!"no".equals(r) ? "Buscando " + c.a + "." + needOverlay() : "No encuentro esa app de música.");
            resetToWake(); return;
        }
        if ("whatsapp".equals(t) || "llamar".equals(t)) {
            String[] who = resolve(c.a);
            if (who == null) { say("No encuentro a " + c.a + " en tus contactos. Guárdalo desde la app de Colita."); resetToWake(); return; }
            if ("whatsapp".equals(t)) {
                String r = phone.whatsapp(who[1], c.b);
                say("ok".equals(r) ? "Abrí el chat con " + who[0] + (c.b.isEmpty() ? "." : " con el mensaje listo. Toca enviar.") + needOverlay() : "No encuentro WhatsApp.");
                resetToWake(); return;
            }
            pend = c; pendName = who[0]; pendNumber = who[1];
            st = S_YESNO; deadline = now() + 20000; state = "esperando tu sí o no"; yesRec.reset();
            say("¿Llamo a " + who[0] + "? Di sí o no.");
            return;
        }
        say("No entendí esa orden."); resetToWake();
    }

    private void onYesNo(String text) {
        int r = VoiceCommands.yesNo(text);
        if (r == 1 && pend != null) {
            String res = phone.call(pendNumber);
            say("ok".equals(res) ? "Llamando a " + pendName + "." : "perm".equals(res) ? "Me falta el permiso de llamadas. Dámelo desde la app." : "No pude llamar.");
        } else if (r == 0) say("Listo, no llamo.");
        else { say("No entendí, no llamo."); }
        resetToWake();
    }

    /* nombre → {nombre, número} (alias de Colita primero, luego los contactos del teléfono) */
    private String[] resolve(String name) {
        try {
            String key = VoiceCommands.fold(name).replaceAll("\\s+", " ").trim().replaceAll("^(mi|mis|la|el)\\s+", "");
            SharedPreferences p = getSharedPreferences("colita", MODE_PRIVATE);
            JSONObject al = new JSONObject(p.getString("aliases", "{}"));
            if (al.has(key)) { JSONObject o = al.getJSONObject(key); return new String[]{o.optString("name", name), norm(o.optString("number", ""), false)}; }
            if (!phone.hasPerm("contacts")) return null;
            JSONArray arr = new JSONArray(phone.contacts(key));
            if (arr.length() > 0) { JSONObject o = arr.getJSONObject(0); return new String[]{o.optString("name", name), norm(o.optString("number", ""), true)}; }
        } catch (Throwable t) { }
        return null;
    }

    private static String norm(String raw, boolean addCountry) {
        String d = raw.replaceAll("[^0-9]", "");
        if (raw.trim().startsWith("+")) return d;
        if (d.length() == 9 && d.charAt(0) == '9') return "51" + d;
        return d;
    }
}
