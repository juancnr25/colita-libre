"""v3.0: inicio, chat con formato, documentos, reuniones, tarjetas, progreso, buscador, modos propios, temas y pantallas anchas."""
import asyncio, json, os, sys, zipfile, io, tempfile
HERE=os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE,'offline.py')).read().split('async def main')[0]); SHOT=os.environ.get('SHOTS') or tempfile.mkdtemp()
R={'t':'<emo>alegre</emo>Hola.'}
TABLA='''<emo>alegre</emo>Tres cosas antes de izar:

1. **Viento:** para a 32 km/h.
2. **Zona de exclusión** con vigía.

| Peligro | Control |
|---|---|
| Carga suspendida | Zona libre |

- [ ] Radios probadas
- [x] Plan firmado

```grafico
{"tipo":"barras","titulo":"TOP por mes","etiquetas":["Oct","Nov"],"series":[{"nombre":"TOP","valores":[12,20]}]}
```

La potencia es $P = V \\cdot I$.
<siguiente>["Arma el AST","¿Y si llueve?"]</siguiente>'''
DOC='''<emo>alegre</emo>Aquí tienes la charla.
<documento titulo="Charla: la línea que no se cruza">
## Gancho

¿Quién ha visto caer una carga?

## Riesgos

1. **Caída** por eslinga dañada.
2. **Golpe** por balanceo.

- [ ] Leí el anemómetro
</documento>
¿La ensayamos?'''
ACTA='''## Resumen

Se revisó el izaje del spool.

## Acuerdos

| Acuerdo | Responsable | Fecha |
|---|---|---|
| Cambiar la eslinga | Carlos | 4 de enero |

<acuerdos>[{"que":"Cambiar la eslinga observada","quien":"Carlos","cuando":"2027-01-04"}]</acuerdos>'''
TJ='Van: [{"p":"¿Con qué viento se para un izaje?","r":"A 32 km/h.","c":"o antes"},{"p":"¿Quién puede detener un izaje?","r":"Cualquiera que vea un riesgo.","c":""},{"p":"¿Qué se mira en un grillete?","r":"El pasador.","c":""},]'
log=[]
async def ia(route):
    q=route.request
    if 'transcriptions' in q.url:
        log.append({'audio':len(q.post_data_buffer or b'')}); await route.fulfill(status=200, headers={'access-control-allow-origin':'*','content-type':'application/json'}, body=json.dumps({'text':'Hoy toca izar el spool.','duration':6.2,'segments':[{'start':0,'end':3,'text':' Hoy toca izar el spool y Carlos cambia la eslinga.','no_speech_prob':.01,'avg_logprob':-.2},{'start':3,'end':6,'text':' Subtítulos realizados por la comunidad de Amara.org'}]})); return
    b=json.loads(q.post_data or '{}'); b['_p']='gem' if 'generativelanguage' in q.url else 'groq'; log.append(b)
    await route.fulfill(status=200, headers={'content-type':'text/event-stream','access-control-allow-origin':'*'}, body=sse(R['t']))
async def nuevo(b, w=390, h=844, tema=None, init=None, movil=True, scheme='dark'):
    ctx=await b.new_context(viewport={'width':w,'height':h}, has_touch=movil, accept_downloads=True, permissions=['microphone'], color_scheme=scheme); pg=await ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
    if init: await ctx.add_init_script(init)
    await ctx.route('https://api.groq.com/**', ia); await ctx.route('https://generativelanguage.googleapis.com/**', ia); await ctx.route('**/generate_204*', GST_OK)
    await pg.goto(URL); await pg.wait_for_timeout(900); await pg.fill('#wName','JC'); await pg.fill('#wKey','gsk_test'); await pg.click('#btnStart'); await pg.wait_for_timeout(600)
    await pg.evaluate("t=>{S.autoSpeak=false;setSpeak(false,true);S.pdfReview=false;if(t)applyTheme(t);saveS()}", tema); return ctx,pg,errs
async def espera(pg, js, ms=15000):
    try: await pg.wait_for_function(js, timeout=ms); return True
    except Exception: return False
