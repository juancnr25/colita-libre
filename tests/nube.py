"""v3.1: el mismo historial en todos los equipos. Tres equipos simulados contra una nube de mentira que cumple las mismas reglas
que nube/esquema.sql. Con COLITA_PG='host=… port=… user=…' usa un Postgres de verdad con ese esquema cargado."""
import asyncio, json, os, re, base64, tempfile
HERE=os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE,'v30.py')).read().split('\nasync def main')[0])
class Nube:
    def __init__(s): s.e={}; s.log=[]; s.caida=False; s.pg=None
    def rpc(s,f,b):
        if os.environ.get('COLITA_PG'):
            import psycopg2
            if not s.pg: s.pg=psycopg2.connect(os.environ['COLITA_PG']); s.pg.autocommit=True
            c=s.pg.cursor(); c.execute('set role anon'); ks=list(b); c.execute(f"select public.{f}("+','.join(f"{k} => %s"+('::jsonb' if k=='p_rows' else '') for k in ks)+")", [json.dumps(b[k]) if k=='p_rows' else b[k] for k in ks]); return c.fetchone()[0]
        sp=b['p_space']; e=s.e.get(sp)
        if f=='colita_open':
            if e: return {'ok':True,'nuevo':False,'ver':e['ver'],'bytes':0}
            if not b.get('p_create'): return {'ok':False,'err':'no-existe'}
            s.e[sp]={'ver':0,'f':{}}; return {'ok':True,'nuevo':True,'ver':0,'bytes':0}
        if f=='colita_wipe': return {'ok':s.e.pop(sp,None) is not None}
        if not e: return {'ok':False,'err':'no-existe'}
        peso=lambda: sum(len(x['data'] or '')*3//4 for x in e['f'].values())
        if f=='colita_pull':
            l=sorted((x for x in e['f'].values() if x['ver']>b['p_since']), key=lambda x:x['ver']); t=l[:7]; mas=len(l)>7   # tandas chicas a propósito
            return {'ok':True,'rows':t,'more':mas,'upto':t[-1]['ver'] if mas else e['ver'],'bytes':peso()}
        antes=e['ver']; res=[]
        for r in b['p_rows']:
            o=e['f'].get(r['id'])
            if (o['ver'] if o else 0)!=r['base']: res.append({'id':r['id'],'ok':False,'err':'conflicto'}); continue
            e['ver']+=1; e['f'][r['id']]={'id':r['id'],'ver':e['ver'],'del':r['del'],'data':None if r['del'] else r['data']}; res.append({'id':r['id'],'ok':True,'ver':e['ver']})
        return {'ok':True,'antes':antes,'ver':e['ver'],'res':res,'bytes':peso()}
    async def ruta(s,route):
        q=route.request; H={'access-control-allow-origin':'*','access-control-allow-headers':'*','content-type':'application/json'}
        if q.method=='OPTIONS': return await route.fulfill(status=200,headers=H,body='')
        f=q.url.split('/')[-1]; s.log.append((f,q.post_data or '',q.headers))
        if s.caida: return await route.abort()
        try: await route.fulfill(status=200,headers=H,body=json.dumps(s.rpc(f,json.loads(q.post_data))))
        except Exception as x: print('nube:',x); await route.fulfill(status=500,headers=H,body='{}')
NB=Nube()
UA={'xiaomi':'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36','iphone':'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1','laptop':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'}
async def equipo(b, cual, empezar=True, url=None, init=None):
    w,h=(1280,800) if cual=='laptop' else (375,667) if cual=='iphone' else (393,851)
    ctx=await b.new_context(viewport={'width':w,'height':h}, user_agent=UA[cual], has_touch=cual!='laptop', accept_downloads=True, permissions=['microphone','camera'], color_scheme='dark'); pg=await ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    async def dlg(d):
        pg._dlg=d.message
        if d.type=='prompt': await d.accept(getattr(pg,'_resp','Otro nombre'))
        else: await d.accept()
    pg.on('dialog', dlg)
    if init: await ctx.add_init_script(init)
    await ctx.route('https://api.groq.com/**', ia); await ctx.route('https://generativelanguage.googleapis.com/**', ia); await ctx.route('**/generate_204*', GST_OK); await ctx.route('https://*.supabase.co/**', NB.ruta)
    await pg.goto(url or URL); await pg.wait_for_timeout(900)
    if empezar: await pg.fill('#wName','JC'); await pg.fill('#wKey','gsk_test'); await pg.click('#btnStart'); await pg.wait_for_timeout(600); await pg.evaluate("S.autoSpeak=false;setSpeak(false,true);S.pdfReview=false;saveS()")
    return ctx,pg,errs
sync=lambda pg: pg.evaluate("(async()=>{await NUBE.sync(false,true); await new Promise(f=>setTimeout(f,60)); const r=await NUBE.sync(false,true); await new Promise(f=>setTimeout(f,150)); return r})()")
quieto=lambda pg: pg.evaluate("(async()=>{for(let i=0;i<60;i++){await new Promise(f=>setTimeout(f,100)); if(NUBE.info().est===''&&NUBE.info().last) return true} return NUBE.info().est})()")
async def chats(pg): return await pg.evaluate("DB.chats().then(l=>l.filter(c=>c.messages.length).map(c=>[c.id,c.title,c.messages.length]).sort())")
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'), args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'])
    cA,A,eA=await equipo(b,'xiaomi')
    # ---------- lo que JC ya tiene en el celular
    R['t']='<emo>alegre</emo>La eslinga se revisa antes de cada izaje.<memoria>{"dato":"Trabaja con gruas de 80 toneladas"}</memoria>'; await modo(A,'sst'); await di(A,'¿Cada cuánto reviso una eslinga?')
    await A.evaluate("nueva()"); R['t']='<emo>alegre</emo>Un condensador guarda carga.'; await modo(A,'ciencia'); await di(A,'¿Qué hace un condensador?')
    await A.evaluate("""(async()=>{ const D=await mod('documentos'); window.docId=(await D.crear({titulo:'Charla de grúas',md:'## Gancho\\n\\nHola equipo'})); const T=await mod('tarjetas'); await T.crear({titulo:'Izajes',tarjetas:[{p:'¿Viento máximo?',r:'32 km/h'},{p:'¿Quién detiene?',r:'Cualquiera'}]}).catch(()=>0);
      const c=document.createElement('canvas'); c.width=900;c.height=700; const g=c.getContext('2d'); for(let i=0;i<900;i++){g.fillStyle=`hsl(${i*7%360},80%,${30+i%50}%)`;g.fillRect(i,0,1,700)} window.foto=c.toDataURL('image/jpeg',.9);
      await DB.saveChat({id:'cfoto',mode:'sst',title:'Foto del grillete',messages:[{role:'user',content:'mira',img:[foto],ts:Date.now()-5000},{role:'assistant',content:'Se ve gastado',ts:Date.now()-4000}],files:[],updated:Date.now()-4000});
      await Rem.add('Revisar arneses',Date.now()+86400e3); guardarModo({id:'m_taller',nombre:'Taller',desc:'TV',reglas:'Ayudas a reparar televisores',escena:'taller',ropa:'taller',acc:'violeta',priv:false,inicio:[]}); M.m_taller=M.m_taller||{}; M.m_taller.tema='fuentes conmutadas'; await saveM(); P.facts.push('Le gusta la astronomía'); await saveP(); })()""")
    mz=await A.evaluate("DB.get('tarjetas').then(t=>t?[t.mazos.length,t.cartas.length]:null)")
    if not mz or not mz[1]: await A.evaluate("DB.set('tarjetas',{mazos:[{id:'mz1',n:'Izajes',c:Date.now()}],cartas:[{id:'c1',m:'mz1',p:'¿Viento?',r:'32',v:0,u:1,n:0,i:0,e:2.5},{id:'c2',m:'mz1',p:'¿Quién?',r:'Todos',v:0,u:1,n:0,i:0,e:2.5}]})"); await A.reload(); await A.wait_for_timeout(1200)
    n0=len(NB.log); await A.wait_for_timeout(300); check('E1 sin emparejar no se llama a la nube', n0==0 and not await A.evaluate("NUBE.on"))
    # ---------- crear el código
    await ajustes(A,'equipos'); await espera(A,"!!document.querySelector('#eqCrear')"); nom=await A.input_value('#eqNom'); check('E2 propone un nombre para el equipo', 'Android' in nom, nom)
    await A.fill('#eqNom','Xiaomi 12'); await A.click('#eqCrear'); ok=await espera(A,"!!document.querySelector('#qrC')"); cod=await A.inner_text('#qrC') if ok else ''; check('E3 crea el código y lo muestra con su QR', bool(re.match(r'^([0-9A-Z]{4}-){5}[0-9A-Z]{4}$',cod)), cod); await A.wait_for_timeout(500); await A.screenshot(path=SHOT+'/eq_qr.png')
    leido=await A.evaluate("""(async()=>{ await Codes.init(); const s=new XMLSerializer().serializeToString(document.querySelector('.qr svg')).replace('<svg','<svg width="700" height="700"'); const im=new Image(); im.src='data:image/svg+xml;utf8,'+encodeURIComponent(s); await im.decode(); const c=document.createElement('canvas'); c.width=1280; c.height=960; const g=c.getContext('2d'); g.fillStyle='#223'; g.fillRect(0,0,1280,960); g.translate(330,90); g.rotate(.06); g.drawImage(im,0,0,700,700); c.videoWidth=1280; c.videoHeight=960; const r=await Codes.detect(c); return r?r.text:'no se leyó'; })()"""); check('E4 el QR se lee y trae el código', leido.endswith('#emparejar='+cod), leido)
    q=await quieto(A); i=await A.evaluate("NUBE.info()"); check('E5 sube todo lo que había', q is True and dict((x[0],x[1]) for x in i['cuenta']).get('conversaciones')==3, i['cuenta'])
    todo=' '.join(x[1] for x in NB.log); check('E6 nada legible sale del equipo', not any(t in todo for t in ('eslinga','condensador','Izajes','Xiaomi','JC"',cod,cod.replace('-',''),'gsk_test','data:image')), len(todo)); check('E7 la llave pública va en la cabecera y no se manda ningún otro dato', all(x[2].get('apikey','').startswith('sb_publishable_') and 'authorization' not in x[2] for x in NB.log))
    # ---------- el iPhone recién instalado
    cB,B,eB=await equipo(b,'iphone',empezar=False); await B.locator('#wUnir').scroll_into_view_if_needed(); await B.click('#wUnir'); await espera(B,"!!document.querySelector('#unC')"); check('E8 la bienvenida ofrece traer el historial', await B.evaluate("document.querySelector('#hojaX').classList.contains('open') && !document.querySelector('#welSheet').classList.contains('open')")); await B.screenshot(path=SHOT+'/eq_unir.png')
    await B.fill('#unC','ABCD-1234'); await B.click('#unGo'); await B.wait_for_timeout(250); t=await B.inner_text('#unE'); check('E9 avisa si el código está incompleto', '24' in t, t)
    await B.fill('#unC','AAAA-AAAA-AAAA-AAAA-AAAA-AAAA'); await B.click('#unGo'); await espera(B,"document.querySelector('#unE').textContent.includes('no existe')"); check('E10 un código que no existe no crea nada', 'no existe' in await B.inner_text('#unE') and not await B.evaluate("NUBE.on"))
    await B.fill('#unC',cod.lower()); await B.fill('#unN','iPhone 8'); await B.click('#unGo'); ok=await espera(B,"document.querySelector('#hojaT').textContent.includes('Listo')",25000); await B.wait_for_timeout(400); await B.screenshot(path=SHOT+'/eq_listo.png')
    a,c=await chats(A),await chats(B); check('E11 el iPhone queda con las mismas conversaciones', ok and a==c and len(c)==3, [a,c])
    s=await B.evaluate("""(async()=>({n:P.name,f:P.facts,mem:M.m_taller&&M.m_taller.tema,modos:(S.modos||[]).map(m=>m.nombre),mode:!!MODES.m_taller,rem:Rem.list.map(r=>r.text),docs:(await Promise.all((await DB.claves('doc:')).map(k=>DB.get(k)))).map(d=>d.titulo),t:(await DB.get('tarjetas')).cartas.length,foto:(await DB.chat('cfoto')).messages[0].img[0].length,basura:(await DB.claves('nubef:')).length,key:S.keys.groq}))()"""); fo=await A.evaluate("foto.length") if await A.evaluate("typeof foto!=='undefined'") else s['foto']
    check('E12 llegan nombre, memoria, modos, recordatorios, documentos y tarjetas', s['n']=='JC' and 'Le gusta la astronomía' in s['f'] and s['mem']=='fuentes conmutadas' and s['modos']==['Taller'] and s['mode'] and s['rem']==['Revisar arneses'] and s['docs']==['Charla de grúas'] and s['t']==2, s); check('E13 la foto llega entera y no queda basura', s['foto']==fo and s['foto']>5000 and s['basura']==0, [s['foto'],fo,s['basura']]); check('E14 las API keys no viajan si no lo pides', s['key']=='' and await B.locator('#hcK').count()==1)
    ok=await espera(A,"!document.querySelector('#hojaX').classList.contains('open')",9000); check('E15 el celular se entera solo de que se unió', ok and 'iPhone 8' in await A.inner_text('#toast'), await A.inner_text('#toast'))
    await A.evaluate("(async()=>{ for(const c of await DB.chats()) await DB.tx('chats','readwrite',s=>s.delete(c.id)); })()"); await A.reload(); await A.wait_for_timeout(2500); await sync(A); await sync(A); await sync(B); check('E44b si el sistema vacía un equipo, se vuelve a bajar y no se borra en los demás', len(await chats(A))==len(a)==len(await chats(B)), [len(await chats(A)),len(await chats(B))])
    await B.click('#hcO'); await B.evaluate("S.keys.groq='gsk_b';S.autoSpeak=false;setSpeak(false,true);saveS();cerrarPanel()"); await B.wait_for_timeout(300); await A.evaluate("cerrarHoja($('#setSheet'))")
    # ---------- el mismo hilo en dos equipos
    cid=await A.evaluate("HIST.l.find(c=>/condensador/.test(c.t)||c.m==='ciencia').id"); await A.evaluate("id=>loadChat(id)",cid); await sync(B); await B.evaluate("id=>loadChat(id)",cid); await B.wait_for_timeout(300); R['t']='<emo>alegre</emo>Se mide en faradios.'; await di(B,'¿Y en qué se mide?'); await sync(B); await sync(A); t=await A.inner_text('#chat'); check('E16 lo que escribes en el iPhone aparece en la conversación abierta del celular', 'faradios' in t and '¿Y en qué se mide?' in t, t[-80:])
    ini=await A.evaluate("(async()=>{await newChat(); return document.querySelector('#hoy').innerText})()"); check('E17 el inicio ofrece seguir lo del otro equipo', 'Sigue donde quedaste en iPhone 8' in ini, ini); await A.wait_for_timeout(400); await A.screenshot(path=SHOT+'/eq_inicio.png')
    # ---------- sin señal en los dos y después se juntan
    await A.evaluate("id=>loadChat(id)",cid); NB.caida=True; R['t']='<emo>alegre</emo>Respuesta para el celular.'; await di(A,'Pregunta sin señal A'); R['t']='<emo>alegre</emo>Respuesta para el iPhone.'; await di(B,'Pregunta sin señal B'); await sync(A); est=await A.evaluate("NUBE.info().est"); check('E18 si la nube no responde lo dice y no pierde nada', 'No pude sincronizar' in est, est); NB.caida=False
    for x in (A,B,A,B): await sync(x)
    ma,mb=[await x.evaluate("id=>DB.chat(id).then(c=>c.messages.map(m=>m.content))",cid) for x in (A,B)]; check('E19 dos equipos escribieron a la vez: quedan todos los mensajes en ambos', ma==mb and len(ma)==8 and any('sin señal A' in m for m in ma) and any('sin señal B' in m for m in ma), [len(ma),len(mb)]); check('E20 y se ven en pantalla', 'sin señal B' in await A.inner_text('#chat') and 'sin señal A' in await B.inner_text('#chat'))
    # ---------- documentos, tarjetas, recordatorios
    did=await A.evaluate("DB.claves('doc:').then(l=>l[0].slice(4))"); await A.evaluate("async id=>(await mod('documentos')).abrir(id)",did); await A.wait_for_timeout(500); await B.evaluate("async id=>(await mod('documentos')).cambiar(id,'## Gancho\\n\\nTexto desde el iPhone')",did); await sync(B); await sync(A); await A.wait_for_timeout(300); check('E21 el documento abierto se actualiza', 'Texto desde el iPhone' in await A.inner_text('#vDoc'))
    await A.evaluate("async id=>(await mod('documentos')).cambiar(id,'Versión del celular')",did); await A.wait_for_timeout(30); await B.evaluate("async id=>(await mod('documentos')).cambiar(id,'Versión del iPhone')",did)
    for x in (A,B,A): await sync(x)
    da,dbb=[await x.evaluate("id=>DB.get('doc:'+id)",did) for x in (A,B)]; check('E22 si los dos lo cambian, queda el último y el otro en versiones', da['md']==dbb['md']=='Versión del iPhone' and any(v['md']=='Versión del celular' for v in dbb['v']), [da['md'],dbb['md'],[v['md'][:20] for v in dbb['v']]]); await A.evaluate("cerrarVistas()")
    await A.evaluate("(async()=>{const T=await mod('tarjetas'),t=await T.todas(); t.cartas[0].v=Date.now()+9e8; t.cartas[0].u=Date.now(); await DB.set('tarjetas',t)})()"); await B.evaluate("(async()=>{const T=await mod('tarjetas'),t=await T.todas(); t.cartas[1].v=Date.now()+8e8; t.cartas[1].u=Date.now(); await DB.set('tarjetas',t)})()")
    for x in (A,B,A): await sync(x)
    ta,tb=[await x.evaluate("DB.get('tarjetas').then(t=>t.cartas.map(c=>[c.id,c.v]).sort())") for x in (A,B)]; check('E23 los repasos de los dos equipos se suman', ta==tb and all(v>0 for _,v in ta), [ta,tb])
    await B.evaluate("(async()=>{const r=Rem.list[0]; r.done=true; await Rem.save()})()"); await A.evaluate("Rem.add('Pedir grilletes',Date.now()+2*864e5)")
    for x in (B,A,B): await sync(x)
    ra,rb=[await x.evaluate("Rem.list.map(r=>[r.text,!!r.done]).sort()") for x in (A,B)]; check('E24 recordatorios iguales: uno hecho y uno nuevo', ra==rb==[['Pedir grilletes',False],['Revisar arneses',True]], [ra,rb])
    # ---------- borrar
    await B.evaluate("nueva()"); await B.evaluate("loadChat('cfoto')"); await A.evaluate("nueva()"); await panelBorra(A,'cfoto'); m=A._dlg; await sync(A); await sync(B); await B.wait_for_timeout(300); check('E25 borrar avisa que es en todos y se borra en el otro', 'en todos tus equipos' in m and await B.evaluate("DB.chat('cfoto').then(c=>!c)") and await B.evaluate("enInicio()"), m); await sync(A); check('E25b y no vuelve a aparecer', await A.evaluate("DB.chat('cfoto').then(c=>!c)"))
    await A.evaluate("DB.saveChat({id:'cx',mode:'libre',title:'cx',messages:[{role:'user',content:'uno',ts:1}],files:[],updated:1})"); await sync(A); await sync(B); await A.evaluate("DB.delChat('cx')"); await B.evaluate("DB.chat('cx').then(c=>{c.messages.push({role:'user',content:'dos',ts:2});c.updated=2;return DB.saveChat(c)})")
    for x in (A,B,A): await sync(x)
    check('E26 si uno lo borra mientras el otro sigue escribiendo, se queda', await A.evaluate("DB.chat('cx').then(c=>c&&c.messages.length)")==2)
    n=len(NB.log); await sync(A); await sync(A); d=[x[0] for x in NB.log[n:]]; check('E27 sin cambios solo pregunta, no vuelve a subir', d and set(d)=={'colita_pull'}, d)
    # ---------- PDF y API keys, solo si se activan
    await A.evaluate("""(async()=>{ await loadJS('vendor/pdf-lib.min.js'); const d=await PDFLib.PDFDocument.create(); d.addPage([300,300]).drawText('Plan de izaje'); const f=new File([await d.save()],'Plan de izaje.pdf',{type:'application/pdf'}); await (await PDFX()).importPdf(f); })()"""); await sync(A); await sync(B); np=await B.evaluate("PDFX().then(o=>o.metas()).then(l=>l.length)"); check('E28 los PDF no viajan si no lo pides', np==0, np)
    await ajustes(A,'equipos'); await espera(A,"!!document.querySelector('#eqPdf')"); await A.wait_for_timeout(300); await A.screenshot(path=SHOT+'/eq_lista.png'); an=await A.evaluate(ANCHO); ch=await A.evaluate(CHICOS); sn=await A.evaluate(SINNOMBRE); check('E29 la pantalla cabe y todo se puede tocar', an[0] and not an[1] and not ch and not sn, [an,ch,sn]); tx=await A.inner_text('#eqBox'); check('E30 muestra los dos equipos y qué se comparte', 'Xiaomi 12' in tx and 'iPhone 8' in tx and 'conversaci' in tx, tx[:200])
    await A.click('#eqPdf'); await A.click('#eqKeys'); await A.wait_for_timeout(700); await sync(A); await sync(B); await sync(B); v=await B.evaluate("PDFX().then(async o=>{const l=await o.metas(); const f=l[0]&&await o.get(l[0].id); return [l.length, f&&f.name, f&&f.bytes.length, f&&String.fromCharCode(...f.bytes.slice(0,5)), S.keys.groq, NUBE.info().pdf, NUBE.info().keys]})"); check('E31 al activarlos llegan el PDF completo y las llaves', v[0]==1 and v[3]=='%PDF-' and v[5] and v[6] and v[4]=='gsk_test', v)
    await A.click('#eqPdf'); await A.wait_for_timeout(500); await sync(A); await sync(B); await sync(A); v=[await x.evaluate("PDFX().then(o=>o.metas()).then(l=>l.length)") for x in (A,B)]; check('E32 al apagarlo sale de la nube y cada equipo conserva su copia', v==[1,1] and not await B.evaluate("NUBE.info().pdf"), v)
    # ---------- un tercer equipo que ya tenía su propia historia
    cC,C,eC=await equipo(b,'laptop'); R['t']='<emo>alegre</emo>Hola desde la laptop.'; await di(C,'Conversación propia de la laptop'); await C.evaluate("P.about='Laptop vieja';P.name='Juan';P.facts.push('Usa dos laptops');saveP()"); await C.evaluate("mod('equipos').then(m=>m.enlace(''))"); await C.evaluate("hacer('aj:equipos')"); await espera(C,"!!document.querySelector('#eqUnir')"); await C.fill('#eqNom','ROG'); await C.click('#eqUnir'); await espera(C,"!!document.querySelector('#unC')"); check('E33 conserva el nombre que ya escribiste', await C.input_value('#unN')=='ROG')
    await C.click('#unCam'); await espera(C,"!!Cam.alLeer"); await C.wait_for_timeout(500); mal=await C.evaluate("Cam.alLeer({text:'https://google.com'})"); mm=await C.inner_text('#camMsg'); await C.evaluate("t=>{ if(Cam.alLeer({text:t})) Cam.close(); }", leido); ok=await espera(C,"document.querySelector('#hojaT').textContent.includes('Listo')",25000); check('E34 escanear el QR empareja, y otros códigos no', not mal and 'no es de Colita' in mm and ok, [mal,mm]); await C.wait_for_timeout(300)
    for x in (A,B,C): await sync(x)
    l=[await chats(x) for x in (A,B,C)]; check('E35 la historia de la laptop se junta con la de los demás', l[0]==l[1]==l[2] and any('laptop' in (x[1] or '').lower() for x in l[0]), l); n=await C.evaluate("[P.name,P.facts.includes('Usa dos laptops'),P.facts.includes('Le gusta la astronomía')]"); check('E36 el nombre de tus equipos manda y los datos se suman', n==['JC',True,True], n)
    await C.screenshot(path=SHOT+'/eq_laptop.png')
    # ---------- volver a abrir
    await C.reload(); await C.wait_for_timeout(2600); check('E37 al volver a abrir sigue emparejado y al día', await C.evaluate("NUBE.on && NUBE.info().last>Date.now()-4000 && NUBE.info().equipos.length===3"), await C.evaluate("NUBE.info().est"))
    k=len(NB.log); await A.evaluate("DB.saveChat({id:'auto',mode:'libre',title:'Sube sola',messages:[{role:'user',content:'x',ts:Date.now()}],files:[],updated:Date.now()})"); await A.wait_for_timeout(3600); await C.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); ok=await espera(C,"HIST.l.some(c=>c.id==='auto')",6000); check('E38 sube y baja sola, sin tocar nada', ok)
    # ---------- enlace abierto con la cámara del teléfono
    cD,D,eD=await equipo(b,'iphone',empezar=False,url=URL+'#emparejar='+cod); ok=await espera(D,"document.querySelector('#hojaT').textContent.includes('¿Emparejar')"); t=await D.inner_text('#hojaC'); check('E39 el enlace del QR pregunta antes de juntar', ok and 'solo si tú creaste' in t and 'navegador' in t and not await D.evaluate("NUBE.on"), t[:120]); check('E40 el código no se queda en la barra de direcciones', 'emparejar' not in D.url, D.url); await D.screenshot(path=SHOT+'/eq_enlace.png'); await D.click('#enN'); await D.wait_for_timeout(300); check('E41 cancelar vuelve a la bienvenida sin emparejar', await D.evaluate("document.querySelector('#welSheet').classList.contains('open') && !NUBE.on"))
    # ---------- código nuevo y dejar de compartir
    await A.evaluate("cerrarHoja($('#setSheet'))"); await ajustes(A,'equipos'); await espera(A,"!!document.querySelector('#eqCamb')"); await A.click('#eqCamb'); ok=await espera(A,"(document.querySelector('#qrC')||{textContent:'"+cod+"'}).textContent!=='"+cod+"'",20000); cod2=await A.inner_text('#qrC') if ok else ''; await sync(B); await B.wait_for_timeout(500); await sync(B); e=await B.evaluate("NUBE.info()"); check('E42 con un código nuevo el anterior deja de servir', cod2 and cod2!=cod and e['fuera'] and 'código vigente' in e['est'], [cod2,e['est'],e['fuera']])
    await A.evaluate("cerrarHoja($('#hojaX'))"); await ajustes(B,'equipos'); await espera(B,"!!document.querySelector('#eqNuevoC')"); await B.click('#eqNuevoC'); await espera(B,"!!document.querySelector('#unC')"); await B.fill('#unC',cod2); await B.click('#unGo'); ok=await espera(B,"document.querySelector('#hojaT').textContent.includes('Listo')",25000); 
    for x in (A,B,A): await sync(x)
    a,c=await chats(A),await chats(B); check('E43 con el código nuevo vuelve sin duplicar nada', ok and a==c, [len(a),len(c)]); pr=[await x.evaluate("DB.get('progreso').then(p=>Object.values(p.dias)[0].mensajes)") for x in (A,B)]; check('E44 el progreso es el mismo y no se infló', pr[0]==pr[1]<=7, pr)
    await A.evaluate("(async()=>{ for(const c of await DB.chats()) await DB.tx('chats','readwrite',s=>s.delete(c.id)); })()"); await A.reload(); await A.wait_for_timeout(2500); await sync(A); await sync(A); await sync(B); check('E44b si el sistema vacía un equipo, se vuelve a bajar y no se borra en los demás', len(await chats(A))==len(a)==len(await chats(B)), [len(await chats(A)),len(await chats(B))])
    await B.click('#hcO'); await B.evaluate("cerrarPanel()"); await B.wait_for_timeout(300); await ajustes(B,'equipos'); await espera(B,"!!document.querySelector('#eqSol')"); await B.click('#eqSol'); await espera(B,"!NUBE.on"); await sync(A); check('E45 quitar un equipo lo saca de la lista y conserva lo suyo', len((await A.evaluate("NUBE.info()"))['equipos'])==1 and len(await chats(B))==len(a))
    await ajustes(A,'equipos'); await espera(A,"!!document.querySelector('#eqBor')"); await A.click('#eqBor'); ok=await espera(A,"!NUBE.on && !!document.querySelector('#eqCrear')"); check('E46 borrar la copia deja la nube vacía y tu historial intacto', ok and len(await chats(A))==len(a) and (NB.rpc('colita_open',{'p_space':'0'*64,'p_create':False})['ok'] is False) and (os.environ.get('COLITA_PG') or not NB.e))
    check('E47 ningún error en ningún equipo', not (eA+eB+eC+eD), (eA+eB+eC+eD)[:4])
    await b.close(); print(f'{sum(res)}/{len(res)}'); raise SystemExit(0 if all(res) else 1)
async def panelBorra(pg,id):
    await pg.click('#btnMenu'); await pg.wait_for_timeout(400); await pg.click(f'#histList .it[data-id="{id}"] [data-mas]'); await pg.wait_for_timeout(350); await pg.click('#menuHoja button.mal'); await pg.wait_for_timeout(400); await pg.evaluate("cerrarPanel()")
asyncio.run(main())
