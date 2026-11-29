// URL de los archivos de escaneo (.spz y .points.bin).
// En desarrollo se piden a /scans, que Vite redirige al bucket R2 (evita el bloqueo CORS).
// En producción se piden directo al bucket definido en VITE_SCAN_BASE_URL.
export function scanUrl(filename) {
  const name = encodeURIComponent(filename);
  if (import.meta.env.DEV) return `/scans/${name}`;
  return `${import.meta.env.VITE_SCAN_BASE_URL.replace(/\/+$/, '')}/${name}`;
}
