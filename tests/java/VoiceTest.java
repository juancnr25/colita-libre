package colita.test;

import java.util.Calendar;
import java.util.GregorianCalendar;

public class VoiceTest {
    static int bad = 0, total = 0;
    static void eq(String name, Object got, Object exp) {
        total++;
        boolean ok = String.valueOf(got).equals(String.valueOf(exp));
        if (!ok) bad++;
        System.out.println((ok ? "✓ " : "✗ ") + name + (ok ? "" : "  — recibí " + got + " y esperaba " + exp));
    }
    static String p(String t, Calendar now) { VoiceCommands.Cmd c = VoiceCommands.parse(t, now); return c == null ? "null" : c.type; }
    static VoiceCommands.Cmd c(String t, Calendar now) { return VoiceCommands.parse(t, now); }

    public static void main(String[] a) {
        Calendar now = new GregorianCalendar(2026, Calendar.DECEMBER, 9, 22, 11);   // 10:11 p. m.
        // música
        VoiceCommands.Cmd m = c("reproduce bohemian rhapsody en youtube music", now);
        eq("música: consulta", m.type + "|" + m.a + "|" + m.b, "musica|bohemian rhapsody|youtube music");
        m = c("colita reproduce la canción fix you de coldplay", now);
        eq("música con wake y 'la canción'", m.type + "|" + m.a, "musica|fix you de coldplay");
        m = c("pon la canción de soda stereo", now); eq("música sin app usa YouTube Music", m.type + "|" + m.a + "|" + m.b, "musica|soda stereo|youtube music");
        m = c("toca pintura fresca de los mirlos en spotify", now); eq("música en Spotify", m.a + "|" + m.b, "pintura fresca de los mirlos|spotify");
        m = c("ponme música de los mirlos", now); eq("ponme música de…", m.type + "|" + m.a, "musica|los mirlos");
        eq("pon una alarma no es música", p("pon una alarma a las seis", now), "alarma");
        // whatsapp
        m = c("oye colita escríbele a mamá que ya llegué", now); eq("whatsapp con texto (conserva tildes)", m.type + "|" + m.a + "|" + m.b, "whatsapp|mama|ya llegué");
        m = c("abre el whatsapp para enviar mensaje a mamá", now); eq("whatsapp sin texto", m.type + "|" + m.a + "|" + m.b, "whatsapp|mama|");
        m = c("manda un mensaje a mi esposa diciendo voy tarde", now); eq("whatsapp 'diciendo'", m.a + "|" + m.b, "esposa|voy tarde");
        m = c("dile a papá que lo llamo en la noche", now); eq("dile a papá que…", m.type + "|" + m.a + "|" + m.b, "whatsapp|papa|lo llamo en la noche");
        m = c("envía un whatsapp a carlos ramirez que ya subí el ast", now); eq("whatsapp a nombre compuesto", m.a + "|" + m.b, "carlos ramirez|ya subí el ast");
        eq("abre whatsapp solo abre la app", p("abre whatsapp", now), "abrir");
        eq("correo no es whatsapp", p("mándale un correo a juan", now), "null");
        // llamadas
        m = c("llama a mamá", now); eq("llamar", m.type + "|" + m.a, "llamar|mama");
        m = c("llámale a carlos ramirez", now); eq("llámale a…", m.type + "|" + m.a, "llamar|carlos ramirez");
        eq("llámame cuando llegues no es llamada", p("llámame cuando llegues", now), "null");
        eq("contesta la llamada", p("contesta la llamada", now), "contestar");
        eq("atiende", p("atiende", now), "contestar");
        eq("cuelga", p("cuelga", now), "colgar");
        eq("rechaza la llamada", p("rechaza la llamada", now), "colgar");
        // cámara, apps, rutas
        eq("abre la cámara", p("abre la cámara", now), "camara");
        eq("graba un video", c("graba un video", now).flag, true);
        eq("abre youtube music", c("abre youtube music", now).type + "|" + c("abre youtube music", now).a, "abrir|youtube music");
        eq("abre la calculadora", c("abre la calculadora", now).a, "calculadora");
        eq("cómo llego al muelle de malvinas", c("cómo llego al muelle de malvinas", now).a, "muelle de malvinas");
        // hora y fecha
        eq("qué hora es", p("qué hora es", now), "hora");
        eq("qué día es hoy", p("qué día es hoy", now), "fecha");
        // temporizador
        eq("temporizador diez minutos", c("pon un temporizador de diez minutos", now).n1, 600);
        eq("temporizador media hora", c("temporizador de media hora", now).n1, 1800);
        eq("temporizador una hora y media", c("temporizador de una hora y media", now).n1, 5400);
        eq("temporizador 45 s", c("temporizador de cuarenta y cinco segundos", now).n1, 45);
        eq("temporizador sin tiempo", c("pon un temporizador", now).n1, 0);
        // alarma
        VoiceCommands.Cmd al = c("ponme una alarma a las seis y media de la mañana", now); eq("alarma 6:30 am", al.n1 + ":" + al.n2, "6:30");
        al = c("ponme una alarma a las cinco y cuarto de la tarde", now); eq("alarma 17:15", al.n1 + ":" + al.n2, "17:15");
        al = c("despiértame a las siete menos cuarto de la mañana", now); eq("alarma 6:45", al.n1 + ":" + al.n2, "6:45");
        al = c("pon una alarma a las doce de la noche", now); eq("alarma medianoche", al.n1 + ":" + al.n2, "0:0");
        al = c("pon una alarma a las seis", now); eq("alarma 'las seis' a las 10 p. m. cae mañana 6:00", al.n1 + ":" + al.n2, "6:0");
        al = c("pon una alarma a las ocho", now); eq("alarma 'las ocho' a las 10 p. m. es 20:00 (mañana)", al.n1 + ":" + al.n2, "8:0");
        al = c("pon una alarma a las dieciocho treinta", now); eq("alarma 18:30", al.n1 + ":" + al.n2, "18:30");
        al = c("pon una alarma en veinte minutos", now); eq("alarma en 20 min", al.n1 + ":" + al.n2, "22:31");
        al = c("pon una alarma a las seis y diez de la mañana", now); eq("alarma 6:10", al.n1 + ":" + al.n2, "6:10");
        al = c("pon una alarma", now); eq("alarma sin hora", al.n1, -1);
        eq("quita la alarma no la crea", p("quita la alarma de las seis", now), "null");
        // otras
        eq("frase libre no es orden", p("explícame qué es un ast", now), "null");
        eq("vacío", p("", now), "null");
        eq("sí", VoiceCommands.yesNo("sí llámala"), 1);
        eq("dale", VoiceCommands.yesNo("dale"), 1);
        eq("no", VoiceCommands.yesNo("no mejor no"), 0);
        eq("ruido", VoiceCommands.yesNo("el carro pasó"), -1);
        eq("app wasap", VoiceCommands.appName("wasap"), "whatsapp");
        // palabra de llamado y órdenes con ruido al inicio
        for (String w : new String[]{"colita", "cola ita", "coli ta", "colida", "colitas", "co lita", "oye cola", "colina", "coleta", "con lita"}) eq("wake: " + w, VoiceCommands.isWakeWord(w), true);
        for (String w : new String[]{"cosita", "comida", "casita", "color", "qué hora es", "cuando llegues", "", "la fila del banco es larga y lenta"}) eq("no wake: " + w, VoiceCommands.isWakeWord(w), false);
        eq("ruido inicial: cuando colita qué hora es", p("cuando colita qué hora es", now), "hora");
        eq("ruido inicial: la cola ita llama a mamá", p("la cola ita llama a mamá", now), "null");
        eq("loose: la cola ita llama a mamá", VoiceCommands.parseLoose("la cola ita llama a mamá", now).type, "llamar");
        eq("loose: sin orden sigue siendo null", VoiceCommands.parseLoose("el carro pasó por la calle", now), null);
        eq("loose: orden limpia", VoiceCommands.parseLoose("qué hora es", now).type, "hora");
        byte[] b = new byte[]{(byte) 0xE8, 0x03, (byte) 0x18, (byte) 0xFC, (byte) 0xFF, 0x7F};   // 1000, -1000, 32767
        int pk = VoiceCommands.amplify(b, 6, 4f);
        eq("amplify: pico original", pk, 32767);
        eq("amplify: x4", ((short) ((b[0] & 0xff) | (b[1] << 8))) + "|" + ((short) ((b[2] & 0xff) | (b[3] << 8))) + "|" + ((short) ((b[4] & 0xff) | (b[5] << 8))), "4000|-4000|32767");
        eq("gain: voz baja sube", VoiceCommands.gainFor(1500f), 6f);
        eq("gain: tope 10", VoiceCommands.gainFor(100f), 10f);
        eq("gain: piso 2", VoiceCommands.gainFor(30000f), 2f);
        System.out.println("\n" + (total - bad) + "/" + total + " bien");
        System.exit(bad == 0 ? 0 : 1);
    }
}
