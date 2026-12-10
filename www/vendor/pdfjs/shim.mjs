/* Colita: funciones nuevas de JavaScript que pdf.js usa y que iOS 16 o anterior (iPhone 8) no tiene.
   Cada una se define SOLO si falta, así en iOS 17+ (iPhone 15 Pro) y en Android no cambia nada. */
const g = globalThis;
const def = (o, k, f) => { try { if (o && typeof o[k] === 'undefined') Object.defineProperty(o, k, { value: f, writable: true, configurable: true }); } catch (e) {} };

def(Promise, 'withResolvers', function () { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; });
def(Promise, 'try', function (fn, ...args) { return new Promise(r => r(fn(...args))); });
def(Array, 'fromAsync', async function (it, map, ctx) { const out = []; let i = 0; for await (const v of it) out.push(map ? await map.call(ctx, v, i++) : v); return out; });
def(Object, 'groupBy', function (items, fn) { const o = Object.create(null); let i = 0; for (const v of items) { const k = fn(v, i++); (o[k] || (o[k] = [])).push(v); } return o; });
def(Map, 'groupBy', function (items, fn) { const m = new Map(); let i = 0; for (const v of items) { const k = fn(v, i++); if (m.has(k)) m.get(k).push(v); else m.set(k, [v]); } return m; });

