package __PKG__;

import java.text.Normalizer;
import java.util.Calendar;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/* Entiende órdenes habladas en español (lo que devuelve el reconocedor: minúsculas, sin signos, números en palabras).
   Es Java puro, sin Android, para poder probarlo en cualquier computador. */
public final class VoiceCommands {
    private VoiceCommands() { }

    public static final class Cmd {
        public String type = "";   // contestar colgar hora fecha temporizador alarma camara llamar whatsapp musica ir abrir
        public String a = "", b = "";
        public int n1 = -1, n2 = -1;
        public boolean flag;
        public String toString() { return type + "{a=" + a + ", b=" + b + ", n1=" + n1 + ", n2=" + n2 + ", flag=" + flag + "}"; }
    }

    public static String fold(String s) {
        if (s == null) return "";
        return Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase();
    }

    /* texto original (T, con tildes) y su versión sin tildes (L) de igual largo */
    private static final class Txt {
        String t, l;
        Txt(String text) {
            String n = Normalizer.normalize(text == null ? "" : text, Normalizer.Form.NFC).replaceAll("[¿?¡!.,;:]", " ");
            t = n; l = fold(n);
            if (l.length() != t.length()) t = l;
            norm();
        }
        Txt(Txt o) { t = o.t; l = o.l; }
        void norm() { String lead = l.replaceAll("^\\s+", ""); int k = l.length() - lead.length(); t = t.substring(k); l = l.substring(k); }
        boolean strip(String re) {
            Matcher m = Pattern.compile(re).matcher(l);
            if (!m.find()) return false;
            t = t.substring(0, m.start()) + " " + t.substring(m.end());
            l = l.substring(0, m.start()) + " " + l.substring(m.end());
            norm();
            return true;
        }
        String clean() { return t.replaceAll("\\s+", " ").trim(); }
        String cleanL() { return l.replaceAll("\\s+", " ").trim(); }
    }

    /* ---- números en palabras ---- */
    private static final String[] UNITS = {"cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince",
            "dieciseis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidos", "veintitres", "veinticuatro", "veinticinco", "veintiseis", "veintisiete", "veintiocho", "veintinueve"};
    private static final Map<String, Integer> NUM = new HashMap<String, Integer>();
    static {
        for (int i = 0; i < UNITS.length; i++) NUM.put(UNITS[i], i);
        NUM.put("un", 1); NUM.put("una", 1); NUM.put("veintiun", 21); NUM.put("veintiuna", 21);
        NUM.put("treinta", 30); NUM.put("cuarenta", 40); NUM.put("cincuenta", 50); NUM.put("sesenta", 60);
    }

    /* lee un número en tk[i...]; devuelve {valor, palabras usadas} o null */
    static int[] num(String[] tk, int i) {
        if (i >= tk.length) return null;
        String w = tk[i];
        if (w.matches("\\d{1,3}")) return new int[]{Integer.parseInt(w), 1};
        Integer v = NUM.get(w);
        if (v == null) return null;
        if (v >= 30 && v % 10 == 0 && i + 2 < tk.length && tk[i + 1].equals("y")) {
            Integer u = NUM.get(tk[i + 2]);
            if (u != null && u >= 1 && u <= 9) return new int[]{v + u, 3};
        }
        return new int[]{v, 1};
    }

    private static String[] words(String s) { return s.trim().isEmpty() ? new String[0] : s.trim().split("\\s+"); }

    /* "diez minutos", "media hora", "una hora y media", "treinta segundos" -> segundos (0 si no hay) */
    public static int timerSeconds(String s) {
        int sec = 0; boolean hit = false;
        if (s.matches(".*\\bmedia hora\\b.*")) { sec += 1800; hit = true; }
        if (s.matches(".*\\bcuarto de hora\\b.*")) { sec += 900; hit = true; }
        String[] tk = words(s);
        for (int i = 0; i < tk.length; i++) {
            int[] n = num(tk, i); if (n == null || i + n[1] >= tk.length) continue;
            String u = tk[i + n[1]];
            if (u.startsWith("hora")) { sec += n[0] * 3600; hit = true; if (i + n[1] + 2 < tk.length + 0 && tk[i + n[1] + 1].equals("y") && tk[i + n[1] + 2].equals("media")) sec += 1800; }
            else if (u.startsWith("minuto")) { sec += n[0] * 60; hit = true; }
            else if (u.startsWith("segundo")) { sec += n[0]; hit = true; }
            i += n[1];
        }
        return hit ? sec : 0;
    }

