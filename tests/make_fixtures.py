"""Crea las imágenes y archivos de prueba (no se guardan en el repo)."""
import sys, os, random
from PIL import Image, ImageDraw, ImageFont
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), 'fixtures')
os.makedirs(out, exist_ok=True)
def font(sz):
    for p in ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/dejavu/DejaVuSans.ttf', '/usr/share/fonts/TTF/DejaVuSans.ttf']:
        if os.path.exists(p): return ImageFont.truetype(p, sz)
    return ImageFont.load_default()
# fotos de una hoja con texto (a.jpg, b.jpg)
random.seed(7)
for n, t in (('a', 'Hoja A'), ('b', 'Hoja B')):
    im = Image.new('RGB', (1200, 1600), (200, 196, 188)); d = ImageDraw.Draw(im)
    d.rectangle([120, 140, 1080, 1460], fill=(250, 250, 246)); d.text((180, 220), t, fill=(20, 20, 20), font=font(60))
    for i in range(14): d.text((180, 340 + i * 70), 'Linea de texto %d del documento de prueba' % i, fill=(30, 30, 30), font=font(34))
    im.save(os.path.join(out, n + '.jpg'), quality=88)
# formulario para el OCR
im = Image.new('RGB', (1500, 700), 'white'); d = ImageDraw.Draw(im)
for i, t in enumerate(['REGISTRO DE ENTREGA DE EQUIPOS DE PROTECCION PERSONAL', 'Nombre: Juan Carlos Nunez Rodriguez    DNI: 45678912', 'Casco de seguridad, lentes y guantes de badana', 'Fecha de entrega: 09/12/2026    Area: Muelle 2']):
    d.text((60, 90 + i * 140), t, fill='black', font=font(46))
im.save(os.path.join(out, 'ocr1.png'))
# tabla
im = Image.new('RGB', (900, 520), 'white'); d = ImageDraw.Draw(im)
rows = [['Item', 'Cantidad', 'Lugar'], ['Eslinga', '12', 'Muelle 2'], ['Grillete', '8', 'Patio'], ['Casco', '30', 'Almacen']]
for r, row in enumerate(rows):
    for c, v in enumerate(row):
        x = 40 + c * 280; y = 40 + r * 110; d.rectangle([x, y, x + 270, y + 100], outline='black', width=3); d.text((x + 20, y + 30), v, fill='black', font=font(36))
im.save(os.path.join(out, 'tabla.png'))
import openpyxl
wb = openpyxl.Workbook(); ws = wb.active
for r in rows: ws.append(r)
wb.save(os.path.join(out, 'tabla.xlsx'))
print('fixtures en', out)
