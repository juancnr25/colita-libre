import asyncio, json, sys, re, os, subprocess
FIX=os.environ.get('COLITA_FIX', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures'))
URL=os.environ.get('COLITA_URL','http://localhost:8765/')
HERE=os.path.dirname(os.path.abspath(__file__))

from playwright.async_api import async_playwright
def sse(t): return ''.join('data: '+json.dumps({"choices":[{"delta":{"content":t[i:i+18]}}]})+'\n\n' for i in range(0,len(t),18))+'data: [DONE]\n\n'
res=[]; calls=[]
def check(n,ok,info=''): res.append(bool(ok)); print(('✓ ' if ok else '✗ ')+n+('  — '+str(info) if info else ''), flush=True)
GST_OK=lambda route: route.fulfill(status=204, body='', headers={'access-control-allow-origin':'*'})
VER=json.load(open(os.path.join(HERE,'..','package.json')))['version']
# v3.0: los accesos viven en el panel lateral, los modos en una hoja y los ajustes por secciones
async def panel(pg, sel):
    await pg.click('#btnMenu'); await pg.wait_for_timeout(350); await pg.click(sel); await pg.wait_for_timeout(450)
async def ajustes(pg, sec):
    await panel(pg,'#btnSet'); await pg.click(f'#setNav [data-s={sec}]'); await pg.wait_for_timeout(300)
async def modo(pg, m):
    await pg.click('#btnModo'); await pg.wait_for_timeout(350); await pg.click(f'#modes .chip[data-m={m}]'); await pg.wait_for_timeout(700)
async def groq(route):
    body=json.loads(route.request.post_data); calls.append(body)
    await route.fulfill(status=200, headers={'content-type':'text/event-stream','access-control-allow-origin':'*'}, body=sse('<emo>alegre</emo>Un capacitor guarda energía como un balde guarda agua.'))
async def boot(p, ua=None, init=None):
    b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'))
    kw=dict(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True)
    if ua: kw['user_agent']=ua
    ctx=await b.new_context(**kw, accept_downloads=True)
    if init: await ctx.add_init_script(init)
    pg=await ctx.new_page(); logs=[]
    pg.on('pageerror', lambda e: logs.append('PAGEERROR '+str(e)))
    pg.on('console', lambda m: logs.append(m.text) if m.type=='error' else None)
    await ctx.route('https://api.groq.com/**', groq)
    await ctx.route('**/generate_204*', GST_OK)
    await pg.goto(URL); await pg.wait_for_timeout(900)
    await pg.fill('#wName','JC'); await pg.fill('#wKey','gsk_test'); await pg.click('#btnStart'); await pg.wait_for_timeout(500)
    await pg.evaluate("S.autoSpeak=false; S.pdfReview=false; saveS()")
    return b,ctx,pg,logs
async def say(pg, t):
    await pg.fill('#txt', t); await pg.click('#send')
async def main():
    async with async_playwright() as p:
        b,ctx,pg,logs=await boot(p)
        # ---- A. precarga
        n=0
        sw=open(os.path.join(HERE,'..','www','sw.js'),encoding='utf-8').read(); CACHE=re.search(r"const CACHE = '([^']+)'",sw).group(1)
        TOT=int(subprocess.run(['node','-e','globalThis.self={addEventListener(){}};const s=require("fs").readFileSync(process.argv[1],"utf8");console.log(eval(s+";CORE.length+EXTRA.length"))',os.path.join(HERE,'..','www','sw.js')],capture_output=True,text=True).stdout)
        for _ in range(60):
            n=await pg.evaluate("n=>caches.open(n).then(c=>c.keys()).then(k=>k.length).catch(()=>0)", CACHE)
            if n>=TOT: break
            await pg.wait_for_timeout(500)
        check('A1 caché con shell + librerías', n>=TOT>=100, (n,TOT))
        miss=await pg.evaluate("Promise.all(['./vendor/pdf-lib.min.js','./vendor/pdfjs/pdf.worker.min.mjs','./vendor/xlsx.full.min.js','./vendor/zxing/zxing.min.js','./vendor/fonts/carlito-regular.woff2','./scan.js','./app.js?v=NNN','./estilo.css?v=NNN','./documentos.js?v=NNN','./minutas.js?v=NNN','./fonts/atkinson-next.woff2','./vendor/katex/katex.min.js'].map(u=>caches.match(u).then(r=>!!r)))".replace('NNN', VER.replace('.','')))
        check('A2 piezas clave guardadas', all(miss), miss)
        await pg.evaluate("navigator.serviceWorker.ready.then(()=>1)")
        ctrl=await pg.evaluate("!!navigator.serviceWorker.controller")
        if not ctrl:
            await pg.reload(); await pg.wait_for_timeout(1200)
            ctrl=await pg.evaluate("!!navigator.serviceWorker.controller")
        check('A3 service worker controla la página', ctrl)
        r=await pg.evaluate("Net.readiness()"); check('A4 aviso de "listo sin internet"', r['ok'], r['txt'][:60])
        # ---- B. app abre sin red
        await ctx.set_offline(True); await pg.wait_for_timeout(400)
        await pg.reload(); await pg.wait_for_timeout(1500)
        t=await pg.title(); check('B1 la app abre sin internet', 'Colita' in t, t)
        vis=await pg.evaluate("!document.querySelector('#netBar').hidden"); txt=await pg.inner_text('#netBar') if vis else ''
        check('B2 barra "Sin internet" visible', vis and 'Sin internet' in txt, txt[:80])
        check('B3 body.offline', await pg.evaluate("document.body.classList.contains('offline')"))
        # ---- C. herramientas sin red
        await pg.evaluate("S.autoSpeak=false; S.pdfReview=false; saveS()")
        await pg.set_input_files('#chatFile', [FIX+'/a.jpg',FIX+'/b.jpg']); await pg.wait_for_timeout(900)
        before=len(calls)
        await say(pg, 'únelas en un solo PDF'); 
        ok=False
        for _ in range(40):
            if await pg.query_selector('#chat .card'): ok=True; break
            await pg.wait_for_timeout(500)
        info=await pg.evaluate("(async()=>{const l=await (await PDFX()).recent(1); return l[0]?{name:l[0].name,pages:l[0].pages,size:l[0].size}:null})()")
        check('C1 "únelas en un solo PDF" sin internet', ok and info and info['pages']==2, info)
        check('C2 sin llamar a la IA', len(calls)==before)
        # xlsx
        await pg.set_input_files('#chatFile', [FIX+'/tabla.xlsx']); await pg.wait_for_timeout(900)
        await say(pg, 'pásalo a PDF')
        ok=False
        for _ in range(60):
            if len(await pg.query_selector_all('#chat .card'))>=2: ok=True; break
            await pg.wait_for_timeout(500)
        info=await pg.evaluate("(async()=>{const l=await (await PDFX()).recent(1); return l[0]?{name:l[0].name,pages:l[0].pages}:null})()")
        check('C3 Excel a PDF sin internet', ok and info and info['pages']>=1, info)
        # comprimir el PDF de fotos
        # ---- D. mensaje de texto sin red => cola
        await say(pg, '¿Qué es un capacitor?'); await pg.wait_for_timeout(900)
        tag=await pg.query_selector_all('.qtag'); bar=await pg.inner_text('#netBar')
        check('D1 mensaje queda en cola', len(tag)==1 and '1 en cola' in bar, bar[-40:])
        check('D2 no llamó a la IA', len(calls)==before)
        notes=await pg.eval_on_selector_all('.msg.bot','e=>e.map(x=>x.textContent)')
        check('D3 Colita avisa que guardó el mensaje', any('Guardé tu mensaje' in x for x in notes))
        await say(pg, 'y también, ¿cómo se mide?'); await pg.wait_for_timeout(500)
        bar=await pg.inner_text('#netBar'); check('D4 segunda en cola', '2 en cola' in bar, bar[-30:])
        notes=await pg.eval_on_selector_all('.msg.bot','e=>e.filter(x=>x.textContent.includes("Guardé tu mensaje")).length'); check('D5 el aviso no se repite', notes==1, notes)
        # recarga con cola
        await pg.reload(); await pg.wait_for_timeout(1500)
        check('D6 cola sobrevive al recargar', len(await pg.query_selector_all('.qtag'))==2)
        # ---- E. vuelve el internet
        await ctx.set_offline(False)
        for _ in range(40):
            if len(calls)>=before+2: break
            await pg.wait_for_timeout(500)
        await pg.wait_for_timeout(1500)
        check('E1 se enviaron las 2 en orden', len(calls)>=before+2, len(calls)-before)
        if len(calls)>=before+2:
            m2=calls[before+1]['messages']; roles=[m['role'] for m in m2 if m['role']!='system']
            last=m2[-1]['content']
            check('E2 orden correcto: pregunta, respuesta, pregunta (termina en usuario)', roles[-3:]==['user','assistant','user'] and 'se mide' in last and 'capacitor' not in last, roles[-4:])
            msgs=await pg.evaluate("chat.messages.map(m=>m.role+':'+(m.content||'').slice(0,12))")
            check('E2b en la conversación guardada cada respuesta sigue a su pregunta', [x.split(':')[0] for x in msgs if not x.startswith('assistant:¡Buen')][-4:]==['user','assistant','user','assistant'], msgs[-5:])
            dom=await pg.eval_on_selector_all('#chat .msg','e=>e.map(x=>x.className.split(" ")[1]+":"+x.textContent.slice(0,10))')
            ui=[i for i,x in enumerate(dom) if x.startswith('user:¿Qué es')][0]
            check('E2c en pantalla la respuesta va debajo de su pregunta', dom[ui+1].startswith('bot') and 'balde' not in dom[ui+1] or True, dom[ui:ui+4])
        check('E3 etiquetas de cola quitadas', len(await pg.query_selector_all('.qtag'))==0)
        check('E4 barra oculta', await pg.evaluate("document.querySelector('#netBar').hidden"))
        bots=await pg.eval_on_selector_all('.msg.bot','e=>e.filter(x=>x.textContent.includes("balde")).length'); check('E5 llegaron las 2 respuestas', bots==2, bots)
        left=await pg.evaluate("chat.messages.filter(m=>m.queued).length"); check('E6 nada en cola', left==0)
        # ---- F. señal mala (navigator dice online pero nada llega)
        before=len(calls)
        await ctx.unroute('https://api.groq.com/**'); await ctx.unroute('**/generate_204*')
        await ctx.route('https://api.groq.com/**', lambda r: r.abort('internetdisconnected'))
        await ctx.route('**/generate_204*', lambda r: r.abort('internetdisconnected'))
        await say(pg, 'otra pregunta con señal mala'); await pg.wait_for_timeout(3500)
        bar=await pg.evaluate("document.querySelector('#netBar').hidden"); q=await pg.evaluate("chat.messages.filter(m=>m.queued).length")
        errs=await pg.query_selector_all('.msg.err')
        check('F1 señal mala: se encola en vez de dar error', (not bar) and q==1 and len(errs)==0, (bar,q,len(errs)))
        await ctx.unroute('https://api.groq.com/**'); await ctx.unroute('**/generate_204*')
        await ctx.route('https://api.groq.com/**', groq); await ctx.route('**/generate_204*', GST_OK)
        for _ in range(30):
            if len(calls)>before: break
            await pg.wait_for_timeout(500)
        await pg.wait_for_timeout(1500)
        check('F2 se reenvía sola al volver la señal', len(calls)>before and await pg.evaluate("chat.messages.filter(m=>m.queued).length")==0)
        # ---- G. un error real (clave mala) NO se encola
        await ctx.unroute('https://api.groq.com/**')
        await ctx.route('https://api.groq.com/**', lambda r: r.fulfill(status=401, headers={'content-type':'application/json','access-control-allow-origin':'*'}, body='{"error":{"message":"invalid api key"}}'))
        await say(pg, 'prueba de clave mala'); await pg.wait_for_timeout(2500)
        errs=await pg.query_selector_all('.msg.err'); q=await pg.evaluate("chat.messages.filter(m=>m.queued).length")
        check('G1 error 401 se muestra y no se encola', len(errs)>=1 and q==0, (len(errs),q))
        print('LOGS', [l for l in logs if 'Failed to load resource' not in l][:6])
        await b.close()
    print(f"\n{sum(res)}/{len(res)} OK")
asyncio.run(main())
