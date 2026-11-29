// Reglas que convierten datos cualitativos de la base biocultural en rasgos sonoros.

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const SEASON_OF_MONTH = ['invierno', 'invierno', 'primavera', 'primavera', 'primavera', 'verano', 'verano', 'verano', 'otono', 'otono', 'otono', 'invierno'];
export const SEASON_INSTRUMENT = { invierno: 'piano', primavera: 'flauta', verano: 'arpa', otono: 'guitarra' };
export const SEASON_LABEL = { invierno: 'invierno', primavera: 'primavera', verano: 'verano', otono: 'otoño' };

const normalize = (text) => String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function monthsInSegment(segment) {
  const text = normalize(segment).replace(/setiembre/g, 'septiembre');
  const found = [...text.matchAll(new RegExp(`\\b(${MONTHS.join('|')})\\b`, 'g'))]
    .map((match) => ({ month: MONTHS.indexOf(match[1]), start: match.index, end: match.index + match[1].length }));
  const months = new Set();
  for (let index = 0; index < found.length; index += 1) {
    const current = found[index];
    months.add(current.month);
    const next = found[index + 1];
    if (!next) continue;
    const connector = text.slice(current.end, next.start).trim();
    const isRange = /^(-|–|—|a|al|hasta)$/.test(connector)
      || (connector === 'y' && /entre\s*$/.test(text.slice(0, current.start)));
    if (!isRange) continue;
    for (let month = current.month; month !== next.month; month = (month + 1) % 12) months.add(month);
    months.add(next.month);
    index += 1;
  }
  return months;
}

// Pesa más el primer periodo que aparece; los demás (registros regionales) pesan la mitad.
export function parseBloom(text) {
  const weights = { invierno: 0, primavera: 0, verano: 0, otono: 0 };
  const meses = new Set();
  const segments = String(text ?? '').split(';').map((segment) => segment.trim()).filter(Boolean);
  segments.forEach((segment, index) => {
    let months = monthsInSegment(segment);
    if (!months.size) {
      const words = normalize(segment);
      months = new Set(Object.keys(weights).flatMap((season) => (
        words.includes(season) ? MONTHS.flatMap((_, month) => (SEASON_OF_MONTH[month] === season ? [month] : [])) : []
      )));
    }
    for (const month of months) {
      weights[SEASON_OF_MONTH[month]] += index === 0 ? 1 : 0.5;
      meses.add(month + 1);
    }
  });
  const ranked = Object.entries(weights).filter(([, weight]) => weight > 0).sort((a, b) => b[1] - a[1]);
  return {
    meses: [...meses].sort((a, b) => a - b),
    temporadas: weights,
    principal: ranked[0]?.[0] ?? null,
    secundaria: ranked[1] && ranked[1][1] / ranked[0][1] >= 0.3 ? ranked[1][0] : null,
    peso: ranked[1] ? ranked[1][1] / ranked[0][1] : 0,
  };
}

// Raíces léxicas (sin acentos) de usos que tranquilizan o que activan.
const CALMING = [/\bcalm/, /\bsedan/, /\btranquiliz/, /\brelaj/, /\binsomni/, /\bnervio/, /\bansied/, /\bsuaviz/, /\bemolient/, /\bcicatri/, /\bantitusi/, /\btos\b/, /\bpectoral/, /\bexpectorant/, /\banalges/, /\bdolor/, /\bantiespasm/, /\bantiinflam/, /\brefresc/];
const ENERGIZING = [/\benergi/, /\bestimul/, /\btonic/, /\bsudorific/, /\bsudar\b/, /\bsudor\b/, /\bmenstru/, /\bemenagog/, /\bdiuretic/, /\bpurgant/, /\blaxant/, /\bafrodisi/, /\bvigoriz/, /\bfortalec/, /\brevitaliz/, /\bfebrifug/];

export function usesEffect(texts) {
  const evidence = [];
  let calming = 0;
  let energizing = 0;
  for (const text of texts.filter(Boolean)) {
    const words = normalize(text);
    for (const pattern of CALMING) if (pattern.test(words)) { calming += 1; evidence.push(`calmante: ${pattern.source.replace(/\\b/g, '')} en «${String(text).slice(0, 80)}»`); }
    for (const pattern of ENERGIZING) if (pattern.test(words)) { energizing += 1; evidence.push(`energizante: ${pattern.source.replace(/\\b/g, '')} en «${String(text).slice(0, 80)}»`); }
  }
  const total = calming + energizing;
  const score = total ? (energizing - calming) / total : 0;
  return {
    efecto: !total ? 'neutro' : score < -0.2 ? 'calmante' : score > 0.2 ? 'energizante' : 'mixto',
    puntaje: Number(score.toFixed(2)),
    evidencia: evidence,
  };
}

const PENTATONIC = { mayor: [0, 2, 4, 7, 9], menor: [0, 3, 5, 7, 10] };
const INSTRUMENT_RANGE = { piano: [36, 84], flauta: [60, 96], arpa: [36, 90], guitarra: [40, 79] };
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const mix = (low, high, amount) => low + (high - low) * amount;

export function deriveSound({ cuantitativo, cualitativo }) {
  const { petalo, brillo, puntos } = cuantitativo;
  const { floracion, usos } = cualitativo;
  const instrumento = SEASON_INSTRUMENT[floracion.principal ?? 'verano'];
  const secundario = floracion.secundaria ? SEASON_INSTRUMENT[floracion.secundaria] : null;

  // Color -> tono: más cálido, más agudo. El matiz fija la tónica (rueda cromática).
  const calidez = petalo.calidez;
  const tonica = petalo.saturacion < 0.12 ? 0 : Math.round(petalo.tono / 30) % 12;
  const modo = calidez >= 0.5 ? 'mayor' : 'menor';
  const [low, high] = INSTRUMENT_RANGE[instrumento];
  const centro = mix(52, 74, calidez);
  let raiz = Math.round((centro - 6 - tonica) / 12) * 12 + tonica;
  while (raiz < low) raiz += 12;
  while (raiz + 24 > high) raiz -= 12;

  // Uso tradicional -> melodía: calmante, menos notas por ciclo; energizante, más. El ciclo siempre dura lo mismo.
  const notasPorCiclo = clamp(Math.round(16 * 2 ** (usos.puntaje * 0.85)), 8, 32);
  // Brillo -> intensidad.
  const intensidad = clamp(brillo, 0, 1) ** 0.8;
  // Cantidad de puntos -> textura.
  const densidad = clamp((Math.log10(puntos) - 5.7) / 1.3, 0, 1);

  return {
    instrumento,
    instrumentoSecundario: secundario,
    mezclaSecundaria: secundario ? Number(clamp(floracion.peso, 0, 0.6).toFixed(2)) : 0,
    tonica,
    modo,
    escala: PENTATONIC[modo],
    raiz,
    notasPorCiclo,
    cicloSeg: 16,
    velocidad: Number(mix(0.3, 0.95, intensidad).toFixed(2)),
    ganancia: Number(mix(-16, -6, intensidad).toFixed(1)),
    densidad: Number(densidad.toFixed(2)),
    acorde: 2 + Math.round(2 * densidad),
  };
}
