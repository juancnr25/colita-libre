"""v3.0: conversar por voz con el dictado del teléfono, con el dictado preciso (Whisper) y en vivo (Gemini Live simulado)."""
import asyncio, base64, json, os, sys, tempfile
HERE=os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE,'offline.py')).read().split('async def main')[0]); SHOT=os.environ.get('SHOTS') or tempfile.mkdtemp()
SR="""(()=>{window.__sr={dice:'qué viento detiene el izaje',err:null,n:0};class R{start(){const me=this;window.__sr.n++;window.__sr.yo=me;setTimeout(()=>{if(window.__sr.err){me.onerror&&me.onerror({error:window.__sr.err});me.onend&&me.onend();return}
 const r=[{transcript:window.__sr.dice}];r.isFinal=true;me.onresult&&me.onresult({resultIndex:0,results:window.__sr.dice?[r]:[]});if(!me.continuous)setTimeout(()=>me.stop(),60)},120)}stop(){if(this.f)return;this.f=1;setTimeout(()=>this.onend&&this.onend(),30)}abort(){this.stop()}}window.webkitSpeechRecognition=R;window.SpeechRecognition=undefined;
 window.__dijo=[];window.speechSynthesis.speak=u=>{window.__dijo.push(u.text);setTimeout(()=>{u.onstart&&u.onstart({});setTimeout(()=>u.onend&&u.onend({}),60)},20)};window.speechSynthesis.cancel=()=>{}})()"""
log=[]
async def ia(route):
    q=route.request
    if 'transcriptions' in q.url:
        log.append({'audio':len(q.post_data_buffer or b''),'cuerpo':(q.post_data_buffer or b'')[:200000]}); await route.fulfill(status=200, headers={'access-control-allow-origin':'*','content-type':'application/json'}, body=json.dumps({'text':'revisa el grillete de la eslinga','duration':1.6,'segments':[{'start':0,'end':1.6,'text':' revisa el grillete de la eslinga'}]})); return
    b=json.loads(q.post_data or '{}'); log.append(b); await route.fulfill(status=200, headers={'content-type':'text/event-stream','access-control-allow-origin':'*'}, body=sse('<emo>alegre</emo>Se para a 32 km/h. ¿Te explico por qué?'))
async def espera(pg, js, ms=12000):
    try: await pg.wait_for_function(js, timeout=ms); return True
    except Exception: return False
async def nuevo(b, init=SR, vivo=None):
    ctx=await b.new_context(viewport={'width':390,'height':844}, has_touch=True, permissions=['microphone']); pg=await ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    if init: await ctx.add_init_script(init)
    await ctx.route('https://api.groq.com/**', ia); await ctx.route('**/generate_204*', GST_OK)
    if vivo: await pg.route_web_socket(re.compile('BidiGenerateContent'), vivo)
    await pg.goto(URL); await pg.wait_for_timeout(900)
    await pg.fill('#wName','JC'); await pg.fill('#wKey','gsk_test'); await pg.click('#btnStart'); await pg.wait_for_timeout(600); return ctx,pg,errs
async def aprieta(pg, sel, ms):
    x=await pg.locator(sel).bounding_box(); await pg.mouse.move(x['x']+x['width']/2, x['y']+x['height']/2); await pg.mouse.down(); await pg.wait_for_timeout(ms); await pg.mouse.up()
