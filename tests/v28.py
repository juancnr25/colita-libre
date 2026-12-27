"""v2.8: biblioteca con citas, cupo repartido, privacidad en SST, examen y vínculo entre aparatos."""
import asyncio, json, os, subprocess, tempfile, time, urllib.request
HERE=os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE,'offline.py')).read().split('async def boot')[0]); SHOT=os.environ.get('SHOTS') or tempfile.mkdtemp()
SP=8797; srv=subprocess.Popen(['node','--no-warnings',os.path.join(HERE,'js','sync_server.mjs'),str(SP)])
def http(p, b=None): return json.loads(urllib.request.urlopen(urllib.request.Request(f'http://localhost:{SP}{p}', data=json.dumps(b or {}).encode()), timeout=5).read())
log=[]; fuera=set(); resp={'t':'<emo>alegre</emo>Hola, ¿qué revisamos hoy?'}
CORS={'access-control-allow-origin':'*','access-control-expose-headers':'x-ratelimit-limit-requests'}
async def ia(route):
    b=json.loads(route.request.post_data or '{}'); b['_p']='gem' if 'generativelanguage' in route.request.url else 'groq'; log.append(b)
    if b['model'] in fuera: await route.fulfill(status=429, headers=CORS, body=json.dumps({'error':{'message':f"Rate limit reached for model {b['model']} on requests per day (RPD): Limit 100, Used 100. Please try again in 14m24s."}})); return
    m=b['messages'][-1]['content']; m=m if isinstance(m,str) else m[0]['text']
    if 'Eres examinador' in m:
        import re; ns=re.findall(r'^\[(\d+)\]', m, re.M); t=json.dumps({'preguntas':[{'n':int(n),'pregunta':f'Pregunta {n} de prueba, ¿cuál corresponde?','opciones':['La correcta','Otra','Una más','La última'],'correcta':0,'porque':'Lo dice el artículo.'} for n in ns]})
    else: t=resp['t']
    await route.fulfill(status=200, headers={**CORS,'content-type':'text/event-stream'}, body=sse(t)[:-len('data: [DONE]\n\n')]+'data: '+json.dumps({'choices':[],'x_groq':{'usage':{'prompt_tokens':1800,'completion_tokens':200,'total_tokens':2000}}})+'\n\ndata: [DONE]\n\n')
async def nuevo(b, gem='', nombre='JC'):
    ctx=await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, has_touch=True, accept_downloads=True); pg=await ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    await ctx.route('https://api.groq.com/**', ia); await ctx.route('https://generativelanguage.googleapis.com/**', ia); await ctx.route('**/generate_204*', GST_OK)
    await pg.goto(URL); await pg.wait_for_timeout(900); await pg.fill('#wName',nombre); await pg.fill('#wKey','gsk_test'); await pg.click('#welSheet summary'); await pg.fill('#wGem',gem); await pg.click('#btnStart'); await pg.wait_for_timeout(500)
    await pg.evaluate("S.autoSpeak=false; saveS()"); return ctx,pg,errs
async def espera(pg, js, ms=20000):
    try: await pg.wait_for_function(js, timeout=ms); return True
    except Exception: return False
async def di(pg, t, ms=15000):
    n=await pg.evaluate("document.querySelectorAll('#chat .msg.bot, #chat .msg.err').length"); await pg.fill('#txt', t); await pg.click('#send')
    await espera(pg, f"document.querySelectorAll('#chat .msg.bot, #chat .msg.err').length>{n} && !thinking", ms); await pg.wait_for_timeout(250)
    return await pg.evaluate("[...document.querySelectorAll('#chat .msg.bot, #chat .msg.err')].pop().innerText")