    /* "a las seis y media de la tarde" -> {18, 30}; "en diez minutos" -> hora de ahora + 10 min; null si no hay hora */
    public static int[] parseTime(String s, Calendar now) {
        Matcher rel = Pattern.compile("\\ben (\\w+(?: y \\w+)?) (minutos?|horas?)\\b").matcher(s);
        if (rel.find()) {
            int[] n = num(words(rel.group(1)), 0);
            if (n != null) {
                Calendar c = (Calendar) now.clone();
                c.add(rel.group(2).startsWith("hora") ? Calendar.HOUR_OF_DAY : Calendar.MINUTE, n[0]);
                return new int[]{c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE)};
            }
        }
        Matcher m = Pattern.compile("\\ba (?:las|la) (.+)$").matcher(s);
        String rest = m.find() ? m.group(1) : s;
        String[] tk = words(rest);
        int[] hn = num(tk, 0);
        if (hn == null) { m = Pattern.compile("\\b(?:las|la) (.+)$").matcher(s); if (m.find()) { tk = words(m.group(1)); hn = num(tk, 0); } }
        if (hn == null) return null;
        int h = hn[0], min = 0, i = hn[1];
        if (i < tk.length && tk[i].equals("y") && i + 1 < tk.length) {
            if (tk[i + 1].equals("media")) { min = 30; i += 2; }
            else if (tk[i + 1].equals("cuarto")) { min = 15; i += 2; }
            else { int[] mn = num(tk, i + 1); if (mn != null) { min = mn[0]; i += 1 + mn[1]; } }
        } else if (i < tk.length && tk[i].equals("menos") && i + 1 < tk.length) {
            if (tk[i + 1].equals("cuarto")) { min = 45; h -= 1; i += 2; }
            else { int[] mn = num(tk, i + 1); if (mn != null) { min = 60 - mn[0]; h -= 1; i += 1 + mn[1]; } }
        } else if (i < tk.length && tk[i].equals("en") && i + 1 < tk.length && tk[i + 1].equals("punto")) {
            i += 2;
        } else if (i < tk.length) {
            int[] mn = num(tk, i); if (mn != null && mn[0] < 60 && !(i + mn[1] < tk.length && tk[i + mn[1]].startsWith("minuto"))) { min = mn[0]; i += mn[1]; }
        }
        if (h < 0) h += 24;
        if (min < 0 || min > 59 || h > 24) return null;
        boolean am = s.matches(".*\\bde la (manana|madrugada)\\b.*");
        boolean pm = s.matches(".*\\bde la (tarde|noche)\\b.*") || s.matches(".*\\b(p\\.? ?m)\\b.*");
        boolean mediodia = s.matches(".*\\b(del mediodia|medio dia|mediodia)\\b.*");
        if (mediodia && h == 12) { /* 12:xx */ }
        else if (am) { if (h == 12) h = 0; }
        else if (pm) { if (h < 12) h += 12; else if (h == 12 && s.matches(".*\\bde la noche\\b.*")) h = 0; }
        else if (h >= 1 && h <= 12) {
            // sin "de la mañana/tarde": toma la próxima vez que cae esa hora
            int h1 = h % 12, h2 = h1 + 12;
            int nowMin = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE);
            int d1 = ((h1 * 60 + min) - nowMin + 1440) % 1440, d2 = ((h2 * 60 + min) - nowMin + 1440) % 1440;
            h = d1 <= d2 ? h1 : h2;
        }
        if (h == 24) h = 0;
        return new int[]{h, min};
    }

    private static String cleanName(String n) {
        String s = fold(n).replaceAll("\\s+", " ").trim();
        s = s.replaceAll("^(mi|mis|la|el|a|al)\\s+", "").replaceAll("\\s+(por favor|porfa|ahora|ya)$", "").trim();
        return s;
    }

    private static final Pattern MSG = Pattern.compile("(?:escrib\\w*|mand\\w*|envi\\w*|chate\\w*|whatsappe\\w*|saluda\\w*|avisa\\w*)\\s+(?:un\\s+|el\\s+|otro\\s+)?(?:mensaje\\s+|whatsapp\\s+|wasap\\s+|wsp\\s+|audio\\s+)?(?:por\\s+(?:whatsapp|wasap|wsp)\\s+)?(?:a|al|para)\\s+(?:mi\\s+)?(.+)$");
    private static final Pattern SPLIT = Pattern.compile("^(.+?)\\s*(?:,|:|\\bdiciendo\\b|\\bque diga\\b|\\bque dice\\b|\\by dile\\b|\\bdile\\b|\\bcon el mensaje\\b|\\bque\\b|\\bpara decirle\\b|\\bpara avisarle\\b)\\s*(.+)$");

    public static Cmd parse(String text, Calendar now) {
        if (text == null || text.trim().isEmpty() || text.length() > 400) return null;
        Txt c = new Txt(text);
        c.strip("^(?:(?:oye|hola|hey|colita|cola ita|coli ta|por favor|porfa|ya|ahora|a ver|me puedes|me podrias|puedes|podrias|quiero que|necesito que|quisiera que|dime que)\\b\\s*)+");
        String s = c.cleanL();
        if (s.isEmpty()) return null;
        Cmd r = new Cmd(); Matcher m;

        if (s.matches("^(contesta|contestar|contestame|atiende|atender|responde|responder|acepta|aceptar|levanta|contestala|atiendela|respondela)\\b.*")
                && (s.matches(".*\\b(llamada|telefono|celular|llamando)\\b.*") || s.matches("^(contestala|atiendela|respondela|contesta|atiende)$"))) { r.type = "contestar"; return r; }
        if (s.matches("^(cuelga|colgar|corta|cortar|termina|terminar|finaliza|finalizar|rechaza|rechazar|cuelgale|cortale|rechazala|cortala)\\b.*")
                && (s.matches(".*\\b(llamada|telefono)\\b.*") || s.matches("^(cuelga|colgar|cuelgale|cortale|rechaza|rechazala|corta|cortala)$"))) { r.type = "colgar"; return r; }

        if (s.matches(".*\\bque hora (es|son)\\b.*") || s.matches(".*\\bdime la hora\\b.*")) { r.type = "hora"; return r; }
        if (s.matches(".*\\bque (dia|fecha) (es|es hoy|estamos)\\b.*") || s.matches(".*\\bque dia es hoy\\b.*")) { r.type = "fecha"; return r; }

        if (s.matches(".*\\b(temporizador|timer|cuenta regresiva)\\b.*")) { r.type = "temporizador"; r.n1 = timerSeconds(s); return r; }
        if (s.matches(".*\\balarma\\b.*") || s.matches("^despiertame\\b.*")) {
            if (s.matches(".*\\b(quita|quitar|borra|borrar|elimina|cancela|cancelar|apaga)\\b.*")) return null;
            r.type = "alarma"; int[] t = parseTime(s, now); if (t != null) { r.n1 = t[0]; r.n2 = t[1]; } return r;
        }

        if (s.matches("^(abre|abrir|abreme|activa|enciende|prende|inicia|iniciar|lanza)\\s+(la\\s+|mi\\s+|el\\s+)?(camara|camara de fotos|camara de video)\\b.*") && !s.matches(".*(escan|document|traduc|identific|codigo|\\bqr\\b|barras|pdf|colita).*")) {
            r.type = "camara"; r.flag = s.contains("video"); return r;
        }
        if (s.matches("^(toma|tomame|saca|sacame|hazme|haz|tomar|sacar)\\s+(una\\s+)?foto\\b.*")) { r.type = "camara"; return r; }
        if (s.matches("^(graba|grabame|grabar|filma|filmame)\\s+(un\\s+)?video\\b.*")) { r.type = "camara"; r.flag = true; return r; }

        m = Pattern.compile("^(?:llama|llamar|llamale|llamalo|llamala|marca|marcar|telefonea|comunicame con|haz una llamada a|hazme una llamada a|hacer una llamada a|quiero llamar a|quiero hablar con|realiza una llamada a)\\s+(?:(?:a|al|a la|con)\\s+)?(.+)$").matcher(s);
        if (m.find()) { String who = cleanName(m.group(1)); if (!who.isEmpty()) { r.type = "llamar"; r.a = who; return r; } }

        // WhatsApp
        boolean hasWa = s.matches(".*\\b(whatsapp|wasap|wsap|wsp|guasap|whats)\\b.*");
        Txt w = new Txt(c);
        w.strip("^(?:abre|abrir|abreme|inicia)\\s+(?:el\\s+|la\\s+)?(?:app\\s+de\\s+)?(?:whatsapp|wasap|wsp|whats)\\s*(?:y|para|e)?\\s*");
        Txt wt = new Txt(w.clean());
        String ws = wt.l;
        if ((hasWa || ws.matches(".*\\b(mensaje|escrib\\w*|dile|diles|chatea\\w*)\\b.*")) && !ws.matches(".*\\b(correo|email|mail|sms|gmail)\\b.*")) {
            String who = "", txt = "";
            Matcher mm = MSG.matcher(ws);
            if (mm.find()) {
                String rest = mm.group(1); int off = mm.start(1);
                Matcher sp = SPLIT.matcher(rest);
                if (sp.find()) { who = sp.group(1); txt = wt.t.substring(off + sp.start(2)).trim(); } else who = rest;
            } else if ((mm = Pattern.compile("^(?:dile|diles|avisale|avisales|decile)\\s+a\\s+(?:mi\\s+)?(.+?)\\s+que\\s+(.+)$").matcher(ws)).find()) {
                who = mm.group(1); txt = wt.t.substring(mm.start(2)).trim();
            } else if ((mm = Pattern.compile("^(?:escribele|escribeles|mandale|mandales|enviale|enviales|chatea(?:le)?)\\s+(?:a\\s+)?(?:mi\\s+)?(.+)$").matcher(ws)).find()) {
                String rest = mm.group(1); int off = mm.start(1);
                Matcher sp = SPLIT.matcher(rest);
                if (sp.find()) { who = sp.group(1); txt = wt.t.substring(off + sp.start(2)).trim(); } else who = rest;
            }
            who = cleanName(who);
            if (!who.isEmpty() && who.length() <= 40 && !who.matches(".*\\b(que|diciendo)\\b.*") && (hasWa || ws.matches(".*\\b(mensaje|escrib\\w*|dile|mandale|enviale|chat\\w*)\\b.*"))) {
                r.type = "whatsapp"; r.a = who; r.b = txt.replaceAll("^[,:;\\s]+", "").trim(); return r;
            }
        }

        // música
        Matcher vm = Pattern.compile("^(reproduce|reproducir|reproduzca|reproducime|pon|ponme|ponle|poner|toca|tocame|tocar|escuchar|play|busca|buscame|buscar)\\b").matcher(s);
        boolean isVm = vm.find();
        Matcher wm = Pattern.compile("^(?:quiero\\s+)?(escuchar|oir|ver)\\b").matcher(s);
        boolean isWm = wm.find();
        if (isVm || isWm) {
            String app = "";
            if (s.matches(".*\\b(youtube music|yt music|ytmusic|you tube music|youtube musica)\\b.*")) app = "youtube music";
            else if (s.matches(".*\\bspotify\\b.*")) app = "spotify";
            else if (s.matches(".*\\b(youtube|you tube)\\b.*")) app = "youtube";
            boolean musicWord = s.matches(".*\\b(cancion|tema|musica|disco|album|playlist|lista de reproduccion|rola)\\b.*");
            if (!app.isEmpty() || musicWord || (isVm && vm.group(1).equals("toca") && s.split(" ").length > 2)) {
                Txt q = new Txt(c.clean());
                q.strip("^(?:quiero\\s+)?(?:reproduce|reproducir|reproduzca|reproducime|pon|ponme|ponle|poner|toca|tocame|tocar|escuchar|oir|ver|play|busca|buscame|buscar)\\s+");
                q.strip("\\b(?:en|con|por|desde|de)\\s+(?:la\\s+app\\s+(?:de\\s+)?)?(?:youtube music|yt music|ytmusic|you tube music|spotify|youtube|you tube)\\b");
                q.strip("^(?:la\\s+|el\\s+|una\\s+|un\\s+|algo\\s+de\\s+)?(?:cancion|tema|musica|disco|album|playlist|lista de reproduccion|video|videos)\\s+(?:de\\s+|del\\s+|llamad[ao]\\s+)?");
                q.strip("^(?:de|del|la|el)\\s+");
                r.type = "musica"; r.a = q.clean(); r.b = app.isEmpty() ? "youtube music" : app; return r;
            }
        }

        // ir / navegar
        m = Pattern.compile("^(?:llevame|guiame|navega|navegar|navegame|ruta|dame la ruta|indicame|quiero ir|como llego|como ir|como puedo llegar|como se llega)\\s*(?:a|al|a la|hasta|hacia|para ir a)?\\s+(.+)$").matcher(s);
        if (m.find()) { String d = m.group(1).replaceAll("^(?:a|al|la|el)\\s+", "").trim(); if (d.length() > 2) { r.type = "ir"; r.a = d; return r; } }

        // abrir una app
        m = Pattern.compile("^(?:abre|abrir|abreme|abrime|inicia|iniciar|lanza|lanzar|ejecuta|ejecutar|entra a|entrar a)\\s+(?:el\\s+|la\\s+|los\\s+|las\\s+|mi\\s+|mis\\s+)?(?:app\\s+|aplicacion\\s+|programa\\s+)?(?:de\\s+|del\\s+)?(.+)$").matcher(s);
        if (m.find()) { String a = m.group(1).replaceAll("\\s+(por favor|porfa)$", "").trim(); if (!a.isEmpty() && a.length() <= 40) { r.type = "abrir"; r.a = a; return r; } }
        return null;
    }

    /* "si", "dale", "claro"... -> 1; "no", "cancela"... -> 0; otra cosa -> -1 */
    /* ---- palabra de llamado «colita», tolerante a como la escribe el modelo de voz ---- */
    private static int lev(String a, String b) {
        int[] prev = new int[b.length() + 1], cur = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) prev[j] = j;
        for (int i = 1; i <= a.length(); i++) {
            cur[0] = i;
            for (int j = 1; j <= b.length(); j++) cur[j] = Math.min(Math.min(cur[j - 1], prev[j]) + 1, prev[j - 1] + (a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1));
            int[] t = prev; prev = cur; cur = t;
        }
        return prev[b.length()];
    }

    public static boolean isWakeWord(String text) {
        if (text == null) return false;
        String[] tk = words(fold(text).replaceAll("[^a-z0-9\\s]", " ").trim());
        for (int i = 0; i < tk.length; i++) {
            String w = tk[i];
            if (w.length() >= 4 && (w.startsWith("col") || w.startsWith("kol") || w.startsWith("cul")) && lev(w, "colita") <= 2) return true;
            if (i + 1 < tk.length) {
                String j = w + tk[i + 1];
                if (j.length() >= 5 && j.startsWith("co") && lev(j, "colita") <= 2) return true;
            }
        }
        return false;
    }

    /* como parse, pero si el modelo metió palabras sueltas al inicio («cuando colita qué hora es») las va quitando */
    public static Cmd parseLoose(String text, Calendar now) {
        Cmd c = parse(text, now);
        if (c != null) return c;
        String[] tk = words(text == null ? "" : text);
        for (int drop = 1; drop <= 3 && drop < tk.length; drop++) {
            StringBuilder sb = new StringBuilder();
            for (int i = drop; i < tk.length; i++) sb.append(i > drop ? " " : "").append(tk[i]);
            c = parse(sb.toString(), now);
            if (c != null) return c;
        }
        return null;
    }

    /* amplificación digital: el micrófono de algunos Xiaomi entrega la voz muy baja */
    public static float gainFor(float peakEma) { return Math.max(2f, Math.min(10f, 9000f / Math.max(300f, peakEma))); }

    public static int amplify(byte[] b, int n, float gain) {
        int peak = 0;
        for (int i = 0; i + 1 < n; i += 2) {
            int v = (short) ((b[i] & 0xff) | (b[i + 1] << 8));
            int a = Math.abs(v); if (a > peak) peak = a;
            int o = Math.round(v * gain); if (o > 32767) o = 32767; if (o < -32768) o = -32768;
            b[i] = (byte) (o & 0xff); b[i + 1] = (byte) ((o >> 8) & 0xff);
        }
        return peak;
    }

    public static int yesNo(String text) {
        String s = fold(text).replaceAll("[^a-z ]", " ").replaceAll("\\s+", " ").trim();
        if (s.isEmpty()) return -1;
        if (s.matches(".*\\b(no|cancela|cancelar|cancelalo|mejor no|nada)\\b.*")) return 0;
        if (s.matches(".*\\b(si|dale|claro|ok|okey|llama|llamala|llamalo|correcto|afirmativo|confirmo)\\b.*")) return 1;
        return -1;
    }

    /* normaliza un nombre de app dicho en voz alta */
    public static String appName(String a) {
        String s = fold(a).trim();
        if (s.matches("(whatsapp|wasap|wsap|wsp|guasap|whats|whatsap)")) return "whatsapp";
        if (s.matches("(you tube|youtube|yutub)")) return "youtube";
        if (s.matches("(you tube music|youtube music|yt music|ytmusic|youtube musica)")) return "youtube music";
        return s;
    }
}