def pcm(ms=120): return base64.b64encode(b'\x10\x00'*int(24*ms)).decode()
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'), args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required'])
    rec={'setup':None,'audio':0,'texto':[]}
    def ws(sock):
        def msg(m):
            j=json.loads(m)
            if 'setup' in j: rec['setup']=j['setup']; sock.send(json.dumps({'setupComplete':{}}))
            elif 'clientContent' in j: sock.send(json.dumps({'serverContent':{'modelTurn':{'parts':[{'inlineData':{'mimeType':'audio/pcm;rate=24000','data':pcm()}}]},'outputTranscription':{'text':'¡Hola, JC! ¿Qué revisamos hoy?'}}})); sock.send(json.dumps({'serverContent':{'turnComplete':True}}))
            elif 'realtimeInput' in j and 'audio' in j['realtimeInput']:
                rec['audio']+=1
                if rec['audio']==8:
                    sock.send(json.dumps({'serverContent':{'inputTranscription':{'text':'háblame del viento'}}})); sock.send(json.dumps({'serverContent':{'modelTurn':{'parts':[{'inlineData':{'mimeType':'audio/pcm;rate=24000','data':pcm()}}]},'outputTranscription':{'text':'El viento empuja la carga como una vela.'}}})); sock.send(json.dumps({'serverContent':{'turnComplete':True}}))
        sock.on_message(msg)
    ctx,pg,errs=await nuevo(b, vivo=ws)
    # ---------- mantener para hablar
    await pg.click('#btnVoz'); await pg.wait_for_timeout(500); check('V1 el botón de voz abre la pantalla con Colita grande', await pg.evaluate("document.querySelector('#vozView').classList.contains('open') && !!document.querySelector('#vLugar #mascot')"))
    await aprieta(pg,'#micV',500); ok=await espera(pg,"document.querySelector('#vTxt').textContent.includes('32 km/h')"); check('V2 mantener, hablar y soltar: pregunta y contesta', ok and 'qué viento' in json.dumps(log[-1]['messages'][-1], ensure_ascii=False), await pg.inner_text('#vTxt'))
    check('V3 lo dice en voz alta', await espera(pg,"window.__dijo.join(' ').includes('32 km/h')"), await pg.evaluate('window.__dijo')); await pg.click('#vChat'); await pg.wait_for_timeout(300); t=await pg.inner_text('#chat'); check('V4 al volver al chat está todo escrito', 'qué viento detiene el izaje' in t.lower() and '32 km/h' in t)
    # ---------- manos libres
    await pg.click('#btnVoz'); await pg.wait_for_timeout(300); await pg.click('#talk [data-t=manos]'); n=await pg.evaluate('__sr.n'); m=len(log); await pg.click('#micV'); ok=await espera(pg,f"__sr.n>={n+2}",15000); check('V5 manos libres: contesta y vuelve a escuchar solo', ok and len(log)>m); await pg.evaluate("__sr.dice=''"); await pg.click('#vFin'); await pg.wait_for_timeout(400); check('V6 terminar suelta el micrófono', not await pg.evaluate('handsFree || Rec.on') and not await pg.evaluate("document.querySelector('#vozView').classList.contains('open')"))
    # ---------- dictar en la caja
    await pg.evaluate("__sr.dice='pide la eslinga a bodega'"); m=len(log); await aprieta(pg,'#mic',80); await pg.wait_for_timeout(700); await aprieta(pg,'#mic',80); await pg.wait_for_timeout(400); v=await pg.input_value('#txt'); check('V7 tocar el micrófono dicta y te deja revisar', v=='Pide la eslinga a bodega' and len(log)==m, v); await pg.fill('#txt','')
    # ---------- el navegador no deja dictar (iPhone instalado): pasa al preciso
    await pg.evaluate("__sr.err='service-not-allowed'"); await aprieta(pg,'#mic',80); await pg.wait_for_timeout(700); check('V8 si el teléfono no deja dictar, cambia al dictado preciso y lo dice', await pg.evaluate("S.dict")=='preciso' and 'preciso' in await pg.inner_text('#toast'))
    m=len(log); await pg.evaluate("S.vocab='Criogénica, Slug Catcher'"); await aprieta(pg,'#mic',80); await pg.wait_for_timeout(1500); await aprieta(pg,'#mic',80); await espera(pg,"document.querySelector('#txt').value.length>5"); v=await pg.input_value('#txt'); au=[x for x in log[m:] if 'audio' in x]
    check('V9 dictado preciso: graba, manda a Whisper con tu vocabulario y escribe', v=='Revisa el grillete de la eslinga' and len(au)==1 and au[0]['audio']>2000 and 'Slug Catcher'.encode() in au[0]['cuerpo'] and b'whisper-large-v3' in au[0]['cuerpo'], (v,[x['audio'] for x in au])); await pg.fill('#txt','')
    m=len(log); await aprieta(pg,'#mic',1500); ok=await espera(pg,"document.querySelector('#chat').innerText.toLowerCase().includes('revisa el grillete') && !thinking"); check('V10 mantener y soltar manda de frente', ok and any('messages' in x for x in log[m:]))
    # ---------- en vivo
    await pg.evaluate("S.keys.gemini='AIza_test';setSpeak(true,true);saveS()"); await pg.click('#btnVoz'); await pg.wait_for_timeout(300); await pg.click('#talk [data-t=vivo]'); await pg.click('#micV'); ok=await espera(pg,"document.querySelector('#chat').innerText.includes('como una vela')",20000); await pg.wait_for_timeout(300); await pg.screenshot(path=SHOT+'/vivo.png')
    check('L1 en vivo: se conecta, saluda, te escucha y contesta', ok and rec['audio']>=8 and 'Colita' in json.dumps(rec['setup'], ensure_ascii=False), rec['audio']); check('L2 lo hablado queda en la conversación', await pg.evaluate("chat.messages.slice(-2).map(m=>m.role+':'+m.content).join('|')")=='user:háblame del viento|assistant:El viento empuja la carga como una vela.', await pg.evaluate("chat.messages.slice(-3).map(m=>m.content)"))
    await pg.click('#vFin'); await pg.wait_for_timeout(500); check('L3 terminar corta la sesión', not await pg.evaluate('Live.on'))
    check('Z sin errores de página', not errs, errs[:4]); await ctx.close()
    # ---------- navegador sin dictado: también funciona, con Whisper
    ctx,pg,errs=await nuevo(b,"window.webkitSpeechRecognition=undefined;window.SpeechRecognition=undefined;"); await pg.evaluate("S.autoSpeak=false;setSpeak(false,true)"); await pg.click('#btnVoz'); await pg.wait_for_timeout(400); m=len(log); await aprieta(pg,'#micV',1600); ok=await espera(pg,"document.querySelector('#vTxt').textContent.includes('32 km/h')"); check('N1 sin dictado del sistema, la voz funciona con Whisper', ok and any('audio' in x for x in log[m:]), await pg.inner_text('#vTxt')); check('N2 sin errores', not errs, errs[:3]); await ctx.close()
    await b.close()
  print(f"\n{sum(res)}/{len(res)} bien"); return 0 if all(res) else 1
sys.exit(asyncio.run(main()))
