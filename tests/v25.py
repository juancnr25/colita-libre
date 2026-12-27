import asyncio, json, sys, re, zipfile, io, os, tempfile
HERE=os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE,'offline.py')).read().split('async def main')[0])
TMP=tempfile.mkdtemp()
DOC='<emo>alegre</emo><documento titulo="AST: izaje de spool de 6 t">\n## Pasos\n\n| Paso | Peligro | Control |\n|---|---|---|\n| Izar el spool | Carga suspendida | Zona de exclusión y vigía |\n| Bajar | Viento | Parar a 32 km/h |\n\n- [ ] Radios probadas\n- [x] Plan firmado\n</documento>\nListo. ¿Qué cambio?'
async def groq_doc(route):
    calls.append(json.loads(route.request.post_data)); await route.fulfill(status=200, headers={'content-type':'text/event-stream','access-control-allow-origin':'*'}, body=sse(DOC))
GEM=json.dumps({"titulo":"Inventario","columnas":["Item","Cantidad","Lugar"],"filas":[["Eslinga","12","Muelle 2"],["Grillete","8","Patio"],["Casco","30","Almacen"]]})
async def gem(route):
    await route.fulfill(status=200, headers={'content-type':'text/event-stream','access-control-allow-origin':'*'}, body=sse(GEM))
async def groq_ve(route):   # v2.8: en modo SST las fotos las lee Groq (Qwen), no Gemini
    b=json.loads(route.request.post_data)
    if isinstance(b['messages'][-1]['content'], list): calls.append(b); await route.fulfill(status=200, headers={'content-type':'text/event-stream','access-control-allow-origin':'*'}, body=sse(GEM))
    else: await groq(route)
async def wait_for(pg, js, n=40, ms=400):
    for _ in range(n):
        if await pg.evaluate(js): return True
        await pg.wait_for_timeout(ms)
    return False
