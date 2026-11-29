// Clasificación de color compartida por el script que construye el perfil sonoro
// y por el navegador cuando el cursor recorre la flor.
export function rgbToHsv(red, green, blue) {
  const high = Math.max(red, green, blue);
  const delta = high - Math.min(red, green, blue);
  let hue = 0;
  if (delta > 0) {
    if (high === red) hue = ((green - blue) / delta) % 6;
    else if (high === green) hue = (blue - red) / delta + 2;
    else hue = (red - green) / delta + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }
  return { hue, saturation: high === 0 ? 0 : delta / high, value: high };
}

// 'verde' = hojas o tallo, 'petalo' = zona clara no verde, 'otro' = maceta y sombras.
export function classifyColor(red, green, blue) {
  const { hue, saturation, value } = rgbToHsv(red, green, blue);
  if (hue >= 62 && hue <= 170 && saturation > 0.2) return 'verde';
  return value >= 0.4 ? 'petalo' : 'otro';
}

// 1 en naranja (cálido) y 0 en cian (frío).
export function warmth(hue) {
  return (1 + Math.cos(((hue - 30) * Math.PI) / 180)) / 2;
}

// Un verde cerca de la base de un capullo cuenta como tallo; el resto, como hoja.
export function greenPart(x, y, z, stems) {
  return stems.some((stem) => y < stem.y && Math.hypot(x - stem.x, z - stem.z) < stem.r) ? 'tallo' : 'hoja';
}