def(Uint8Array.prototype, 'toHex', function () { let s = ''; for (let i = 0; i < this.length; i++) s += this[i].toString(16).padStart(2, '0'); return s; });
def(Uint8Array, 'fromHex', function (s) { const n = s.length >> 1, u = new Uint8Array(n); for (let i = 0; i < n; i++) u[i] = parseInt(s.substr(i * 2, 2), 16); return u; });
def(Uint8Array.prototype, 'toBase64', function (o) {
  let s = ''; for (let i = 0; i < this.length; i++) s += String.fromCharCode(this[i]);
  let b = btoa(s); if (o && o.alphabet === 'base64url') b = b.replace(/\+/g, '-').replace(/\//g, '_'); if (o && o.omitPadding) b = b.replace(/=+$/, ''); return b;
});
def(Uint8Array, 'fromBase64', function (b) { const s = atob(String(b).replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; });
def(Math, 'sumPrecise', function (it) { let s = 0; for (const v of it) s += v; return s; });
def(Math, 'f16round', function (x) { return Math.fround(x); });

const SP = Set.prototype;
def(SP, 'union', function (o) { const r = new Set(this); for (const v of o.keys()) r.add(v); return r; });
def(SP, 'intersection', function (o) { const r = new Set(); for (const v of this) if (o.has(v)) r.add(v); return r; });
def(SP, 'difference', function (o) { const r = new Set(); for (const v of this) if (!o.has(v)) r.add(v); return r; });
def(SP, 'symmetricDifference', function (o) { const r = new Set(this); for (const v of o.keys()) { if (this.has(v)) r.delete(v); else r.add(v); } return r; });
def(SP, 'isSubsetOf', function (o) { for (const v of this) if (!o.has(v)) return false; return true; });
def(SP, 'isSupersetOf', function (o) { for (const v of o.keys()) if (!this.has(v)) return false; return true; });
def(SP, 'isDisjointFrom', function (o) { for (const v of this) if (o.has(v)) return false; return true; });

/* ayudantes de iteradores (map, filter, take…) */
try {
  const IterProto = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
  if (typeof g.Iterator === 'undefined') {
    const It = function Iterator() {}; It.prototype = IterProto;
    def(g, 'Iterator', It);
    def(It, 'from', function (o) { const it = o[Symbol.iterator] ? o[Symbol.iterator]() : o; return it; });
  }
  const gen = function (self, f) { return (function* () { yield* f(self); })(); };
  def(IterProto, 'map', function (fn) { const s = this; return gen(s, function* (it) { let i = 0; for (const v of { [Symbol.iterator]: () => it }) yield fn(v, i++); }); });
  def(IterProto, 'filter', function (fn) { const s = this; return gen(s, function* (it) { let i = 0; for (const v of { [Symbol.iterator]: () => it }) if (fn(v, i++)) yield v; }); });
  def(IterProto, 'take', function (n) { const s = this; return gen(s, function* (it) { let i = 0; if (n <= 0) return; for (const v of { [Symbol.iterator]: () => it }) { yield v; if (++i >= n) return; } }); });
  def(IterProto, 'drop', function (n) { const s = this; return gen(s, function* (it) { let i = 0; for (const v of { [Symbol.iterator]: () => it }) if (i++ >= n) yield v; }); });
  def(IterProto, 'flatMap', function (fn) { const s = this; return gen(s, function* (it) { let i = 0; for (const v of { [Symbol.iterator]: () => it }) yield* fn(v, i++); }); });
  def(IterProto, 'toArray', function () { return Array.from({ [Symbol.iterator]: () => this }); });
  def(IterProto, 'forEach', function (fn) { let i = 0; for (const v of { [Symbol.iterator]: () => this }) fn(v, i++); });
  def(IterProto, 'some', function (fn) { let i = 0; for (const v of { [Symbol.iterator]: () => this }) if (fn(v, i++)) return true; return false; });
  def(IterProto, 'every', function (fn) { let i = 0; for (const v of { [Symbol.iterator]: () => this }) if (!fn(v, i++)) return false; return true; });
  def(IterProto, 'find', function (fn) { let i = 0; for (const v of { [Symbol.iterator]: () => this }) if (fn(v, i++)) return v; return undefined; });
  def(IterProto, 'reduce', function (fn, init) { let i = 0, acc = init, first = arguments.length < 2; for (const v of { [Symbol.iterator]: () => this }) { if (first) { acc = v; first = false; i++; } else acc = fn(acc, v, i++); } return acc; });
} catch (e) {}

def(URL, 'canParse', function (u, b) { try { new URL(u, b); return true; } catch (e) { return false; } });
def(URL, 'parse', function (u, b) { try { return new URL(u, b); } catch (e) { return null; } });
def(g.AbortSignal, 'any', function (sigs) { const c = new AbortController(); for (const s of sigs) { if (s.aborted) { c.abort(s.reason); break; } s.addEventListener('abort', () => c.abort(s.reason), { once: true }); } return c.signal; });
if (g.ArrayBuffer) {
  def(ArrayBuffer.prototype, 'transfer', function (n) { const len = n === undefined ? this.byteLength : n; const r = new ArrayBuffer(len); new Uint8Array(r).set(new Uint8Array(this, 0, Math.min(len, this.byteLength))); return r; });
  def(ArrayBuffer.prototype, 'transferToFixedLength', ArrayBuffer.prototype.transfer);
}
if (g.Blob) def(Blob.prototype, 'bytes', function () { return this.arrayBuffer().then(b => new Uint8Array(b)); });
if (g.Response) def(Response.prototype, 'bytes', function () { return this.arrayBuffer().then(b => new Uint8Array(b)); });
def(String.prototype, 'isWellFormed', function () { return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(this); });
def(String.prototype, 'toWellFormed', function () { return String(this).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�'); });

/* iOS 15: lo básico de arreglos y textos */
def(Object, 'hasOwn', function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); });
const rel = (n, len) => { n = Math.trunc(n) || 0; return n < 0 ? len + n : n; };
for (const C of [Array, Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array, String]) {
  def(C.prototype, 'at', function (n) { const i = rel(n, this.length); return i < 0 || i >= this.length ? undefined : this[i]; });
}
for (const C of [Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Float64Array]) {
  def(C.prototype, 'findLast', function (fn, t) { for (let i = this.length - 1; i >= 0; i--) if (fn.call(t, this[i], i, this)) return this[i]; return undefined; });
  def(C.prototype, 'findLastIndex', function (fn, t) { for (let i = this.length - 1; i >= 0; i--) if (fn.call(t, this[i], i, this)) return i; return -1; });
}
def(Array.prototype, 'toSorted', function (f) { return Array.prototype.slice.call(this).sort(f); });
def(Array.prototype, 'toReversed', function () { return Array.prototype.slice.call(this).reverse(); });
def(Array.prototype, 'with', function (i, v) { const a = Array.prototype.slice.call(this); a[rel(i, a.length)] = v; return a; });
def(String.prototype, 'replaceAll', function (a, b) { return a instanceof RegExp ? this.replace(a, b) : this.split(a).join(typeof b === 'function' ? b() : b); });