async def main():
    async with async_playwright() as p:
        b,ctx,pg,logs=await boot(p)
        await ctx.route('https://generativelanguage.googleapis.com/**', gem)
        # ---------- versión y ajustes
        await ajustes(pg,'info')
        v=await pg.inner_text('#verHint'); check('V1 Ajustes muestra la versión '+VER, VER in v, v)
        check('V2 Ajustes tiene copia de seguridad y firma', await pg.evaluate("!!document.querySelector('#bkOut') && !!document.querySelector('#sgEdit')"))
        await pg.keyboard.press('Escape'); await pg.evaluate("document.querySelector('#setSheet').classList.remove('open')")
        # ---------- recordatorios por chat
        await say(pg,'recuérdame en 10 minutos llamar a Renzo'); await pg.wait_for_timeout(1500)
        last=await pg.evaluate("[...document.querySelectorAll('#chat .msg.bot')].pop().innerText")
        check('R1 Colita anota el recordatorio sin usar la IA', 'Anotado' in last and 'Llamar a Renzo' in last and len(calls)==0, last[:90])
        n=await pg.evaluate("Rem.list.length"); check('R2 queda guardado', n==1, n)
        check('R3 campana con contador', await pg.evaluate("!document.querySelector('#remDot').hidden && document.querySelector('#remDot').textContent=='1'"))
        await say(pg,'recuérdame revisar los grilletes'); await pg.wait_for_timeout(1200)
        chips=await pg.evaluate("[...document.querySelectorAll('.next button')].map(b=>b.textContent)")
        check('R4 si falta la hora, pregunta cuándo con opciones', 'En 1 hora' in chips and any('Mañana' in c for c in chips), chips)
        await pg.click('.next button:has-text("En 1 hora")'); await pg.wait_for_timeout(1500)
        check('R5 elegir la opción crea el segundo recordatorio', await pg.evaluate("Rem.list.length")==2)
        await say(pg,'recuérdame mañana a las 8 revisar el EPP'); await pg.wait_for_timeout(1200)
        t=await pg.evaluate("Rem.list[Rem.list.length-1]"); import datetime
        d=datetime.datetime.fromtimestamp(t['at']/1000)
        check('R6 "mañana a las 8" queda a las 8:00 de mañana', d.hour==8 and d.minute==0 and d.date()==(datetime.date.today()+datetime.timedelta(days=1)), str(d))
        await pg.evaluate("Rem.add('Prueba de aviso', Date.now()+1200)"); await pg.wait_for_timeout(2000); await pg.evaluate("Rem.tick()"); await pg.wait_for_timeout(600)
        msg=await pg.evaluate("[...document.querySelectorAll('#chat .msg.bot')].pop().innerText")
        check('R7 al vencer, Colita avisa en el chat', 'Recordatorio: Prueba de aviso' in msg, msg[:80])
        await panel(pg,'#btnRem')
        rows=await pg.evaluate("document.querySelectorAll('#remList .remRow').length"); check('R8 la hoja lista los recordatorios', rows==4, rows)
        await pg.screenshot(path=TMP+'/rem.png')
        await pg.click('#remList .remRow:first-child [data-a=done]'); await pg.wait_for_timeout(500)
        check('R9 marcar hecho', await pg.evaluate("Rem.list.filter(r=>r.done).length")>=1)
        await pg.fill('#remText','Cambiar filtro'); await pg.click('#remAdd'); await pg.wait_for_timeout(500)
        check('R10 agregar desde la hoja', await pg.evaluate("Rem.list.some(r=>r.text=='Cambiar filtro')"))
        async with pg.expect_download(timeout=8000) as dl: await pg.click('#remIcs')
        d=await dl.value; path=await d.path(); ics=open(path).read()
        check('R11 .ics con alarma', 'BEGIN:VALARM' in ics and 'Cambiar filtro' in ics and d.suggested_filename.endswith('.ics'), d.suggested_filename)
        await pg.evaluate("document.querySelector('#remSheet').classList.remove('open')")
        # ---------- plantillas SST
        await modo(pg,'sst')
        at=await pg.evaluate("[...document.querySelectorAll('#atajos button')].map(b=>b.textContent.trim())"); check('T1 el inicio de SST ofrece las plantillas', 'Armar un AST' in at and 'TOP desde una foto' in at, at)
        await pg.click('#atajos button:has-text("Armar un AST")'); await pg.wait_for_timeout(900)
        await pg.fill('#tf_tarea','izaje de spool de 6 t con grúa de 80 t en Criogénica 3'); 
        n0=len(calls); await ctx.route('https://api.groq.com/**', groq_doc); await pg.click('#tplGo'); await pg.wait_for_timeout(2500)
        check('T2 manda el pedido a la IA', len(calls)>n0)
        sent=json.dumps(calls[-1]['messages'][-1]['content'], ensure_ascii=False) if calls else ''
        check('T3 el pedido lleva el contexto de Lote 88 y el tema', 'Lote 88' in sent and 'spool de 6 t' in sent and 'POR CONFIRMAR' in sent)
        ub=await pg.evaluate("[...document.querySelectorAll('#chat .msg.user')].pop().innerText")
        check('T4 el chat muestra una etiqueta corta, no el prompt entero', len(ub)<140 and ub.startswith('AST'), ub)
        card=await pg.inner_text('#chat .card[data-doc]') if await wait_for(pg,"!!document.querySelector('#chat .card[data-doc]')",15,400) else ''
        check('T5 el AST llega como documento con Abrir, Word, PDF y Compartir', 'AST: izaje de spool de 6 t' in card and all(x in card for x in ('Abrir','Word','PDF','Compartir')), card.replace('\n',' | '))
        async with pg.expect_download(timeout=20000) as dl: await pg.click('#chat .card[data-doc] [data-a=docx]')
        d=await dl.value; zf=zipfile.ZipFile(await d.path()); x=zf.read('word/document.xml').decode()
        check('T6 Word sale con la tabla y las casillas que se tocan', d.suggested_filename.endswith('.docx') and 'Carga suspendida' in x and '<w:tbl>' in x and x.count('w14:checkbox>')>=4, (d.suggested_filename, len(x)))
        async with pg.expect_download(timeout=20000) as dl: await pg.click('#chat .card[data-doc] [data-a=pdf]')
        d=await dl.value; check('T7 PDF listo para firmar o enviar', d.suggested_filename.endswith('.pdf') and open(await d.path(),'rb').read(5)==b'%PDF-', d.suggested_filename)
        check('T8 el PDF queda también en Mis PDF', await pg.evaluate("(async()=>(await (await PDFX()).recent(3)).some(x=>/izaje/i.test(x.name)))()"))
        # el correo es texto para pegar: mantiene sus botones
        await ctx.route('https://api.groq.com/**', groq); await pg.evaluate("openTpl('correo')"); await pg.wait_for_timeout(700)
        await pg.evaluate("[...document.querySelectorAll('#tplBody input,#tplBody textarea')].forEach(i=>{ if(!i.value){ i.value=i.type==='date'?'2026-12-26':'Eslinga con hilos rotos en muelle 2'; i.dispatchEvent(new Event('input')) } })"); await pg.click('#tplGo'); await pg.wait_for_timeout(2500)
        acts=await pg.evaluate("[...document.querySelectorAll('#chat .msg.bot .btns button')].map(b=>b.textContent.trim())"); check('T9 el correo trae Copiar, abrirlo en el correo, Compartir y PDF', acts==['Copiar','Abrir en mi correo','Compartir','PDF'], acts)
        # ---------- OCR y firma
        await pg.set_input_files('#chatFile',[FIX+'/ocr1.png']); await pg.wait_for_timeout(900)
        await say(pg,'sácale el texto'); ok=await wait_for(pg,"!!document.querySelector('#txOut')",40,400)
        txt=await pg.evaluate("document.querySelector('#txOut') ? document.querySelector('#txOut').value : ''")
        check('O1 OCR de una foto, sin IA y en el teléfono', ok and len(txt)>10, txt[:80].replace('\n',' '))
        await pg.screenshot(path=TMP+'/ocr_text.png')
        await pg.click('#txOut ~ .pxRow [data-x]'); await pg.wait_for_timeout(300)
        await pg.evaluate("window.__ocrText=%s" % json.dumps(txt))

        # ---- PDF desde la foto, hacerlo buscable (OCR) y comprobar que el texto quedó dentro
        await pg.evaluate("document.querySelector('#chat').innerHTML=''; resetFiles([]); chat.messages=[]")
        await pg.set_input_files('#chatFile',[FIX+'/ocr1.png']); await pg.wait_for_timeout(900)
        await pg.click('.next button:has-text("Pásala a PDF")'); ok=await wait_for(pg,"!!document.querySelector('#chat .card')",40,400)
        check('O2 foto a PDF', ok)
        await say(pg,'hazlo buscable'); ok=await wait_for(pg,"document.querySelectorAll('#chat .card').length>=2",90,500)
        check('O3 "hazlo buscable" entrega un PDF nuevo (OCR local)', ok)
        rr=await pg.evaluate("""(async()=>{const ops=await PDFX(); const all=await ops.recent(10); const f=all.find(x=>/buscable/.test(x.name)); if(!f) return {err:'no hay buscable', names:all.map(x=>x.name)};
           const r=await ops.textFor(f); return {name:f.name, viaOcr:r.viaOcr, text:r.text.slice(0,200), size:f.size}})()""")
        check('O4 el PDF buscable ya trae texto propio (sin OCR de nuevo)', rr.get('viaOcr')==0 and len(rr.get('text',''))>10, rr)
        # ---- firma con el dedo
        await say(pg,'fírmalo'); ok=await wait_for(pg,"!!document.querySelector('#sgPad')",30,300)
        check('F1 "fírmalo" abre el recuadro de firma la primera vez', ok)
        box=await pg.evaluate("(()=>{const r=document.querySelector('#sgPad').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()")
        x,y,w,h=box
        await pg.mouse.move(x+w*0.2,y+h*0.6); await pg.mouse.down()
        for i in range(30): await pg.mouse.move(x+w*(0.2+0.012*i*2), y+h*(0.5+0.25*__import__('math').sin(i/3)))
        await pg.mouse.up(); await pg.screenshot(path=TMP+'/sigpad.png')
        await pg.click('#sgPad ~ .pxRow [data-ok]'); ok=await wait_for(pg,"!!document.querySelector('#sgMark')",30,300)
        check('F2 luego muestra la hoja para ubicar la firma', ok)
        await pg.wait_for_timeout(900)
        await pg.check('#sgStampOn'); await pg.fill('#sgN','Juan Carlos Núñez'); await pg.fill('#sgC','Supervisor HSEQ'); await pg.wait_for_timeout(700)
        await pg.screenshot(path=TMP+'/sign_page.png')
        mk=await pg.evaluate("(()=>{const m=document.querySelector('#sgMark').getBoundingClientRect();return [m.x+m.width/2,m.y+m.height/2]})()")
        await pg.mouse.move(*mk); await pg.mouse.down(); await pg.mouse.move(mk[0]-40, mk[1]-60, steps=6); await pg.mouse.up()
        n0=await pg.evaluate("document.querySelectorAll('#chat .card').length")
        await pg.click('.pxDlg [data-ok]'); ok=await wait_for(pg,"document.querySelectorAll('#chat .card').length>%d"%n0,40,400)
        check('F3 entrega «… firmado»', ok)
        r2=await pg.evaluate("""(async()=>{const ops=await PDFX(); const f=(await ops.recent(10)).find(x=>/firmado/.test(x.name)); if(!f) return null;
           const s=new TextDecoder('latin1').decode(f.bytes); return {name:f.name, img:(s.match(/\/Subtype\s*\/Image/g)||[]).length, size:f.size}})()""")
        check('F4 el PDF firmado lleva la imagen de firma y sello', r2 and r2['img']>=1, r2)
        sigsaved=await pg.evaluate("DB.get('signature').then(x=>!!x)"); check('F5 la firma queda guardada para la próxima', sigsaved)
        await say(pg,'fírmalo'); await pg.wait_for_timeout(2500)
        check('F6 la segunda vez no pide dibujarla de nuevo', await pg.evaluate("!document.querySelector('#sgPad') && !!document.querySelector('#sgMark')"))
        await pg.click('.pxDlg [data-x]'); await pg.wait_for_timeout(300)
        # ---- tabla a Excel (visión simulada con Gemini)
        await pg.evaluate("S.keys.gemini='gm_test'; saveS()"); await ctx.route('https://api.groq.com/**', groq_ve)
        await pg.set_input_files('#chatFile',[FIX+'/tabla.png']); await pg.wait_for_timeout(900)
        await say(pg,'pásala a excel'); ok=await wait_for(pg,"!!document.querySelector('#tbWrap')",40,400)
        check('X1 "pásala a excel" muestra la tabla leída para revisar', ok)
        cells=await pg.evaluate("[...document.querySelectorAll('#tbWrap input')].map(i=>i.value)")
        check('X1b en modo SST la foto fue a Groq con el modelo que ve', calls and calls[-1]['model']=='qwen/qwen3.8-27b', calls and calls[-1]['model'])
        check('X2 lee 3 columnas y 3 filas', cells[:3]==['Item','Cantidad','Lugar'] and 'Eslinga' in cells and len(cells)==12, cells)
        await pg.fill('#tbWrap input[data-r="0"][data-c="1"]','13')
        async with pg.expect_download(timeout=10000) as dl: await pg.click('.pxDlg [data-ok]')
        d=await dl.value; path=await d.path()
        import openpyxl
        import shutil; shutil.copy(path,TMP+'/out.xlsx'); wb=openpyxl.load_workbook(TMP+'/out.xlsx'); ws=wb.active; rows=[[c.value for c in r] for r in ws.iter_rows()]
        check('X3 baja un .xlsx con la corrección y números reales', d.suggested_filename.endswith('.xlsx') and rows[1][1]==13 and rows[2][1]==8 and rows[0][0]=='Item', (d.suggested_filename, rows))
        # ---- copia de seguridad
        await pg.evaluate("document.querySelector('.pxDlg') && document.querySelector('.pxDlg').remove()")
        await ajustes(pg,'copia')
        async with pg.expect_download(timeout=30000) as dl: await pg.click('#bkOut')
        d=await dl.value; path=await d.path(); z=zipfile.ZipFile(path); names=z.namelist(); doc=json.loads(z.read('colita.json'))
        check('B1 copia .zip con colita.json y PDF', d.suggested_filename.startswith('Colita-copia-') and 'colita.json' in names and any(n.startswith('pdf/') for n in names), (d.suggested_filename, len(names)))
        check('B2 incluye conversaciones, recordatorios y firma', len(doc['chats'])>=1 and len(doc['reminders'])>=4 and doc['signature'], (len(doc['chats']), len(doc['reminders'])))
        check('B3 sin API keys por defecto', not any(doc['settings']['keys'].values()), doc['settings']['keys'])
        open(TMP+'/backup.zip','wb').write(open(path,'rb').read())
        await b.close()
        # ---- restaurar en un teléfono "nuevo"
        b,ctx,pg,logs=await boot(p)
        pg.on('dialog', lambda dlg: asyncio.ensure_future(dlg.accept()))
        await ajustes(pg,'copia')
        await pg.set_input_files('#bkFile',TMP+'/backup.zip'); await pg.wait_for_timeout(6000)
        await pg.wait_for_timeout(2500)
        st=await pg.evaluate("""(async()=>{await DB.open?0:0; const ch=await DB.chats(); const ops=await PDFX(); const pd=await ops.recent(50); const rem=await DB.get('reminders'); const sig=await DB.get('signature'); return {chats:ch.length, pdfs:pd.length, rem:(rem||[]).length, sig:!!sig}})()""")
        check('B4 restaurar trae conversaciones, PDF, recordatorios y firma', st['chats']>=1 and st['pdfs']>=3 and st['rem']>=4 and st['sig'], st)
        # ---- compartir hacia Colita (PWA): el service worker recibe el POST
        await pg.reload(); await pg.wait_for_timeout(1500)
        ctrl=await wait_for(pg,"!!navigator.serviceWorker.controller",20,400)
        if not ctrl:
            await pg.reload(); await pg.wait_for_timeout(1500)
        r=await pg.evaluate("""(async()=>{const fd=new FormData(); fd.append('files', new File([new Uint8Array([37,80,68,70,45,49,46,52,10,37,37,69,79,70])],'enviado desde WhatsApp.pdf',{type:'application/pdf'}));
           const r=await fetch('./share-target',{method:'POST',body:fd}); return {url:r.url, redirected:r.redirected}})()""")
        check('S1 el service worker acepta el POST y redirige a ?shared=1', 'shared=1' in r['url'], r)
        await pg.goto(''+URL+'?shared=1'); await pg.wait_for_timeout(2500)
        chips=await pg.evaluate("[...document.querySelectorAll('#chat .chip, #chat .fchip, #chat .msg.user')].map(e=>e.innerText).join('|')")
        check('S2 el archivo compartido llega al chat', 'enviado desde WhatsApp' in chips, chips[:120])
        check('S3 la URL queda limpia', await pg.evaluate("!location.search.includes('shared')"), await pg.evaluate("location.href"))
        errs=[l for l in logs if 'PAGEERROR' in l]
        check('Z0 sin errores de página', not errs, errs[:3])
        await b.close()
    print(f"\n{sum(res)}/{len(res)}")
asyncio.run(main())
