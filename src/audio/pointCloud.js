import { scanUrl } from '../lib/scanUrl.js';

const POINT_BYTES = 16;

// Nube de puntos del escaneo (16 bytes por punto: xyz float32 y rgba uint8).
export async function loadPointCloud(specimen, signal) {
  const response = await fetch(scanUrl(specimen.pointsFile), { signal });

  if (!response.ok) {
    throw new Error(`No se pudo cargar ${specimen.pointsFile}`);
  }

  const buffer = await response.arrayBuffer();

  if (buffer.byteLength === 0 || buffer.byteLength % POINT_BYTES !== 0) {
    throw new Error('El archivo no contiene registros completos de 16 bytes.');
  }

  return new DataView(buffer);
}