sis=lambda: log[-1]['messages'][0]['content']
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome')); ctx,pg,errs=await nuevo(b, 'AIza_test')
    # ---------- gasto por mensaje
    await di(pg,'hola, cómo estás'); corto=len(sis()); check('G1 en una charla sin archivos el prompt baja a menos de 6.500 caracteres', corto<6500, corto)
    check('G2 lo que cambia va al final (así Groq lo guarda en caché)', sis().index('Hoy es')>len(sis())*0.8 and 'AHORA MISMO' in sis())
    await di(pg,'convierte esto a pdf'); check('G3 si habla de archivos lleva las instrucciones completas', 'Acciones posibles' in sis() and len(sis())>corto+3000, len(sis()))
    # ---------- cupo
    await pg.evaluate("S.route=false; saveS(); newChat()"); fuera.add('openai/gpt-oss-120b'); n=len(log); t=await di(pg,'hola uno'); check('Q1 se agota un modelo y contesta el siguiente', [x['model'] for x in log[n:]]==['openai/gpt-oss-120b','qwen/qwen3.8-27b'] and 'qué revisamos' in t, [x['model'] for x in log[n:]])
    n=len(log); await di(pg,'hola dos'); check('Q2 el agotado no se vuelve a tocar', [x['model'] for x in log[n:]]==['qwen/qwen3.8-27b'], [x['model'] for x in log[n:]])
    fuera.update(['qwen/qwen3.8-27b','openai/gpt-oss-20b']); await di(pg,'hola tres'); check('Q3 sin Groq pasa a Gemini Flash-Lite, que da 500 al día', log[-1]['model']=='gemini-3.5-flash-lite', log[-1]['model'])
    await modo(pg,'sst'); n=len(log); t=await di(pg,'hola cuatro'); check('P1 en modo SST nada va a Gemini, aunque Groq esté agotado', not any(x['_p']=='gem' for x in log[n:]) and 'cupo de Groq' in t and '429' not in t, t[:160])
    await ajustes(pg,'cupo'); await pg.wait_for_timeout(300); q=await pg.inner_text('#cupoBox'); check('Q4 Ajustes muestra el cupo por modelo', '100 de 100' in q and 'Flash-Lite' in q and '1 de 500' in q, q[:160]); await pg.evaluate("document.querySelector('#cupoBox').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(250); await pg.screenshot(path=SHOT+'/cupo.png')
    check('P2 el bloqueo viene activado', await pg.is_checked('#sPriv')); await pg.evaluate("document.querySelector('#setSheet').classList.remove('open')"); fuera.clear(); await pg.evaluate("cuE=CU.vacio(); cupoSave()")
    await pg.evaluate("setTalk('vivo'); Live.start()"); await pg.wait_for_timeout(300); check('P3 En vivo tampoco arranca en modo SST', not await pg.evaluate('Live.on')); await pg.evaluate("setTalk('ptt')")
    # ---------- biblioteca
    t=await di(pg,'¿qué dice mi biblioteca sobre el comité?'); check('B1 vacía: explica qué cargar y ofrece abrirla', 'vacía' in t and await pg.locator('.next button:has-text("Abrir la biblioteca")').count()==1, t[:90])
    await panel(pg,'[data-ir=biblioteca]'); await pg.set_input_files('#bibFile',[os.path.join(FIX,'normas legales actualizadas.pdf'),os.path.join(FIX,'Instructivo_embarcaciones Rev02.docx')])
    check('B2 carga el PDF y el Word', await espera(pg,"document.querySelectorAll('#bibList .remRow').length==2",60000)); l=await pg.inner_text('#bibList'); check('B3 reconoce que el PDF trae dos normas', 'Ley 29783 y D.S. 005-2012-TR' in l and '8 artículos' in l and 'Instructivo embarcaciones Rev02' in l, l)
    ch=await pg.evaluate("DB.get('biblio:idx').then(i=>DB.get('biblio:doc:'+i[0].id)).then(d=>d.chunks)"); a29=[c for c in ch if c['a']=='art. 29']
    check('B4 lee tres columnas sin mezclarlas', {c['d'] for c in a29}=={'Ley 29783','D.S. 005-2012-TR'} and a29[0]['x'].startswith('Artículo 29. Comités de seguridad\nLos empleadores con veinte o más trabajadores a su cargo constituyen un comité paritario. El empleador documenta la medida y la comunica a los trabajadores'), a29[0]['x'][:200] if a29 else ch[:3])
    await pg.fill('#bibQ','plazo accidente mortal'); await pg.wait_for_timeout(600); h=await pg.inner_text('#bibRes .bibHit:first-child b'); check('B5 buscar funciona en el teléfono', h.startswith('Ley 29783, art. 82, pág.'), h); await pg.screenshot(path=SHOT+'/biblioteca.png')
    await pg.fill('#bibQ','viento'); await pg.wait_for_timeout(500); h=await pg.inner_text('#bibRes .bibHit:first-child b'); check('B6 el Word se cita por el título, sin inventar numeral', h=='Instructivo embarcaciones Rev02, «Condiciones de viento»', h)
    await pg.evaluate("document.querySelector('#bibSheet').classList.remove('open')"); resp['t']='<emo>alegre</emo>Con veinte o más trabajadores [1]. También lo dice el artículo 77 [9].'; n=len(log); t=await di(pg,'¿desde cuántos trabajadores es obligatorio el comité?')
    s=sis(); check('B7 la IA recibe el artículo correcto como única fuente', '[1] Ley 29783, art. 29, pág.' in s and 'ÚNICA fuente' in s and len(s)<14500, len(s))
    check('B8 la pregunta con biblioteca va a Groq', log[-1]['_p']=='groq' and len(log)==n+1); src=await pg.locator('#chat .src.bib').last.inner_text()
    check('B9 muestra la cita del índice, quita la inventada y avisa el artículo sin respaldo', 'Ley 29783, art. 29, pág.' in src and '[9]' not in t and 'artículo 77' in t.split('Ojo:')[-1], t); await pg.wait_for_timeout(300); await pg.screenshot(path=SHOT+'/cita.png')
    await pg.click('#chat .cit'); await pg.wait_for_timeout(500); x=await pg.inner_text('#bibLee .card'); check('B10 tocar la cita abre el texto literal', 'veinte o más trabajadores' in x and x.startswith('Ley 29783, art. 29'), x[:120]); await pg.screenshot(path=SHOT+'/articulo.png'); await pg.evaluate("document.querySelector('#bibLee').classList.remove('open')")
    n=len(log); await di(pg,'¿y en cuántas horas aviso?'); check('B11 una repregunta corta sigue buscando en la biblioteca', 'BIBLIOTECA DE' in sis())
    n=len(log); await di(pg,'gracias'); check('B12 "gracias" no arrastra la biblioteca', 'BIBLIOTECA DE' not in sis())
    await pg.evaluate("loadChat(chat.id)"); await pg.wait_for_timeout(700); check('B13 las citas siguen al reabrir la conversación', await pg.locator('#chat .cit').count()>=1); check('B14 la voz no lee los números de cita', await pg.evaluate("speechText('Con veinte trabajadores [1].')")=='Con veinte trabajadores.')
    # ---------- examen
    await panel(pg,'[data-ir=biblioteca]'); await pg.click('#bibExamen'); await pg.wait_for_timeout(500); await pg.click('#exGo'); ok=await espera(pg,"document.querySelector('.exO')",20000); check('X1 crea las preguntas', ok); 
    await pg.evaluate("[...document.querySelectorAll('.exO button')].find(b=>b.textContent!=='La correcta').click()"); await pg.wait_for_timeout(300); r=await pg.inner_text('#exR'); check('X2 al fallar explica y muestra el artículo', 'No era esa' in r and ', art.' in r, r); await pg.screenshot(path=SHOT+'/examen.png')
    tot=int((await pg.inner_text('#exT')).split(' de ')[1])
    for i in range(tot):
        if i: await pg.evaluate("[...document.querySelectorAll('.exO button')].find(b=>b.textContent==='La correcta').click()"); await pg.wait_for_timeout(150)
        await pg.click('#exSig'); await pg.wait_for_timeout(150)
    r=await pg.inner_text('#exBody'); check('X3 da la nota y qué repasar', f'Acertaste {tot-1} de {tot}' in r and ', art.' in r, r[:120]); check('X4 recuerda lo que fallaste', await pg.evaluate("DB.get('biblio:fallos').then(f=>Object.keys(f).length)")==1); await pg.evaluate("document.querySelectorAll('.sheet.open').forEach(s=>s.classList.remove('open'))")
    # ---------- fotos con Groq
    n=len(log); await pg.evaluate("newChat()"); await pg.evaluate("async()=>{const c=document.createElement('canvas');c.width=c.height=64;const u=c.toDataURL('image/jpeg');await send('¿qué riesgo ves?',[],[u])}"); await pg.wait_for_timeout(600); check('I1 en modo SST las fotos las mira Groq (Qwen), no Gemini', log[-1]['model']=='qwen/qwen3.8-27b' and isinstance(log[-1]['messages'][-1]['content'],list) and not any(x['_p']=='gem' for x in log[n:]), log[-1]['model'])
    # ---------- vínculo
    cod=http('/t/codigo')['c']; await pg.evaluate("P.facts=['usa Xiaomi 12']; saveP(); Rem.add('Revisar eslingas', Date.now()+864e5)"); await ajustes(pg,'tel')
    await pg.fill('#enlCod','cualquier cosa'); await pg.click('#enlGo'); await pg.wait_for_timeout(500); check('E1 un código malo se explica', 'no está completo' in await pg.inner_text('#enlEst'))
    await pg.fill('#enlCod','1234567890:'+'A'*35); await pg.click('#enlGo'); await pg.wait_for_timeout(400); check('E1b si pegas el token de BotFather lo explica y lo borra de la caja', 'BotFather' in await pg.inner_text('#enlEst') and await pg.input_value('#enlCod')=='')
    await pg.fill('#enlCod','Toca el código:\n\n'+cod+'\n\nSirve en todos'); await pg.click('#enlGo'); ok=await espera(pg,"!document.querySelector('#enlOn').hidden",20000); await espera(pg,"document.querySelector('#enlEst').textContent.startsWith('Última')",20000); check('E2 vincula aunque pegues el mensaje entero', ok, await pg.inner_text('#enlEst')); await pg.evaluate("document.querySelector('#enlOn').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(200); await pg.screenshot(path=SHOT+'/vinculo.png')
    R=http('/t/reg'); k=R['reg']['map']; check('E3 suben perfil, recordatorio, biblioteca y uso', 'f:usa Xiaomi 12' in k and sum(x.startswith('r:') for x in k)==1 and len(R['docs'])==2 and any(x.startswith('c:') for x in k), [x[:30] for x in k])
    n0=http('/t/reg')['n']; await pg.wait_for_timeout(4000); check('E4 no se queda sincronizando en círculo', http('/t/reg')['n']-n0<=1, http('/t/reg')['n']-n0)
    ctx2,pg2,errs2=await nuevo(b,'','Juan'); await ajustes(pg2,'tel'); await pg2.fill('#enlCod',cod); await pg2.click('#enlGo'); await espera(pg2,"document.querySelector('#enlEst').textContent.startsWith('Última')",25000)
    st=await pg2.evaluate("(async()=>({n:P.name,f:P.facts,r:Rem.list.map(r=>r.text),b:(await (await BIB()).lista()).map(d=>d.corto),h:(await DB.get('biblio:doc:'+(await DB.get('biblio:idx'))[0].id)).chunks.length}))()"); check('E5 el segundo aparato recibe todo, con el nombre que ya tenías', st['n']=='JC' and st['f']==['usa Xiaomi 12'] and st['r']==['Revisar eslingas'] and len(st['b'])==2 and st['h']>8, st)
    check('B15 el documento ocupa varias páginas y cada artículo guarda la suya', len({c['p'] for c in ch})>=2 and all(c['q']>=c['p'] for c in ch), [(c['a'],c['p'],c['q']) for c in ch])
    await pg2.evaluate("Rem.done(Rem.list[0].id)"); await pg2.evaluate("(async()=>{P.facts.push('repara televisores'); await saveP(); const B=await BIB(); const l=await B.lista(); })()"); await pg2.wait_for_timeout(3500); http('/t/poner',{'r:tg1':[{'text':'Creado en Telegram','at':int(time.time()*1000)+7200000,'done':False,'made':1},int(time.time()*1000)]})
    await pg.evaluate("ENL.sync()"); await pg.wait_for_timeout(1500); st=await pg.evaluate("({f:P.facts,r:Rem.list.map(r=>[r.text,r.done])})"); check('E6 los cambios del otro aparato y de Telegram llegan al primero', 'repara televisores' in st['f'] and ['Revisar eslingas',True] in st['r'] and ['Creado en Telegram',False] in st['r'], st)
    await pg.evaluate("(async()=>{P.facts=P.facts.filter(f=>f!=='usa Xiaomi 12'); await saveP(); await ENL.sync()})()"); await pg.wait_for_timeout(1000); await pg2.evaluate("ENL.sync()"); await pg2.wait_for_timeout(1000); check('E7 lo que borras en uno se borra en el otro', await pg2.evaluate("P.facts")==['repara televisores'], await pg2.evaluate("P.facts"))
    http('/t/anular'); await pg.evaluate("ENL.sync(true)"); await pg.wait_for_timeout(800); check('E8 si anulas el código, la app lo dice y no pierde nada', 'ya no vale' in await pg.inner_text('#enlEst') and await pg.evaluate("Rem.list.length")==2, await pg.inner_text('#enlEst'))
    # ---------- sin internet y copia
    async with pg.expect_download(timeout=15000) as dl: await pg.evaluate("backupExport({pdf:false})")
    d=await dl.value; import zipfile; z=json.loads(zipfile.ZipFile(await d.path()).read('colita.json')); check('C1 la copia de seguridad incluye la biblioteca y no el código de vínculo', len(z['biblioteca']['idx'])==2 and 'enlace' not in json.dumps(list(z.keys())) and cod[7:40] not in json.dumps(z)[:200000])
    await pg.evaluate("document.querySelector('#setSheet').classList.remove('open')"); await ctx.set_offline(True); await pg.wait_for_timeout(500); await panel(pg,'[data-ir=biblioteca]'); await pg.fill('#bibQ','supervisor de seguridad'); await pg.wait_for_timeout(600); h=await pg.inner_text('#bibRes .bibHit:first-child b'); check('C2 sin internet la biblioteca se puede consultar', 'art. 30' in h, h); await ctx.set_offline(False)
    check('Z sin errores de JavaScript', not errs and not errs2, (errs+errs2)[:4]); await b.close()
  print(f"\n{sum(res)}/{len(res)} bien"); return 0 if all(res) else 1
try: code=asyncio.run(main())
finally: srv.kill()
sys.exit(code)
