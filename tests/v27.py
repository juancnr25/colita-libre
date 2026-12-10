import asyncio, json, sys, re, os
HERE=os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE,'offline.py')).read().split('async def main')[0])
INIT="""
window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',registerPlugin:n=>window.Capacitor.Plugins[n],
 Plugins:{
  Filesystem:{checkPermissions:async()=>({publicStorage:'granted'}),requestPermissions:async()=>({publicStorage:'granted'}),writeFile:async o=>({uri:'file:///cache/'+o.path})},
  Share:{share:async o=>({})}, App:{addListener:async()=>({remove(){}}),exitApp:async()=>({})},
  TextToSpeech:{speak:async()=>({}),stop:async()=>({}),getSupportedVoices:async()=>({voices:[]}),getSupportedLanguages:async()=>({languages:[]})},
  SpeechRecognition:{available:async()=>({available:false}),checkPermissions:async()=>({speechRecognition:'denied'}),requestPermissions:async()=>({speechRecognition:'denied'}),addListener:async()=>({remove(){}}),stop:async()=>({}),removeAllListeners:async()=>({})},
  LocalNotifications:{checkPermissions:async()=>({display:'granted'}),requestPermissions:async()=>({display:'granted'}),schedule:async()=>({}),cancel:async()=>({}),addListener:async()=>({remove(){}}),createChannel:async()=>({})}
 }};
(function(){
 const get=(k,d)=>{try{const v=sessionStorage.getItem(k);return v===null?d:JSON.parse(v)}catch(e){return d}};
 const set=(k,v)=>sessionStorage.setItem(k,JSON.stringify(v));
 window.__ph=[]; const L=(n,...a)=>{window.__ph.push([n,...a]);};
 window.__perms={mic:get('mic',false),notif:false,contacts:true,call:true,answer:true};
 window.__grant=get('grant',true);
 window.__wk={running:get('run',false),state:'detenido',heard:'',last:'',reply:'',err:'',wakeMode:'modo exacto',level:0,wakes:0,wanted:false};
 window.ColitaPhone={
  hasPerm:k=>!!window.__perms[k], ask:k=>{L('ask',k); if(window.__grant) setTimeout(()=>{window.__perms[k]=true;set('mic',true)},300);},
  open:n=>{L('open',n);return 'no'}, music:()=>'ok', youtube:()=>'ok', whatsapp:()=>'ok', call:()=>'ok', dial:()=>'ok', answer:()=>'ok', hangup:()=>'ok', camera:()=>'ok', alarm:()=>'ok', timer:()=>'ok', navigate:()=>'ok', contacts:()=>'[]',
  wakeStart:()=>{ if(!window.__perms.mic) return 'perm_mic'; L('wakeStart'); window.__wk.running=true; window.__wk.state='escuchando'; window.__wk.wanted=true; set('run',true); return 'ok'; },
  wakeStop:()=>{ L('wakeStop'); window.__wk.running=false; window.__wk.state='detenido'; set('run',false); },
  wakeLearn:()=>{ L('wakeLearn'); window.__wk.learning=true; return 'ok'; }, wakeForget:()=>{ L('wakeForget'); window.__wk.phrases=0; return 'ok'; },
  wakeWanted:()=>window.__wk.wanted, wakeStatus:()=>JSON.stringify(window.__wk),
  setAliases:j=>{L('aliases',j)}, check:k=>k==='battery', openSetting:k=>{L('setting',k);return 'ok'}
 };
})();
"""
async def main():
    async with async_playwright() as p:
        # ---- PWA: no existe
        b0,ctx0,pg0,l0=await boot(p)
        await pg0.click('#btnSet'); await pg0.wait_for_timeout(500)
        check('W1 en la PWA no aparece la escucha con pantalla apagada', await pg0.evaluate("document.querySelector('#wakeBox').hidden"))
        await b0.close()
        # ---- APK
        b,ctx,pg,logs=await boot(p, init=INIT)
        await pg.click('#btnSet'); await pg.wait_for_timeout(500)
        check('W2 en la APK aparece el interruptor, apagado', await pg.evaluate("!document.querySelector('#wakeBox').hidden && !document.querySelector('#wakeSw').checked"))
        line=await pg.inner_text('#wakeLine'); check('W3 dice "Apagada"', 'Apagada' in line, line)
        # mic sin permiso: Android lo pide, luego arranca
        await pg.click('#wakeSw'); await pg.wait_for_timeout(2500)
        h=await pg.evaluate("window.__ph.map(x=>x[0])")
        check('W4 pide el permiso del micrófono y arranca el servicio', 'ask' in h and 'wakeStart' in h, h)
        check('W5 queda activada', await pg.evaluate("S.wake===true && document.querySelector('#wakeSw').checked"))
        check('W6 la primera vez abre la guía', await pg.evaluate("document.querySelector('#wakeSheet').classList.contains('open')"))
        rows=await pg.evaluate("[...document.querySelectorAll('#wkList .wkRow')].map(r=>r.innerText.replace(/\\n/g,' | '))")
        check('W7 la guía lista permisos con su estado', len(rows)==5 and any('Mostrar sobre otras apps' in r and 'Falta' in r for r in rows) and any('Batería' in r and 'Listo' in r for r in rows), rows)
        await pg.click('#wkList [data-k=overlay]'); await pg.wait_for_timeout(300)
        check('W8 el botón abre la pantalla de Android del permiso', ['setting','overlay'] in await pg.evaluate("window.__ph"))
        await pg.evaluate("Object.assign(window.__wk,{heard:'colita',last:'qué hora es',reply:'Son las diez y diez de la noche.',wakes:3,level:40})"); await pg.wait_for_timeout(1700)
        live=await pg.inner_text('#wkLive')
        check('W9 el estado en vivo muestra lo que oyó, la orden y la respuesta', 'qué hora es' in live and 'Son las diez' in live and '3' in live and 'Escuchando' in live, live[:200])
        await pg.screenshot(path='/tmp/v27_guia.png')
        await pg.click('#wkLearn'); await pg.wait_for_timeout(300)
        await pg.evaluate("Object.assign(window.__wk,{learning:true,learnLog:'cola ita | colita'})"); await pg.wait_for_timeout(1700)
        live=await pg.inner_text('#wkLive')
        check('W16 «Enseñarle mi voz» llama al servicio y muestra lo que aprende', 'wakeLearn' in await pg.evaluate("window.__ph.map(x=>x[0])") and 'cola ita' in live, live[-120:])
        await pg.click('#wkForget'); await pg.wait_for_timeout(300)
        check('W17 «Olvidar lo aprendido» llama al servicio', 'wakeForget' in await pg.evaluate("window.__ph.map(x=>x[0])"))
        await pg.evaluate("window.__wk.learning=false")
        await pg.click('#wkToggle'); await pg.wait_for_timeout(1200)
        check('W10 se apaga desde la guía', 'wakeStop' in await pg.evaluate("window.__ph.map(x=>x[0])") and await pg.evaluate("S.wake===false"))
        await pg.evaluate("document.querySelector('#wakeSheet').classList.remove('open')")
        # al reabrir la app, si estaba activada, se reanuda sola
        await pg.evaluate("S.wake=true; saveS()"); await pg.evaluate("window.__wk.running=false; sessionStorage.setItem('run','false')")
        await pg.reload(); await pg.wait_for_timeout(3500)
        h=await pg.evaluate("window.__ph.map(x=>x[0])")
        check('W11 al abrir la app, la escucha se reanuda sola si estaba activada', 'wakeStart' in h, h)
        # alias para el servicio
        await say(pg,'guarda a mamá como 987 654 321'); await pg.wait_for_timeout(1500)
        al=[x for x in await pg.evaluate("window.__ph") if x[0]=='aliases']
        check('W12 los contactos guardados se pasan al servicio', al and '"mama"' in al[-1][1] and '51987654321' in al[-1][1], al[-1:] )
        # sin permiso de micrófono
        await pg.evaluate("S.wake=false; saveS(); window.__perms.mic=false; window.__grant=false; sessionStorage.setItem('mic','false'); window.__ph.length=0")
        await pg.click('#btnSet'); await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('#wakeSw').checked=false")
        await pg.click('#wakeSw'); await pg.wait_for_timeout(33000)
        toast=await pg.inner_text('#toast')
        check('W13 si no das el permiso, no se activa y lo dice', await pg.evaluate("S.wake===false && !document.querySelector('#wakeSw').checked") and 'micrófono' in toast, toast)
        check('W14 sin permiso no se arranca el servicio', 'wakeStart' not in await pg.evaluate("window.__ph.map(x=>x[0])"))
        check('W15 sin errores en consola', not [l for l in logs if 'PAGEERROR' in l], [l for l in logs if 'PAGEERROR' in l][:3])
        await b.close()
    print(f"\n{sum(res)}/{len(res)} bien"); sys.exit(0 if all(res) else 1)
asyncio.run(main())
