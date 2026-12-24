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

# PDF de prueba escritos a mano (sin librerías): hola.pdf y normas.pdf a tres columnas, como El Peruano
def mkpdf(path, pages, w=595, h=842):
    objs = []; add = lambda b: (objs.append(b), len(objs))[1]
    esc = lambda t: t.encode('cp1252', 'replace').replace(b'\\', b'\\\\').replace(b'(', b'\\(').replace(b')', b'\\)')
    font = add(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'); kids = []; root = len(pages) * 2 + 2
    for ls in pages:
        c = b''.join(b'BT /F1 %.1f Tf 1 0 0 1 %.2f %.2f Tm (%s) Tj ET\n' % (z, x, y, esc(t)) for x, y, z, t in ls)
        st = add(b'<< /Length %d >>\nstream\n' % len(c) + c + b'endstream')
        kids.append(add(b'<< /Type /Page /Parent %d 0 R /MediaBox [0 0 %d %d] /Resources << /Font << /F1 %d 0 R >> >> /Contents %d 0 R >>' % (root, w, h, font, st)))
    add(b'<< /Type /Pages /Count %d /Kids [%s] >>' % (len(kids), b' '.join(b'%d 0 R' % k for k in kids))); cat = add(b'<< /Type /Catalog /Pages %d 0 R >>' % root)
    b = b'%PDF-1.4\n'; off = []
    for i, o in enumerate(objs, 1): off.append(len(b)); b += b'%d 0 obj\n' % i + o + b'\nendobj\n'
    x = len(b); b += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1) + b''.join(b'%010d 00000 n \n' % o for o in off) + b'trailer << /Size %d /Root %d 0 R >>\nstartxref\n%d\n%%%%EOF' % (len(objs) + 1, cat, x); open(path, 'wb').write(b)
mkpdf(os.path.join(out, 'hola.pdf'), [[(72, 760, 20, 'Hola Colita')]])
import textwrap
def cols(blocks, per_col=60, wid=36):
    lines = []
    for t in blocks: lines += textwrap.wrap(t, wid) or ['']
    pages = []; n = per_col * 3
    for k in range(0, len(lines), n):
        pg = [(40, 815, 8, str(300 + len(pages))), (200, 815, 8, 'NORMAS DE PRUEBA PARA COLITA'), (430, 815, 8, 'Lima, 1 de enero')]; part = lines[k:k + n]
        # el orden interno va por renglones cruzando columnas: así se prueba que el lector separe las columnas y no las mezcle
        for r in range(per_col):
            for c in range(3):
                if c * per_col + r < len(part) and part[c * per_col + r]: pg.append((40 + c * 178, 790 - r * 12.4, 8.6, part[c * per_col + r]))
        pages.append(pg)
    return pages
rel = 'El empleador documenta la medida y la comunica a los trabajadores del centro de labores con anticipación suficiente. ' * 9
norma = ['LEY Nº 29783', 'LEY DE PRUEBA DE SEGURIDAD', 'TÍTULO I', 'DISPOSICIONES GENERALES'] + ['Artículo 1. Objeto', 'La norma promueve una cultura de prevención de riesgos laborales. ' + rel, 'Artículo 2. Ámbito', 'Es aplicable a todos los sectores económicos. ' + rel,
  'Artículo 29. Comités de seguridad', 'Los empleadores con veinte o más trabajadores a su cargo constituyen un comité paritario. ' + rel, 'Artículo 30. Supervisor', 'En los centros con menos de veinte trabajadores, ellos nombran al supervisor de seguridad. ' + rel,
  'Artículo 82. Deber de información', 'Todo empleador informa los accidentes mortales y los incidentes peligrosos dentro del plazo máximo de veinticuatro horas. ' + rel, 'REGLAMENTO DE LA LEY Nº 29783', 'DECRETO SUPREMO Nº 005-2012-TR',
  'Artículo 1.- El presente Reglamento desarrolla la Ley. ' + rel, 'Artículo 29.- Los programas de capacitación se hacen extensivos a todos los trabajadores, atendiendo a sus riesgos. ' + rel, 'Artículo 43.- El comité de seguridad está conformado por un mínimo de cuatro y un máximo de doce miembros. ' + rel]
mkpdf(os.path.join(out, 'normas legales actualizadas.pdf'), cols(norma))
# Word con títulos numerados por Word (el número no está en el texto)
import zipfile
W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
par = lambda t, st='': f'<w:p>{f"<w:pPr><w:pStyle w:val=%s/></w:pPr>" % chr(34).join(["", st, ""]) if st else ""}<w:r><w:t xml:space="preserve">{t}</w:t></w:r></w:p>'
docx = f'<?xml version="1.0" encoding="UTF-8"?><w:document {W}><w:body>' + par('Objetivo', 'Heading1') + par('Establecer los lineamientos para la descarga de embarcaciones en el muelle.') + par('Zona de exclusión', 'Heading2') + par('Se delimita con barreras rígidas un radio igual al largo de la pluma más el 20 %. Nadie transita bajo carga suspendida.') + par('Condiciones de viento', 'Heading2') + par('La maniobra se detiene si el viento supera 32 km/h medido con anemómetro.') + '</w:body></w:document>'
with zipfile.ZipFile(os.path.join(out, 'Instructivo_embarcaciones Rev02.docx'), 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    z.writestr('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
    z.writestr('word/document.xml', docx)
print('fixtures en', out)
