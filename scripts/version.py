"""Sube la versión en todos los sitios a la vez: python3 scripts/version.py 3.0.1
Cambia package.json, APP_VERSION y VER en app.js, CACHE y V en sw.js, y los ?v= de index.html y los módulos."""
import pathlib, re, sys
v = sys.argv[1]; assert re.fullmatch(r'\d+\.\d+\.\d+', v), 'usa tres números, como 3.0.1'
n = v.replace('.', ''); raiz = pathlib.Path(__file__).parent.parent; www = raiz / 'www'
def cambia(p, *pares):
    s = o = p.read_text(encoding='utf-8')
    for a, b in pares: s, k = re.subn(a, b, s); assert k, f'no encontré {a} en {p.name}'
    if s != o: p.write_text(s, encoding='utf-8'); print('listo', p.relative_to(raiz))
cambia(raiz / 'package.json', (r'"version": "[\d.]+"', f'"version": "{v}"'))
cambia(www / 'app.js', (r"APP_VERSION = '[\d.]+'", f"APP_VERSION = '{v}'"))
cambia(www / 'sw.js', (r"CACHE = 'colita-libre-v\d+'", f"CACHE = 'colita-libre-v{n}'"))
for p in sorted([*www.glob('*.js'), www / 'index.html']):
    if re.search(r'\?v=\d+', p.read_text(encoding='utf-8')): cambia(p, (r'\?v=\d+', f'?v={n}'))
