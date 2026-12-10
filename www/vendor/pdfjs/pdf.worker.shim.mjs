/* Colita: el worker de pdf.js arranca primero el parche para iOS viejo y luego el worker de verdad. */
import './shim.mjs';
import './pdf.worker.min.mjs';