async def di(pg, t):
    n=await pg.evaluate("document.querySelectorAll('#chat .msg.bot').length"); await pg.fill('#txt', t); await pg.click('#send'); await espera(pg, f"document.querySelectorAll('#chat .msg.bot').length>{n} && !thinking"); await pg.wait_for_timeout(300)
# nada se sale por los lados y todo lo que se toca mide lo suficiente
ANCHO="""()=>{const w=innerWidth, mal=[]; for(const e of document.querySelectorAll('body *')){ if(e.closest('svg,.lugar,.escena,#mascot,.gato,#pxStage,canvas')||!e.offsetParent||getComputedStyle(e).visibility==='hidden') continue; const r=e.getBoundingClientRect(); if(!r.width||!r.height) continue; let p=e.parentElement, desl=false; while(p&&p!==document.body){const o=getComputedStyle(p).overflowX; if(o==='auto'||o==='scroll'||o==='hidden'){desl=true;break} p=p.parentElement} if(!desl&&(r.right>w+1||r.left<-1)) mal.push(e.tagName+'.'+(e.id||e.className)+' '+Math.round(r.left)+'..'+Math.round(r.right)); } return [document.documentElement.scrollWidth<=w, mal.slice(0,4)]}"""
CHICOS="""()=>[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&!b.closest('#pxStage')).map(b=>[b,b.getBoundingClientRect()]).filter(([b,r])=>r.width&&(r.height<32||r.width<32)&&!b.classList.contains('cit')&&!b.dataset.s&&!b.classList.contains('hi')).map(([b,r])=>(b.id||b.className||b.textContent.trim().slice(0,20))+' '+Math.round(r.width)+'x'+Math.round(r.height)).slice(0,6)"""
SINNOMBRE="()=>[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&!b.textContent.trim()&&!b.getAttribute('aria-label')).map(b=>b.id||b.className||b.outerHTML.slice(0,60)).slice(0,6)"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'), args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']); ctx,pg,errs=await nuevo(b)
    # ---------- inicio
    check('I1 el inicio saluda por tu nombre, con el lugar dibujado', 'JC' in await pg.inner_text('#saludo') and await pg.evaluate("!!document.querySelector('#lugar svg.escena') && document.body.classList.contains('enInicio')"))
    a=await pg.locator('#atajos button').count(); check('I2 seis cosas para empezar', a==6, a)
    await modo(pg,'sst'); s=await pg.evaluate("({acc:document.body.dataset.acc,ropa:document.querySelector('#mascot').dataset.ropa,nom:document.querySelector('#modoNom').textContent,at:document.querySelector('#atajos').innerText})"); check('I3 cada modo cambia color, traje y atajos', s['acc']=='naranja' and s['ropa']=='casco' and 'AST' in s['at'], s)
    # ---------- chat con formato
    R['t']=TABLA; await di(pg,'¿Qué reviso antes de izar?'); h=await pg.evaluate("document.querySelector('#chat .msg.bot').innerHTML")
    check('C1 tabla, casillas, gráfico y fórmula se dibujan', '<table' in h and 'data-chk' in h and 'class="gra' in h and await espera(pg,"document.querySelector('#chat .katex')",8000))
    t=await pg.inner_text('#chat .msg.bot'); check('C2 no se ve el código crudo', not any(x in t for x in ('**','|---','```','<siguiente>','{"tipo"')), t[:200])
    await pg.click('#chat [data-chk="0"]'); await pg.wait_for_timeout(300); await pg.evaluate("loadChat(chat.id)"); await pg.wait_for_timeout(600); check('C3 marcar una casilla queda guardado', await pg.evaluate("document.querySelector('#chat [data-chk=\"0\"]').checked && chat.messages.find(m=>m.role==='assistant').content.includes('- [x] Radios')"))
    n=len(log); await pg.locator('.next button').first.click(); await espera(pg,"!thinking && document.querySelectorAll('#chat .msg.bot').length>1"); check('C4 las sugerencias se mandan con un toque', len(log)>n and 'Arma el AST' in json.dumps(log[-1]['messages'][-1], ensure_ascii=False))
    # editar un mensaje mío rehace desde ahí
    await pg.evaluate("editarMsg(document.querySelector('#chat .msg.user'))"); await pg.wait_for_timeout(250); v=await pg.input_value('#txt'); R['t']='<emo>feliz</emo>Con lluvia, para.'; await pg.fill('#txt','¿Y con lluvia?'); await pg.click('#send'); await espera(pg,"!thinking && document.querySelector('#chat').innerText.includes('Con lluvia, para')"); await pg.wait_for_timeout(300)
    check('C5 editar un mensaje rehace la conversación desde ahí', 'antes de izar' in v and await pg.evaluate("chat.messages.filter(m=>m.role==='user').map(m=>m.content).join()")=='¿Y con lluvia?', v)
    # barra de comandos
    await pg.fill('#txt','/'); await pg.wait_for_timeout(300); vis=await pg.is_visible('#barras'); await pg.fill('#txt','/ast'); await pg.wait_for_timeout(250); t=await pg.inner_text('#barras'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500); check('C6 «/» abre las plantillas y Enter la elige', vis and 'AST' in t and await pg.evaluate("document.querySelector('#tplSheet').classList.contains('open')"), t.replace('\n',' | ')); await pg.evaluate("document.querySelector('#tplSheet').classList.remove('open')"); await pg.fill('#txt','')
    # ---------- documentos
    R['t']=DOC; await pg.evaluate("openTpl('charla')"); await pg.wait_for_timeout(400); await pg.fill('#tf_tema','zona de exclusión'); await pg.click('#tplGo'); await espera(pg,"document.querySelector('#chat .card[data-doc]')"); await pg.wait_for_timeout(400)
    await pg.click('#chat .card[data-doc] [data-a=abrir]'); await pg.wait_for_timeout(500); check('D1 la charla abre en su propia página', await pg.input_value('#dTit')=='Charla: la línea que no se cruza' and 'eslinga dañada' in await pg.inner_text('#dEd'))
    log.clear(); R['t']='## Gancho\n\n¿Quién vio caer una carga hoy?\n\n## Riesgos\n\n1. **Caída** por eslinga dañada.'; await pg.fill('#dPed','hazla más corta'); await pg.click('#dVa'); ok=await espera(pg,"document.querySelector('#dEd').innerText.includes('vio caer una carga hoy')"); check('D2 pedir un cambio lo aplica y guarda la versión anterior', ok and await pg.evaluate("DB.get('doc:'+chat.doc).then(d=>d.v.length>=1 && !d.md.includes('balanceo'))"))
    await pg.evaluate("(()=>{const e=document.querySelector('#dEd p');e.textContent='Texto escrito a mano';e.dispatchEvent(new InputEvent('input',{bubbles:true}))})()"); await pg.wait_for_timeout(1700); check('D3 lo que escribes a mano se guarda solo', await pg.evaluate("DB.get('doc:'+chat.doc).then(d=>d.md.includes('Texto escrito a mano'))"))
    async with pg.expect_download(timeout=20000) as dl: await pg.click('#dSal')
    d=await dl.value; z=zipfile.ZipFile(await d.path()); check('D4 Word desde el editor', d.suggested_filename.endswith('.docx') and 'Texto escrito a mano' in z.read('word/document.xml').decode(), d.suggested_filename)
    await pg.evaluate("(async()=>{const D=await mod('documentos');D.tele(await DB.get('doc:'+chat.doc))})()"); await pg.wait_for_timeout(300); y0=await pg.evaluate("document.querySelector('.tCu').scrollTop"); await pg.click('#tele [data-p]'); await pg.wait_for_timeout(2300); y1=await pg.evaluate("[document.querySelector('#tR').textContent,document.querySelector('#tele .tBar u').style.width]"); check('D5 dar la charla: corre el reloj', y1[0] in ('0:01','0:02','0:03') and y1[1]!='0%', y1); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200); check('D6 Esc sale de la charla y sigue el documento', await pg.evaluate("!document.querySelector('#tele') && document.querySelector('#vDoc').classList.contains('open')")); await pg.evaluate("cerrarVistas()")
    # ---------- reuniones
    await panel(pg,'[data-ir=audio]'); await pg.click('#aGr'); await pg.wait_for_timeout(2600); r1=await pg.inner_text('#gRel'); await pg.click('#gMk'); await pg.click('#gPau'); await pg.wait_for_timeout(500); e=await pg.inner_text('#gEst'); await pg.click('#gPau'); await pg.wait_for_timeout(400); await pg.click('#gFin'); await espera(pg,"document.querySelector('#mAc')"); au=await pg.evaluate("(async()=>{const k=await DB.claves('aud:');const x=await DB.get(k[0]);return [k.length,x.size]})()"); check('A1 graba, marca, pausa y guarda el audio', r1!='0:00' and e=='En pausa' and au[0]==1 and au[1]>3000, (r1,e,au))
    log.clear(); R['t']=ACTA; await pg.click('#mAc'); ok=await espera(pg,"document.querySelector('#vDoc.open #dEd') && document.querySelector('#dEd').innerText.includes('Se revisó el izaje')",20000); check('A2 pasa la voz a texto y arma el acta', ok and any('audio' in x and x['audio']>3000 for x in log) and 'Carlos cambia la eslinga' in json.dumps(log[-1], ensure_ascii=False), [list(x)[:1] for x in log]); check('A3 el texto que Whisper inventa en el silencio no llega', 'Amara' not in json.dumps(log[-1], ensure_ascii=False)); check('A4 el acta no muestra la parte interna', '<acuerdos>' not in await pg.inner_text('#dEd') and '"que"' not in await pg.inner_text('#dEd'))
    await pg.click('#vDoc .vAtras'); await pg.wait_for_timeout(300); await pg.evaluate("(async()=>{const M=await mod('minutas');M.abrir((await M.todas())[0].id)})()"); await pg.wait_for_timeout(400); await pg.click('#mAcu .remRow button'); await pg.wait_for_timeout(400); r=await pg.evaluate("Rem.list.map(r=>[r.text,new Date(r.at).getDate()])"); check('A5 un acuerdo se vuelve recordatorio con su fecha', len(r)==1 and 'eslinga' in r[0][0] and r[0][1]==4, r); await pg.evaluate("cerrarVistas()")
    # nota de voz de WhatsApp
    R['t']='<emo>feliz</emo>En resumen: cambiar la eslinga.'; await pg.evaluate("nueva()"); await pg.wait_for_timeout(400); await pg.evaluate("attachFiles([new File([new Uint8Array(4000)],'PTT-20261226-WA0003.opus',{type:'audio/ogg; codecs=opus'})])"); await pg.wait_for_timeout(3000); t=await pg.inner_text('#chat'); check('A6 una nota de voz compartida llega en texto', 'Hoy toca izar el spool' in t, t[:160].replace('\n',' | '))
    # ---------- tarjetas y progreso
    R['t']=TJ; await panel(pg,'[data-ir=tarjetas]'); await pg.click('#tPri'); await pg.wait_for_timeout(400); await pg.fill('#tTema','izaje con viento'); await pg.click('#tCr'); await espera(pg,"document.querySelector('#tOk')"); await pg.click('#tOk'); await pg.wait_for_timeout(500); c=await pg.evaluate("DB.get('tarjetas').then(t=>t.cartas.length)"); await pg.click('#tRep'); await pg.wait_for_timeout(300)
    for k in ('0','2','3','2'):
        if await pg.query_selector('#tVe'): await pg.click('#tVe'); await pg.wait_for_timeout(120)
        if await pg.query_selector(f'[data-n="{k}"]'): await pg.click(f'[data-n="{k}"]'); await pg.wait_for_timeout(150)
    l=await pg.evaluate("DB.get('tarjetas').then(t=>t.cartas.map(c=>[c.iv,c.n]))"); check('T1 crea tarjetas y el repaso las programa', c==3 and all(x[0]>=1 and x[1]>=1 for x in l), l); check('T2 la que fallaste volvió en la misma sesión', any(x[1]==1 for x in l) and await pg.evaluate("porRepasar()")==0); await pg.evaluate("cerrarVistas()")
    await panel(pg,'[data-ir=progreso]'); t=await pg.inner_text('#vPro'); check('G1 el progreso cuenta lo de hoy', '1' in t and ('día' in t.lower()) and await pg.locator('#vPro .vCuerpo').count()==1, t[:120].replace('\n',' | ')); d=await pg.evaluate("DB.get('progreso').then(p=>p.dias[hoyK()])"); check('G2 suma mensajes, tarjetas, documentos y actas', d.get('mensajes',0)>=4 and d.get('tarjetas',0)>=3 and d.get('documentos',0)>=1 and d.get('actas',0)>=1, d); await pg.evaluate("cerrarVistas()")
    # ---------- buscador
    await pg.click('#btnMenu'); await pg.wait_for_timeout(350); await pg.click('#btnBuscar'); await pg.wait_for_timeout(400); await pg.fill('#busQ','ESLÍNGA'); await pg.wait_for_timeout(600); t=await pg.inner_text('#busRes'); check('B1 busca en documentos, reuniones y tarjetas sin importar tildes', 'Charla: la línea' in t and 'Reunión' in t, t[:200].replace('\n',' | ')); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
    # ---------- modo propio con datos del trabajo
    await pg.evaluate("S.keys.gemini='AIza_test'; saveS(); openSheet('setSheet'); verAjuste('modos'); editarModo(null)"); await pg.wait_for_timeout(500); await pg.fill('#moN','Residuos'); await pg.fill('#moR','Ayuda con el punto verde C6 y sus manifiestos.'); await pg.fill('#moI','¿Cómo segrego aceite usado?'); await pg.click('[data-e=muelle]'); await pg.click('.colores [data-c=turquesa]'); await pg.check('#moP'); await pg.click('#moG'); await pg.wait_for_timeout(400); await pg.evaluate("document.querySelectorAll('.sheet.open').forEach(s=>s.classList.remove('open'))")
    id=await pg.evaluate("S.modos[0].id"); await modo(pg,id); at=await pg.inner_text('#atajos'); check('M1 el modo propio aparece con su lugar, color y frases', await pg.inner_text('#modoNom')=='Residuos' and await pg.evaluate("document.body.dataset.acc")=='turquesa' and 'aceite usado' in at, at.replace('\n',' | '))
    log.clear(); R['t']='Van en bolsa roja.'; await di(pg,'¿Dónde van los trapos con aceite?'); check('M2 la IA recibe sus instrucciones y sus datos no salen de Groq', 'punto verde C6' in log[0]['messages'][0]['content'] and all(x['_p']=='groq' for x in log), [x['_p'] for x in log])
    # ---------- copia de seguridad con todo lo nuevo
    async with pg.expect_download(timeout=20000) as dl: await pg.evaluate("backupExport({pdf:false})")
    d=await dl.value; zp=tempfile.mktemp('.zip'); await d.save_as(zp); ctx2,pg2,errs2=await nuevo(b); await pg2.set_input_files('#bkFile', zp); await pg2.wait_for_timeout(4500)
    r=await pg2.evaluate("(async()=>({m:(S.modos||[]).map(m=>m.nombre),d:(await (await mod('documentos')).todos()).length,t:((await DB.get('tarjetas'))||{cartas:[]}).cartas.length,a:((await DB.get('minutas'))||[]).filter(m=>m.txt).length,p:Object.keys(((await DB.get('progreso'))||{dias:{}}).dias).length}))()"); check('K1 la copia trae modos, documentos, tarjetas, reuniones y progreso', r['m']==['Residuos'] and r['d']>=2 and r['t']==3 and r['a']>=1 and r['p']>=1, r); await ctx2.close()
    # ---------- compartir texto y atajos del ícono
    await espera(pg,"!!navigator.serviceWorker.controller",9000); await pg.reload(); await pg.wait_for_timeout(1200); u=await pg.evaluate("(async()=>{const f=new FormData();f.append('text','https://www.gob.pe/sunafil');const r=await fetch('./share-target',{method:'POST',body:f});return r.url})()"); await pg.goto(URL+'?shared=1'); await pg.wait_for_timeout(1500); check('S1 un enlace compartido entra a la caja sin mandarse solo', 'shared=1' in u and 'gob.pe/sunafil' in await pg.input_value('#txt') and not await pg.evaluate('thinking'), await pg.input_value('#txt'))
    await pg.goto(URL+'?ir=voz'); await pg.wait_for_timeout(1700); check('S2 el atajo «Hablar» abre la voz y limpia la dirección', await pg.evaluate("document.querySelector('#vozView').classList.contains('open') && !location.search")); await pg.screenshot(path=SHOT+'/voz.png')
    # ---------- voz
    await pg.evaluate("VZ.cerrar()"); await pg.wait_for_timeout(300); check('V1 salir de la voz regresa la gatita a su sitio', await pg.evaluate("!document.querySelector('#vozView').classList.contains('open') && !document.querySelector('#vozView #mascot')"))
    t=await pg.evaluate("(()=>{const l=[],p=Speaker.push;Speaker.push=x=>l.push(speechText(x));leerAlto('Mira esto.\\n\\n| Peligro | Control |\\n|--|--|\\n| Viento. Fuerte | Parar |\\n\\n```py\\nprint(1)\\n```\\n\\n- [ ] Radios\\n\\nLa ley es $V = I \\\\cdot R$ y $P = \\\\frac{V^2}{R}$. Listo.');Speaker.push=p;return l})()"); check('V2 en voz alta se salta tablas y código, y dice las fórmulas con palabras', t==['Mira esto.','Te dejé una tabla en la pantalla.','Radios','La ley es V igual a I por R y P igual a V al cuadrado entre R .','Listo.'], t)
    # ---------- al actualizar desde la versión anterior
    await pg.evaluate("S.visto='';saveS()"); await pg.goto(URL); await pg.wait_for_timeout(2300); t=await pg.inner_text('#hojaX'); a=await pg.evaluate("document.querySelector('#hojaX').classList.contains('open')"); await pg.click('#hojaC .fila:nth-of-type(3)'); await pg.wait_for_timeout(700); check('N1 al actualizar cuenta lo nuevo una sola vez y cada punto abre lo suyo', a and 'Tus conversaciones' in t and await pg.evaluate("S.visto==='3.1' && !!document.querySelector('.vista.open')"), t[:140].replace('\n',' | ')); await pg.reload(); await pg.wait_for_timeout(2200); check('N2 no vuelve a salir', not await pg.evaluate("document.querySelector('#hojaX').classList.contains('open')"))
    await pg.evaluate("S.visto='3.0';saveS()"); await pg.reload(); await pg.wait_for_timeout(2300); n=await pg.locator('#hojaC .fila').count(); t=await pg.inner_text('#hojaC'); check('N3 quien viene de la 3.0 ve solo lo nuevo de la 3.1', n==1 and 'todos tus equipos' in t, [n,t[:120]]); await pg.evaluate("cerrarHoja($('#hojaX'))")
    check('Z1 sin errores de página en el celular', not errs and not errs2, (errs+errs2)[:4]); await ctx.close()
    # ---------- laptop
    ctx,pg,errs=await nuevo(b,1440,860,'claro',movil=False); await pg.wait_for_timeout(200); check('L1 en laptop el panel queda fijo', await pg.evaluate("document.querySelector('#panel').getBoundingClientRect().left>=0 && !!document.querySelector('#panel').offsetParent"))
    R['t']=DOC; await di(pg,'Escríbeme una charla en un documento'); await espera(pg,"document.querySelector('#chat .card[data-doc]')"); await pg.wait_for_timeout(300)
    if not await pg.evaluate("!!document.querySelector('#vDoc.open')"): await pg.click('#chat .card[data-doc] [data-a=abrir]')
    await pg.wait_for_timeout(500); g=await pg.evaluate("(()=>{const a=document.querySelector('#box').getBoundingClientRect(),d=document.querySelector('#vDoc').getBoundingClientRect();return [Math.round(a.right),Math.round(d.left),Math.round(a.width)]})()"); check('L2 el chat y el documento se ven a la vez, sin taparse ni apretarse', g[0]<=g[1] and g[2]>440, g); await pg.screenshot(path=SHOT+'/laptop.png')
    await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(300); check('L3 Ctrl+K busca en todo', await pg.evaluate("document.querySelector('#buscador').classList.contains('open') || !!document.querySelector('#busQ').offsetParent")); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
    await pg.keyboard.press('Control+b'); await pg.wait_for_timeout(350); o=await pg.evaluate("document.body.classList.contains('sinPanel')"); await pg.keyboard.press('Control+b'); check('L4 Ctrl+B esconde y muestra el panel', o and not await pg.evaluate("document.body.classList.contains('sinPanel')")); check('Z2 sin errores de página en la laptop', not errs, errs[:3]); await ctx.close()
    # ---------- tema automático
    ctx,pg,errs=await nuevo(b,390,844,'auto',scheme='light'); a=await pg.evaluate("document.documentElement.dataset.theme||'negro'"); await pg.emulate_media(color_scheme='dark'); await pg.wait_for_timeout(300); check('H1 el tema automático sigue al teléfono', a=='claro' and await pg.evaluate("document.documentElement.dataset.theme||'negro'")=='negro', a); await ctx.close()
    # ---------- que nada se salga ni quede imposible de tocar, en cada tamaño
    for w,h,fs in ((320,568,'normal'),(375,667,'normal'),(393,852,'xl'),(768,1024,'normal'),(1180,820,'normal')):
        ctx,pg,errs=await nuevo(b,w,h,'negro',movil=w<1000); await pg.evaluate("f=>applyFont(f)",fs); R['t']=TABLA; mal=[]; chi=[]; sn=[]
        async def mira(nom):
            await pg.wait_for_timeout(330); o,m=await pg.evaluate(ANCHO); c=await pg.evaluate(CHICOS); x=await pg.evaluate(SINNOMBRE)
            if not o or m: mal.append((nom,o,m))
            if c: chi.append((nom,c))
            if x: sn.append((nom,x))
        await mira('inicio'); await di(pg,'¿Qué reviso antes de izar?'); await mira('chat'); await pg.click('#btnMas'); await mira('más'); await pg.evaluate("cerrarEncima()"); await pg.click('#btnModo'); await mira('modos'); await pg.evaluate("cerrarEncima()")
        for s in ('ver','tu','modos','ia','cupo','voz','priv','tel','arch','copia','info'): await pg.evaluate("s=>{openSheet('setSheet');verAjuste(s)}",s); await mira('ajustes '+s)
        await pg.evaluate("document.querySelectorAll('.sheet.open').forEach(s=>s.classList.remove('open'))"); await pg.evaluate("VZ.abrir()"); await mira('voz'); await pg.evaluate("VZ.cerrar()")
        for v in ('docs','audio','tarjetas','progreso'): await pg.evaluate("v=>hacer('ir:'+v)",v); await mira(v)
        await pg.evaluate("cerrarVistas()"); await pg.evaluate("(async()=>{const D=await mod('documentos');await D.abrir(await D.crear({titulo:'Una charla con un título bastante largo para ver cómo cae',md:'| a | b |\\n|--|--|\\n| uno | dos |'}))})()"); await mira('documento'); await pg.evaluate("cerrarVistas();abrirBuscador()"); await mira('buscador'); await pg.keyboard.press('Escape'); await pg.evaluate("openPdf()"); await pg.wait_for_timeout(700); await mira('pdf')
        check(f'P{w} nada se sale de la pantalla ({w}×{h}, letra {fs})', not mal, mal[:4]); check(f'P{w}b los botones se pueden tocar', not chi, chi[:5]); check(f'P{w}c los botones sin texto dicen qué hacen', not sn, sn[:4]); check(f'P{w}d sin errores', not errs, errs[:3]); await ctx.close()
    await b.close()
  print(f"\n{sum(res)}/{len(res)} bien"); return 0 if all(res) else 1
sys.exit(asyncio.run(main()))
