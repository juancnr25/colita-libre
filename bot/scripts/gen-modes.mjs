// Regenera src/modes.js a partir de los modos de la app (www/index.html)
import fs from 'node:fs'; import vm from 'node:vm';
const h = fs.readFileSync(new URL('../../www/index.html', import.meta.url), 'utf8');
const a = h.indexOf('const MODES = {'); const b = h.indexOf('\n};', a) + 3;
const ctx = {}; vm.runInNewContext(h.slice(a, b).replace('const MODES =', 'MODES ='), ctx);
const out = {}; for (const [k, v] of Object.entries(ctx.MODES)) out[k] = { label: v.label, short: v.short || v.label, rules: v.rules };
fs.writeFileSync(new URL('../src/modes.js', import.meta.url), '/* Generado desde www/index.html (MODES). Si cambias los modos de la app, vuelve a generarlo con: node scripts/gen-modes.mjs */\nexport const MODES = ' + JSON.stringify(out, null, 2) + ';\n');
