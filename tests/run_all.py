"""Corre todas las pruebas de Colita contra una copia local de www/.
Uso: python3 tests/run_all.py   (necesita playwright, pillow, openpyxl, Google Chrome y Node 22)
Cada prueba se repite una vez si falla, porque las páginas y el OCR pueden tardar distinto en cada máquina."""
import subprocess, sys, os, time, signal, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
PORT = os.environ.get('PORT', '8765'); env = dict(os.environ, COLITA_URL=f'http://localhost:{PORT}/', COLITA_FIX=os.path.join(HERE, 'fixtures'))
subprocess.check_call([sys.executable, os.path.join(HERE, 'make_fixtures.py'), env['COLITA_FIX']])
srv = subprocess.Popen([sys.executable, '-m', 'http.server', PORT], cwd=os.path.join(ROOT, 'www'), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(40):
        try: urllib.request.urlopen(env['COLITA_URL'], timeout=1); break
        except Exception: time.sleep(0.25)
    failed = []
    if subprocess.run(['which', 'javac'], capture_output=True).returncode == 0:
        r = subprocess.run(['bash', os.path.join(HERE, 'run_java.sh')], capture_output=True, text=True)
        bad = [l for l in (r.stdout + r.stderr).splitlines() if l.startswith('✗')]
        print(f"== run_java.sh: {'OK' if r.returncode == 0 and not bad else 'FALLÓ'}", flush=True)
        if r.returncode != 0 or bad: print('\n'.join(bad) or (r.stdout + r.stderr)[-1200:], flush=True); failed.append('run_java.sh')
    for mjs in ('modulos.mjs', 'formato.mjs', 'v30.mjs', 'nube.mjs'):
        r = subprocess.run(['node', '--no-warnings', os.path.join(HERE, 'js', mjs)], capture_output=True, text=True)
        print(f"== {mjs}: {'OK' if r.returncode == 0 else 'FALLÓ'}", flush=True)
        if r.returncode != 0: print('\n'.join(l for l in r.stdout.splitlines() if l.startswith(('✗', 'FALLA'))) or r.stderr[-1200:], flush=True); failed.append(mjs)
    for name in ['offline.py', 'save.py', 'v25.py', 'v26.py', 'v27.py', 'v28.py', 'voz.py', 'v30.py', 'colado.py', 'nube.py', 'oldios.py']:
        for attempt in (1, 2):
            t = time.time()
            r = subprocess.run([sys.executable, os.path.join(HERE, name)], env=env, capture_output=True, text=True, timeout=1500)
            out = r.stdout + r.stderr
            bad = [l for l in out.splitlines() if l.startswith('✗')]
            ok = r.returncode == 0 and not bad
            print(f"== {name} intento {attempt}: {'OK' if ok else 'FALLÓ'} ({time.time() - t:.0f} s)", flush=True)
            if ok: break
            print('\n'.join(bad) or out[-1500:], flush=True)
        else:
            failed.append(name)
    print('\nRESULTADO:', 'todo bien' if not failed else 'fallaron ' + ', '.join(failed))
    sys.exit(1 if failed else 0)
finally:
    srv.send_signal(signal.SIGTERM)
