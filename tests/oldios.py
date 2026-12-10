"""iPhone 8 (iOS 16 o anterior): el visor de PDF fallaba con "undefined is not a function".
Se simula un Safari viejo borrando las funciones nuevas de JavaScript (en la página y en el worker) y se abre un PDF."""
import asyncio, os, sys
HERE=os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE,'offline.py')).read().split('async def boot')[0])
OLD="""(() => { const del=(o,k)=>{try{delete o[k]}catch(e){}};
  del(Promise,'withResolvers'); del(Promise,'try'); del(Array,'fromAsync'); del(Object,'groupBy'); del(Map,'groupBy');
  for (const k of ['toHex','toBase64','setFromHex','setFromBase64']) del(Uint8Array.prototype,k);
  del(Uint8Array,'fromHex'); del(Uint8Array,'fromBase64'); del(Math,'sumPrecise'); del(Math,'f16round');
  try{delete globalThis.Float16Array}catch(e){}
  for (const k of ['union','intersection','difference','symmetricDifference','isSubsetOf','isSupersetOf','isDisjointFrom']) del(Set.prototype,k);
  try{ if(globalThis.Iterator){ for (const k of ['map','filter','take','drop','flatMap','reduce','toArray','forEach','some','every','find']) del(Iterator.prototype,k); del(Iterator,'from'); delete globalThis.Iterator } }catch(e){}
  del(URL,'parse'); del(URL,'canParse'); del(AbortSignal,'any');
  del(ArrayBuffer.prototype,'transfer'); del(ArrayBuffer.prototype,'transferToFixedLength'); del(Blob.prototype,'bytes'); try{del(Response.prototype,'bytes')}catch(e){}
  try{delete globalThis.OffscreenCanvas}catch(e){}
})();
"""
JS="""async()=>{
  const m = await import('./pdf-tools.js'); const pj = await m._test.need.pdfjs();
  const buf = await (await fetch('./__hola.pdf')).arrayBuffer();
  const doc = await pj.getDocument({data:new Uint8Array(buf)}).promise;
  const pg = await doc.getPage(1); const vp = pg.getViewport({scale:1});
  const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
  await pg.render({canvasContext: cv.getContext('2d'), viewport: vp, canvas: cv}).promise;
  const tc = await pg.getTextContent();
  return {n: doc.numPages, txt: tc.items.map(i=>i.str).join(' '), viejo: typeof Promise.withResolvers};
}"""
async def main():
    async with async_playwright() as p:
        for viejo in (False, True):
            b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'))
            ctx=await b.new_context(viewport={'width':390,'height':844})
            if viejo: await ctx.add_init_script(OLD)
            async def shim(route):
                r=await route.fetch(); body=await r.text()
                await route.fulfill(response=r, body=(OLD if viejo else '')+'\n'+body, headers={**r.headers,'content-type':'text/javascript'})
            await ctx.route('**/pdfjs/shim.mjs', shim)
            async def pdf(route): await route.fulfill(status=200, body=open(os.path.join(FIX,'hola.pdf'),'rb').read(), headers={'content-type':'application/pdf'})
            await ctx.route('**/__hola.pdf', pdf)
            await ctx.route('**/generate_204*', GST_OK)
            pg=await ctx.new_page(); logs=[]; pg.on('pageerror', lambda e: logs.append(str(e)))
            await pg.goto(URL); await pg.wait_for_timeout(900)
            await pg.fill('#wName','JC'); await pg.fill('#wKey','gsk_test'); await pg.click('#btnStart'); await pg.wait_for_timeout(500)
            tag='Safari viejo' if viejo else 'navegador nuevo'
            try:
                r=await asyncio.wait_for(pg.evaluate(JS), 40)
                check(f'O{int(viejo)+1} ({tag}) abre el PDF y lee su texto', r['n']==1 and 'Hola Colita' in r['txt'], r)
                if viejo: check('O3 (Safari viejo) el parche definió lo que faltaba', r['viejo']=='function', r)
            except Exception as e:
                check(f'O{int(viejo)+1} ({tag}) abre el PDF', False, str(e)[:300])
            if not viejo: check('O0 en el navegador nuevo el parche no cambia nada', await pg.evaluate("Promise.withResolvers.toString().includes('[native code]')"))
            await b.close()
    print(f"\n{sum(res)}/{len(res)} bien"); sys.exit(0 if all(res) else 1)
asyncio.run(main())
