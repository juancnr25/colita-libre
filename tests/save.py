import asyncio, json, os
HERE=os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE,'offline.py')).read().split('async def main')[0])
IOS="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
NATIVE="""
window.__fs=[]; window.__share=[]; window.__fsFail=false;
const noop=()=>async()=>({});
window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',registerPlugin:n=>window.Capacitor.Plugins[n],
 Plugins:{
  Filesystem:{checkPermissions:async()=>({publicStorage:'granted'}),requestPermissions:async()=>({publicStorage:'granted'}),
    writeFile:async o=>{ if(window.__fsFail && o.directory==='DOCUMENTS') throw new Error('Permission denied'); window.__fs.push({path:o.path,dir:o.directory,len:o.data.length}); return {uri:'file:///cache/'+o.path}; }},
  Share:{share:async o=>{window.__share.push(o);return {}}},
  App:{addListener:async()=>({remove(){}}),exitApp:async()=>({})},
  TextToSpeech:{speak:async()=>({}),stop:async()=>({}),getSupportedVoices:async()=>({voices:[]}),getSupportedLanguages:async()=>({languages:[]})},
  SpeechRecognition:{available:async()=>({available:false}),checkPermissions:async()=>({speechRecognition:'denied'}),requestPermissions:async()=>({speechRecognition:'denied'}),addListener:async()=>({remove(){}}),stop:async()=>({}),removeAllListeners:async()=>({})}
 }};
"""
async def one_photo(pg):
    await pg.set_input_files('#chatFile', [FIX+'/a.jpg']); await pg.wait_for_timeout(900)
    await pg.click('.next button:has-text("Pásala a PDF")')
    for _ in range(40):
        if await pg.query_selector('#chat .card'): break
        await pg.wait_for_timeout(400)
    await pg.wait_for_timeout(600)
async def main():
    async with async_playwright() as p:
        # H1: escritorio/Android web con guardado automático => descarga sola
        b,ctx,pg,logs=await boot(p)
        await pg.evaluate("S.autoSave=true; saveS()")
        async with pg.expect_download(timeout=20000) as d:
            await one_photo(pg)
        dl=await d.value
        check('H1 guardado automático descarga el PDF', dl.suggested_filename.endswith('.pdf'), dl.suggested_filename)
        lbl=await pg.inner_text('#chat .card [data-a=save]'); check('H2 botón dice Guardar (no iPhone)', lbl=='Guardar', lbl)
        await pg.evaluate("S.autoSave=false; saveS()")
        n0=await pg.evaluate("document.querySelectorAll('#chat .card').length")
        await pg.set_input_files('#chatFile', [FIX+'/b.jpg']); await pg.wait_for_timeout(700)
        await pg.click('.next button:has-text("Pásala a PDF")'); await pg.wait_for_timeout(5000)
        # sin auto: no debe descargar solo
        got=[]; pg.on('download', lambda d: got.append(d)); await pg.wait_for_timeout(800)
        check('H3 con la opción apagada no descarga solo', len(got)==0)
        # Mis PDF: guardar todos
        await pg.click('#btnPdf'); await pg.wait_for_timeout(900)
        await pg.click('.pxTabs button[data-t=lib]'); await pg.wait_for_timeout(700)
        txt=await pg.inner_text('#pxSaveAll'); check('H4 Mis PDF tiene "Guardar todos en el teléfono"', 'Guardar todos' in txt, txt)
        n=await pg.evaluate("document.querySelectorAll('.pxItem').length")
        dls=[]; pg.on('download', lambda d: dls.append(d.suggested_filename))
        await pg.click('#pxSaveAll'); await pg.wait_for_timeout(600)
        await pg.screenshot(path=FIX+'/lib_confirm.png')
        await pg.click('[data-ok]')
        await pg.wait_for_timeout(1500)
        check('H5 Guardar todos descarga todos los PDF de Mis PDF', len(dls)==n and n>=2, (n, dls))
        await b.close()
        # I: iPhone
        b,ctx,pg,logs=await boot(p, ua=IOS, init="window.__shared=[]; navigator.canShare=()=>true; navigator.share=async o=>{window.__shared.push((o.files||[]).map(f=>f.name+':'+f.size))};")
        await pg.evaluate("S.autoSave=true; saveS()")
        await one_photo(pg)
        lbl=await pg.inner_text('#chat .card [data-a=save]'); check('I1 iPhone: botón "Guardar en Archivos"', 'Archivos' in lbl, lbl)
        check('I2 iPhone: no guarda solo (el sistema pide un toque)', await pg.evaluate("window.__shared.length")==0)
        await pg.click('#chat .card [data-a=save]'); await pg.wait_for_timeout(1200)
        sh=await pg.evaluate("window.__shared"); check('I3 iPhone: Guardar abre la hoja de compartir con el PDF', len(sh)==1 and sh[0][0].split(':')[0].endswith('.pdf'), sh)
        hint=await pg.evaluate("(openSheet('setSheet'), renderSettings && 1, document.querySelector('#saveHint').textContent)") if await pg.evaluate("typeof renderSettings")!='undefined' else ''
        await b.close()
        # J: Android nativo (plugins simulados)
        b,ctx,pg,logs=await boot(p, init=NATIVE)
        await pg.evaluate("S.autoSave=true; saveS()")
        await one_photo(pg)
        fs=await pg.evaluate("window.__fs"); check('J1 Android: guardado automático escribe en Documentos/Colita', len(fs)>=1 and fs[0]['path'].startswith('Colita/') and fs[0]['dir']=='DOCUMENTS' and fs[0]['len']>1000, fs)
        await pg.evaluate("window.__fs.length=0; window.__fsFail=true")
        await pg.click('#chat .card [data-a=save]'); await pg.wait_for_timeout(1200)
        sh=await pg.evaluate("window.__share"); toast=await pg.inner_text('#toast')
        check('J2 Android: si Documentos falla, abre la hoja de compartir', len(sh)>=1 and 'Guardar' in (sh[0].get('dialogTitle') or ''), (sh[:1], toast[:70]))
        check('J3 y avisa el motivo real', 'Permission denied' in toast or 'No pude guardar' in toast, toast)
        await pg.evaluate("window.__fsFail=false; window.__fs.length=0")
        await pg.click('#chat .card [data-a=save]'); await pg.wait_for_timeout(900)
        check('J4 Android: Guardar manual funciona', await pg.evaluate("window.__fs.length")==1)
        print('LOGS', [l for l in logs if 'Failed to load resource' not in l][:5])
        await b.close()
    print(f"\n{sum(res)}/{len(res)} OK")
asyncio.run(main())
