"""Nada de lo que escribes, pegas o responde la IA se ejecuta como código, en ninguna pantalla."""
import os
HERE=os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE,'offline.py')).read().split('async def main')[0])
X='<img src=x onerror="window.__x=(window.__x||0)+1">'
R={'t':''}
async def ia(route): await route.fulfill(status=200, headers={'content-type':'text/event-stream','access-control-allow-origin':'*'}, body=sse(R['t']))
async def main():
    async with async_playwright() as p:
        b,ctx,pg,logs=await boot(p); await ctx.unroute('https://api.groq.com/**'); await ctx.route('https://api.groq.com/**', ia)
        pay=X+' **'+X+'** [a](javascript:window.__x=9) [b](https://x.pe/"onmouseover="window.__x=8) `'+X+'`\n\n# '+X+'\n\n| '+X+' | b |\n|--|--|\n| c | '+X+' |\n\n- [ ] '+X+'\n\n> '+X+'\n\n```html\n'+X+'\n```\n\n```'+X+'\nx\n```\n\n```grafico\n{"tipo":"barras","titulo":"'+X.replace('"','\\"')+'","unidad":"'+X.replace('"','\\"')[:12]+'","etiquetas":["'+X.replace('"','\\"')+'"],"series":[{"nombre":"'+X.replace('"','\\"')+'","valores":[3]}]}\n```\n\n$'+X+'$\n\n<siguiente>["'+X.replace('"',"'")+'"]</siguiente>'
        R['t']='<emo>alegre</emo>'+pay+'\n<documento titulo="'+X.replace('"',"'")+'">\n'+pay.split('<siguiente>')[0]+'\n</documento>'
        await say(pg, X+' hola'); await pg.wait_for_timeout(2500)
        await pg.evaluate("""async X=>{ await loadChat(chat.id); chat.title=X; await DB.saveChat(chat); await HIST.cargar(); renderHist();
          const D=await mod('documentos'); const id=await D.crear({titulo:X,md:X+' **'+X+'**\\n\\n| '+X+' | b |\\n|--|--|\\n| c | d |'}); await D.abrir(id); await D.lista(); await D.abrir(id); D.tele(await DB.get('doc:'+id)); document.querySelector('#tele')._fin(); cerrarVistas();
          Rem.add(X, Date.now()+9e6); openRem(); await new Promise(r=>setTimeout(r,300)); cerrarHoja($('#remSheet'));
          guardarModo({id:'m_x',nombre:X,desc:X,reglas:X+' reglas largas',escena:'ribera',ropa:'collar',acc:'violeta',inicio:[X]}); irModo('m_x'); openSheet('modoSheet'); openSheet('setSheet'); verAjuste('modos'); await new Promise(r=>setTimeout(r,300)); $$('.sheet.open').forEach(s=>s.classList.remove('open'));
          await DB.set('tarjetas',{mazos:[{id:'z',n:X,c:1}],cartas:[{id:'c',m:'z',f:X,r:X,q:X,v:1,iv:0,e:2.5,n:0,l:0}]}); await DB.set('minutas',[{id:'q',titulo:X,t:Date.now(),dur:5,segs:[{n:0,dur:5,txt:X}],marcas:[1],estado:'grabada',tipo:'reunion',txt:'[0:00] '+X,sinAudio:true,acuerdos:[{que:X,quien:X,cuando:''}]}]);
          P.name=X; P.facts=[X]; M.libre.logros=[X]; M.libre.temas=[X]; await saveP(); await saveM(); }""", X)
        await pg.wait_for_timeout(500); check('X1 respuesta de la IA, documentos, modos y recordatorios', await pg.evaluate("window.__x||0")==0, await pg.evaluate("window.__x||0"))
        await pg.reload(); await pg.wait_for_timeout(1500)
        for v in ('tarjetas','audio','docs','progreso'):
            await pg.evaluate("v=>hacer('ir:'+v)",v); await pg.wait_for_timeout(500)
        await pg.evaluate("(async()=>{const T=await mod('tarjetas');T.repasar();await new Promise(r=>setTimeout(r,300));const v=document.querySelector('#tVe');v&&v.click();const M=await mod('minutas');M.abrir('q');await new Promise(r=>setTimeout(r,400));cerrarVistas();for(const s of ['tu','priv','modos','info','cupo','voz']){openSheet('setSheet');verAjuste(s)};$$('.sheet.open').forEach(s=>s.classList.remove('open'));nueva()})()"); await pg.wait_for_timeout(1500)
        await pg.click('#btnMenu'); await pg.wait_for_timeout(400); await pg.click('#btnBuscar'); await pg.fill('#busQ','img'); await pg.wait_for_timeout(900)
        await pg.keyboard.press('Escape')
        # pegar HTML ajeno en un documento
        await pg.evaluate("""async X=>{const D=await mod('documentos'); const id=await D.crear({titulo:'x',md:'hola'}); await D.abrir(id); const e=$('#dEd'); e.focus(); const dt=new DataTransfer(); dt.setData('text/html','<p>pegado '+X+' <b onclick="window.__x=5">negrita</b> <a href="javascript:window.__x=7">l</a><script>window.__x=6<\\/script></p><table><tr><td>'+X+'</td></tr></table>'); dt.setData('text/plain','pegado'); e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))}""",X); await pg.wait_for_timeout(1500)
        check('X2 tarjetas, reuniones, progreso, ajustes, buscador e inicio', await pg.evaluate("window.__x||0")==0, await pg.evaluate("window.__x||0")); e=await pg.evaluate("$('#dEd').innerHTML"); check('X3 lo que pegas desde otra página llega limpio', 'pegado' in e and '<b>negrita</b>' in e and 'onclick' not in e and '<script' not in e and '<img' not in e, e[:200])
        check('X4 ningún enlace ejecuta código', await pg.evaluate("[...document.querySelectorAll('a')].filter(a=>/^\\s*(javascript|data|vbscript):/i.test(a.getAttribute('href')||'')).length")==0); check('X5 sin errores de página', not [l for l in logs if 'PAGEERROR' in l], [l for l in logs if 'PAGEERROR' in l][:3]); await b.close()
    print(f"\n{sum(res)}/{len(res)} bien"); sys.exit(0 if all(res) else 1)
asyncio.run(main())
