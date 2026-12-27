import asyncio, json, sys, re, os
HERE=os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE,'offline.py')).read().split('async def main')[0])
INIT="""
window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',registerPlugin:n=>window.Capacitor.Plugins[n],
 Plugins:{
  Filesystem:{checkPermissions:async()=>({publicStorage:'granted'}),requestPermissions:async()=>({publicStorage:'granted'}),writeFile:async o=>({uri:'file:///cache/'+o.path})},
  Share:{share:async o=>({})},
  App:{addListener:async(n,f)=>{(window.__app=window.__app||{})[n]=f;return {remove(){}}},exitApp:async()=>({}),minimizeApp:async()=>{window.__min=(window.__min||0)+1}},
  TextToSpeech:{speak:async()=>({}),stop:async()=>({}),getSupportedVoices:async()=>({voices:[]}),getSupportedLanguages:async()=>({languages:[]})},
  SpeechRecognition:{available:async()=>({available:false}),checkPermissions:async()=>({speechRecognition:'denied'}),requestPermissions:async()=>({speechRecognition:'denied'}),addListener:async()=>({remove(){}}),stop:async()=>({}),removeAllListeners:async()=>({})},
  LocalNotifications:{checkPermissions:async()=>({display:'granted'}),requestPermissions:async()=>({display:'granted'}),schedule:async()=>({}),cancel:async()=>({}),addListener:async()=>({remove(){}}),createChannel:async()=>({})}
 }};
window.__ph=[]; window.__perms={call:false,contacts:false,answer:false}; window.__ring=true;
const L=(n,...a)=>{window.__ph.push([n,...a]);};
const fold=s=>s.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'');
const CT=[{name:'Mamá',number:'987654321'},{name:'Carlos Ramirez',number:'+51911222333'},{name:'Carlos Díaz',number:'955111222'}];
window.ColitaPhone={
 hasPerm:k=>!!window.__perms[k], ask:k=>{L('ask',k); setTimeout(()=>{window.__perms[k]=true},300);},
 open:n=>{L('open',n); const ok={'whatsapp':'WhatsApp','youtube music':'YT Music'}[n.toLowerCase()]; return ok?'ok:'+ok:'no';},
 music:(q,a)=>{L('music',q,a);return 'ok';}, youtube:q=>{L('youtube',q);return 'ok';},
 whatsapp:(n,t)=>{L('whatsapp',n,t);return 'ok';},
 call:n=>{L('call',n);return window.__perms.call?'ok':'perm';}, dial:n=>{L('dial',n);return 'ok';},
 answer:()=>{L('answer'); return !window.__perms.answer?'perm':(window.__ring?'ok':'none');},
 hangup:()=>{L('hangup'); return !window.__perms.answer?'perm':(window.__ring?'ok':'none');},
 camera:v=>{L('camera',v);return 'ok';}, alarm:(h,m,g)=>{L('alarm',h,m);return 'ok';}, timer:(s,g)=>{L('timer',s);return 'ok';},
 navigate:d=>{L('navigate',d);return 'ok';},
 contacts:q=>{L('contacts',q); if(!window.__perms.contacts) return '[]'; const f=fold(q); const ex=CT.filter(c=>fold(c.name)===f); const l=ex.length?ex:CT.filter(c=>fold(c.name).includes(f)); return JSON.stringify(l);}
};
"""
async def botlast(pg): return await pg.evaluate("[...document.querySelectorAll('#chat .msg.bot')].pop().innerText")
async def ph(pg): return await pg.evaluate("window.__ph")
async def clear(pg): await pg.evaluate("window.__ph.length=0")
async def main():
    async with async_playwright() as p:
        b,ctx,pg,logs=await boot(p, init=INIT)
        # P1 música
        await say(pg,'reproduce la canción Bohemian Rhapsody en YouTube Music'); await pg.wait_for_timeout(1000)
        h=await ph(pg); check('P1 música: pide a YouTube Music la canción, sin usar la IA', ['music','Bohemian Rhapsody','youtube music'] in h and len(calls)==0, h)
        t=await botlast(pg); check('P2 Colita confirma lo que hizo', 'Bohemian Rhapsody' in t, t[:90])
        # P3 WhatsApp mamá (pide permiso de contactos una vez)
        await clear(pg); await say(pg,'abre el WhatsApp para enviar mensaje a mamá'); await pg.wait_for_timeout(2200)
        h=await ph(pg); check('P3 pide el permiso de contactos y abre el chat de mamá', ['ask','contacts'] in h and ['whatsapp','51987654321',''] in h, h)
        await clear(pg); await say(pg,'escríbele a mamá que ya llegué'); await pg.wait_for_timeout(1200)
        h=await ph(pg); check('P4 WhatsApp con el mensaje escrito', ['whatsapp','51987654321','ya llegué'] in h, h)
        t=await botlast(pg); check('P5 avisa que toque Enviar', 'Enviar' in t, t[:100])
        # llamadas: confirmar antes de marcar
        await clear(pg); await say(pg,'llama a mamá'); await pg.wait_for_timeout(1200)
        h=await ph(pg); chips=await pg.evaluate("[...document.querySelectorAll('.next button')].map(b=>b.textContent)")
        check('P6 llamar pide confirmación y no marca solo', not any(x[0]=='call' for x in h) and any('llamar a Mamá' in c for c in chips), [h,chips])
        await pg.click('.next button:has-text("Sí, llamar")'); await pg.wait_for_timeout(2500)
        h=await ph(pg); calls_=[x for x in h if x[0]=='call']
        check('P7 al confirmar pide el permiso y marca', ['ask','call'] in h and len(calls_)==2 and calls_[-1][1]=='51987654321', h)
        t=await pg.evaluate("document.querySelector('#chat').innerText"); check('P8 dice que está llamando', 'Llamando a Mamá' in t, t[-120:])
        # dos Carlos
        await clear(pg); await say(pg,'llama a Carlos'); await pg.wait_for_timeout(1200)
        chips=await pg.evaluate("[...document.querySelectorAll('.next button')].map(b=>b.textContent)")
        check('P9 si hay dos contactos, pregunta a cuál', len(chips)==2 and any('Ramirez' in c for c in chips) and any('Díaz' in c for c in chips), chips)
        await pg.click('.next button:has-text("Díaz")'); await pg.wait_for_timeout(1000)
        chips=await pg.evaluate("[...document.querySelectorAll('.next button')].map(b=>b.textContent)")
        check('P10 luego pide confirmar la llamada', any('Sí, llamar a Carlos Díaz' in c for c in chips), chips)
        await pg.click('.next button:has-text("No, cancelar")'); await pg.wait_for_timeout(700)
        h=await ph(pg); check('P11 cancelar no llama', not any(x[0]=='call' for x in h))
        # cámara
        await clear(pg); await say(pg,'abre la cámara'); await pg.wait_for_timeout(900)
        h=await ph(pg); check('P12 abre la cámara del teléfono', ['camera',False] in h, h)
        await clear(pg); await say(pg,'graba un video'); await pg.wait_for_timeout(900)
        h=await ph(pg); check('P13 graba un video', ['camera',True] in h, h)
        # contestar y colgar (primero pide permiso)
        await clear(pg); await pg.evaluate("window.__perms.answer=false"); await say(pg,'contesta la llamada'); await pg.wait_for_timeout(2200)
        h=await ph(pg); check('P14 contestar: pide permiso y contesta', ['ask','answer'] in h and len([x for x in h if x[0]=='answer'])==2, h)
        t=await botlast(pg); check('P15 dice que contestó', 'Contesté' in t, t[:80])
        await pg.evaluate("window.__ring=false"); await clear(pg); await say(pg,'cuelga'); await pg.wait_for_timeout(900)
        t=await botlast(pg); check('P16 colgar sin llamada lo dice', 'No hay ninguna llamada' in t, t[:80])
        # alarma y temporizador
        await clear(pg); await say(pg,'ponme una alarma a las 6:30 de la mañana'); await pg.wait_for_timeout(1500)
        h=await ph(pg); check('P17 alarma real a las 6:30', ['alarm',6,30] in h, h)
        await clear(pg); await say(pg,'pon un temporizador de 10 minutos'); await pg.wait_for_timeout(900)
        h=await ph(pg); check('P18 temporizador de 600 s', ['timer',600] in h, h)
        await clear(pg); await say(pg,'ponme una alarma'); await pg.wait_for_timeout(900)
        t=await botlast(pg); check('P19 alarma sin hora pregunta la hora', 'qué hora' in t.lower(), t[:80])
        await say(pg,'a las 5 y media de la tarde'); await pg.wait_for_timeout(1200)
        h=await ph(pg); check('P20 responde la hora y la pone', ['alarm',17,30] in h, h)
        # abrir apps
        await clear(pg); await say(pg,'abre YouTube Music'); await pg.wait_for_timeout(900)
        h=await ph(pg); check('P21 abre una app por nombre', ['open','youtube music'] in h, h)
        await clear(pg); await say(pg,'abre la pizarra mágica'); await pg.wait_for_timeout(900)
        t=await botlast(pg); check('P22 app que no existe: lo dice', 'No encuentro una app' in t, t[:80])
        n0=len(calls); await clear(pg); await say(pg,'abre mis recordatorios'); await pg.wait_for_timeout(1500)
        check('P23 "abre mis recordatorios" no se confunde con una app', not any(x[0]=='open' for x in await ph(pg)) and len(calls)>n0)
        # ir
        await clear(pg); await say(pg,'cómo llego al muelle de Malvinas'); await pg.wait_for_timeout(900)
        h=await ph(pg); check('P24 abre la ruta', ['navigate','muelle de malvinas'] in h, h)
        # contacto desconocido: pide el número y lo guarda
        await clear(pg); await pg.evaluate("window.__perms.contacts=true"); await say(pg,'llama a Tío Pepe'); await pg.wait_for_timeout(1200)
        t=await botlast(pg); check('P25 contacto desconocido: pide el número', 'Dime su número' in t, t[:100])
        await say(pg,'987 111 222'); await pg.wait_for_timeout(1500)
        saved=await pg.evaluate("DB.get('contacts')"); chips=await pg.evaluate("[...document.querySelectorAll('.next button')].map(b=>b.textContent)")
        check('P26 guarda el número y pide confirmar', saved and saved.get('tio pepe',{}).get('number')=='51987111222' and saved['tio pepe']['name']=='Tío Pepe' and any('Sí, llamar a Tío Pepe' in c for c in chips), [saved,chips])
        await pg.click('.next button:has-text("No, cancelar")'); await pg.wait_for_timeout(500)
        await say(pg,'guarda a mi jefe como 912 345 678'); await pg.wait_for_timeout(900)
        t=await botlast(pg); check('P27 guardar contacto por orden', 'Guardé a' in t and '51 912 345 678' in t, t[:100])
        # la IA pide llamar: igual se confirma
        async def aiCall(route):
            body=json.loads(route.request.post_data); calls.append(body)
            await route.fulfill(status=200, headers={'content-type':'text/event-stream','access-control-allow-origin':'*'}, body=sse('<emo>alegre</emo>Claro, te marco con tu mamá.<accion>{"tipo":"tel_llamar","contacto":"mamá"}</accion>'))
        await ctx.route('https://api.groq.com/**', aiCall)
        await clear(pg); await say(pg,'quiero hablar un rato con mi vieja querida'); await pg.wait_for_timeout(3000)
        h=await ph(pg); chips=await pg.evaluate("[...document.querySelectorAll('.next button')].map(b=>b.textContent)")
        check('P28 si la IA ordena llamar, igual pide confirmación', not any(x[0]=='call' for x in h) and any('Sí, llamar' in c for c in chips), [h,chips])
        sysmsg=json.dumps(calls[-1]['messages'][0]['content'], ensure_ascii=False)
        check('P29 en la APK la IA conoce las órdenes del teléfono', 'tel_whatsapp' in sysmsg and 'tel_musica' in sysmsg)
        # botón Atrás de Android
        await pg.evaluate("openRem()"); await pg.wait_for_timeout(300); await pg.evaluate("__app.backButton()"); await pg.wait_for_timeout(200); a=await pg.evaluate("!document.querySelector('.sheet.open')&&!window.__min")
        await pg.evaluate("abrirPanel();__app.backButton()"); a2=await pg.evaluate("!document.body.classList.contains('conPanel')"); await pg.evaluate("__app.backButton()"); await pg.wait_for_timeout(500); a3=await pg.evaluate("document.body.classList.contains('enInicio')&&!window.__min"); await pg.evaluate("__app.backButton()"); a4=await pg.evaluate("window.__min")
        check('P34 Atrás cierra lo de encima, luego vuelve al inicio y al final sale', a and a2 and a3 and a4==1, [a,a2,a3,a4])
        async def lenta(route): await asyncio.sleep(1.6); await aiCall(route)
        await ctx.route('https://api.groq.com/**', lenta); await say(pg,'cuéntame algo del viento'); await pg.wait_for_timeout(500); await pg.evaluate("__app.backButton()"); await pg.wait_for_timeout(2600); check('P35 Atrás mientras responde no corta la respuesta', await pg.evaluate("window.__min==2 && chat.messages.some(m=>m.role==='assistant')")); await ctx.route('https://api.groq.com/**', aiCall)
        # sin internet también funciona
        await ctx.set_offline(True); await pg.wait_for_timeout(500); await clear(pg)
        await say(pg,'reproduce Fix You de Coldplay en Spotify'); await pg.wait_for_timeout(1000)
        h=await ph(pg); check('P30 funciona sin internet', ['music','Fix You de Coldplay','spotify'] in h, h)
        check('P31 sin errores en consola', not [l for l in logs if 'PAGEERROR' in l], [l for l in logs if 'PAGEERROR' in l][:3])
        await b.close()
        # ---- iPhone / PWA: nada de esto debe activarse
        n0=len(calls)
        b2,ctx2,pg2,logs2=await boot(p)
        await ctx2.route('https://api.groq.com/**', groq)
        await say(pg2,'llama a mamá'); await pg2.wait_for_timeout(1800)
        check('P32 en la PWA la orden va a la IA y no a un teléfono', len(calls)>n0 and not await pg2.evaluate("!!window.ColitaPhone"))
        sysmsg=json.dumps(calls[-1]['messages'][0]['content'], ensure_ascii=False)
        check('P33 en la PWA la IA no recibe las órdenes del teléfono', 'tel_whatsapp' not in sysmsg)
        await b2.close()
    print(f"\n{sum(res)}/{len(res)} bien"); sys.exit(0 if all(res) else 1)
asyncio.run(main())
