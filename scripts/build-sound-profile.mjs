// Genera el perfil sonoro de una flor mezclando el escaneo (CSV de los Gaussianos)
// con la ficha biocultural (xlsx). Resultado: src/data/soundProfiles.json
//
//   node scripts/build-sound-profile.mjs [ruta.csv] [id-del-espécimen]
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { readArchive } from '../server/geniusLoci.js';
import { specimens } from '../src/data/specimens.js';
import { classifyColor, greenPart, rgbToHsv, warmth } from '../src/audio/regions.js';
import { SEASON_LABEL, deriveSound, parseBloom, usesEffect } from './lib/soundRules.mjs';

const [csvPath = 'public/scans/daliamoco.csv', specimenId = 'dalia-moco'] = process.argv.slice(2);
const OUTPUT = 'src/data/soundProfiles.json';
const STRIDE = 5;
const SECTORS = 32;
const HEAD_CELL = 0.12;

const specimen = specimens.find(({ id }) => id === specimenId);
if (!specimen) throw new Error(`No existe el espécimen ${specimenId}.`);

// ---- Cualitativo: ficha biocultural
const book = readArchive();
const flower = (book.Flores ?? []).find((record) => record.id_flor === specimen.dataId);
if (!flower) throw new Error(`La base biocultural no tiene ${specimen.dataId}.`);
const sources = (book.Fuentes ?? []).filter((record) => record.id_flor_o_registro === specimen.dataId);
const usedTexts = [flower.usos_tradicionales, flower.usos_ecologicos, flower.notas, ...sources.flatMap((source) => [source.restricciones_uso, source.notas])];
const cualitativo = {
  floracion: parseBloom(flower.epoca_floracion),
  usos: { ...usesEffect(usedTexts), registrados: flower.usos_tradicionales ? flower.usos_tradicionales : null },
};

// ---- Cuantitativo: muestra del CSV
const sample = { x: [], y: [], z: [], r: [], g: [], b: [], a: [] };
let total = 0;
const rows = createInterface({ input: createReadStream(csvPath), crlfDelay: Infinity });
for await (const row of rows) {
  total += 1;
  if (total === 1) {
    if (!row.replace(/^\uFEFF/, '').startsWith('x,y,z,r,g,b,alpha')) throw new Error('El encabezado del CSV no es el esperado.');
    continue;
  }
  if ((total - 2) % STRIDE !== 0) continue;
  const fields = row.split(',');
  const values = fields.slice(0, 7).map(Number);
  if (values.some((value) => !Number.isFinite(value))) throw new Error(`Punto inválido en la línea ${total}.`);
  sample.x.push(values[0]); sample.y.push(values[1]); sample.z.push(values[2]);
  sample.r.push(values[3]); sample.g.push(values[4]); sample.b.push(values[5]); sample.a.push(values[6]);
}
const puntos = total - 1;
if (puntos !== specimen.splatCount) console.warn(`Aviso: el CSV tiene ${puntos} puntos y specimens.js declara ${specimen.splatCount}.`);

const count = sample.x.length;
const kind = new Array(count);
let petals = 0;
let weightedLuminance = 0;
let weightSum = 0;
const hueVector = { x: 0, y: 0, weight: 0 };
let petalValue = 0;
let petalSaturation = 0;
let petalWeight = 0;
for (let i = 0; i < count; i += 1) {
  const { hue, saturation, value } = rgbToHsv(sample.r[i], sample.g[i], sample.b[i]);
  kind[i] = classifyColor(sample.r[i], sample.g[i], sample.b[i]);
  const weight = sample.a[i];
  weightSum += weight;
  weightedLuminance += weight * (0.2126 * sample.r[i] + 0.7152 * sample.g[i] + 0.0722 * sample.b[i]);
  if (kind[i] !== 'petalo') continue;
  petals += 1;
  const hueWeight = weight * Math.max(saturation, 0.02);
  hueVector.x += hueWeight * Math.cos((hue * Math.PI) / 180);
  hueVector.y += hueWeight * Math.sin((hue * Math.PI) / 180);
  hueVector.weight += hueWeight;
  petalValue += weight * value;
  petalSaturation += weight * saturation;
  petalWeight += weight;
}
if (!petals) throw new Error('No se encontraron puntos de pétalo en el escaneo.');
const petalHue = ((Math.atan2(hueVector.y, hueVector.x) * 180) / Math.PI + 360) % 360;
const petalMeanSaturation = petalSaturation / petalWeight;

// Capullos: componentes conectadas de pétalos sobre una rejilla horizontal.
const cells = new Map();
for (let i = 0; i < count; i += 1) {
  if (kind[i] !== 'petalo') continue;
  const key = `${Math.floor(sample.x[i] / HEAD_CELL)},${Math.floor(sample.z[i] / HEAD_CELL)}`;
  (cells.get(key) ?? cells.set(key, []).get(key)).push(i);
}
const minCell = Math.max(3, Math.round(petals * 0.004));
const solid = new Set([...cells].filter(([, members]) => members.length >= minCell).map(([key]) => key));
const seen = new Set();
const heads = [];
for (const start of solid) {
  if (seen.has(start)) continue;
  const stack = [start];
  seen.add(start);
  const members = [];
  while (stack.length) {
    const key = stack.pop();
    members.push(...cells.get(key));
    const [cx, cz] = key.split(',').map(Number);
    for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) {
      const next = `${cx + dx},${cz + dz}`;
      if (solid.has(next) && !seen.has(next)) { seen.add(next); stack.push(next); }
    }
  }
  if (members.length >= petals * 0.05) heads.push(members);
}
const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.floor(values.length * p)];
const stems = heads.map((members) => ({
  x: Number((members.reduce((sum, i) => sum + sample.x[i], 0) / members.length).toFixed(3)),
  z: Number((members.reduce((sum, i) => sum + sample.z[i], 0) / members.length).toFixed(3)),
  y: Number(percentile(members.map((i) => sample.y[i]), 0.05).toFixed(3)),
  r: 0.1,
}));

// Reparto de puntos por parte de la planta.
const parts = { petalo: 0, hoja: 0, tallo: 0, otro: 0 };
const greenStats = { hoja: { hue: 0, weight: 0 }, tallo: { hue: 0, weight: 0 } };
for (let i = 0; i < count; i += 1) {
  if (kind[i] === 'verde') {
    const part = greenPart(sample.x[i], sample.y[i], sample.z[i], stems);
    parts[part] += 1;
    greenStats[part].hue += rgbToHsv(sample.r[i], sample.g[i], sample.b[i]).hue * sample.a[i];
    greenStats[part].weight += sample.a[i];
  } else parts[kind[i] === 'petalo' ? 'petalo' : 'otro'] += 1;
}
const share = (key) => Number((parts[key] / count).toFixed(3));

// Contorno angular de los pétalos: radio -> altura de la nota, concentración -> fuerza.
const petalIndexes = Array.from({ length: count }, (_, i) => i).filter((i) => kind[i] === 'petalo');
const centerX = petalIndexes.reduce((sum, i) => sum + sample.x[i], 0) / petalIndexes.length;
const centerZ = petalIndexes.reduce((sum, i) => sum + sample.z[i], 0) / petalIndexes.length;
const sectors = Array.from({ length: SECTORS }, () => []);
for (const i of petalIndexes) {
  const angle = (Math.atan2(sample.z[i] - centerZ, sample.x[i] - centerX) + 2 * Math.PI) % (2 * Math.PI);
  sectors[Math.min(SECTORS - 1, Math.floor((angle / (2 * Math.PI)) * SECTORS))].push(Math.hypot(sample.x[i] - centerX, sample.z[i] - centerZ));
}
const maxRadius = percentile(sectors.flat(), 0.95) || 1;
const densest = Math.max(...sectors.map((radii) => radii.length), 1);
const contorno = sectors.map((radii, index) => ({
  radio: radii.length ? Number(Math.min(1, percentile(radii, 0.5) / maxRadius).toFixed(3)) : 0,
  densidad: Number((radii.length / densest).toFixed(3)),
  pan: Number((0.75 * Math.sin(((index + 0.5) / SECTORS) * 2 * Math.PI)).toFixed(2)),
}));

const cuantitativo = {
  puntos,
  brillo: Number((0.7 * (petalValue / petalWeight) + 0.3 * (weightedLuminance / weightSum)).toFixed(3)),
  petalo: {
    tono: Number(petalHue.toFixed(1)),
    saturacion: Number(petalMeanSaturation.toFixed(3)),
    brillo: Number((petalValue / petalWeight).toFixed(3)),
    calidez: Number((petalMeanSaturation < 0.12 ? 0.5 : warmth(petalHue)).toFixed(3)),
  },
  partes: { petalo: share('petalo'), hoja: share('hoja'), tallo: share('tallo'), otro: share('otro') },
  tallos: stems,
};
const sonido = deriveSound({ cuantitativo, cualitativo });

const NOTE_NAMES = ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
const season = (key) => SEASON_LABEL[key] ?? 'sin dato';
const explicacion = [
  `Floración «${flower.epoca_floracion}» → predomina ${season(cualitativo.floracion.principal)}${cualitativo.floracion.secundaria ? ` con ${season(cualitativo.floracion.secundaria)} de fondo` : ''} → timbre de ${sonido.instrumento}${sonido.instrumentoSecundario ? ` (más ${sonido.instrumentoSecundario}, ${Math.round(sonido.mezclaSecundaria * 100)} %)` : ''}.`,
  `Color de los pétalos: matiz ${cuantitativo.petalo.tono}°, calidez ${cuantitativo.petalo.calidez} → tono ${sonido.modo} sobre ${NOTE_NAMES[sonido.tonica]}, registro ${sonido.raiz < 55 ? 'grave' : sonido.raiz < 62 ? 'medio' : 'agudo'}.`,
  `Brillo ${cuantitativo.brillo} → intensidad ${sonido.velocidad} y ganancia ${sonido.ganancia} dB.`,
  `Uso tradicional registrado: ${cualitativo.usos.efecto}${cualitativo.usos.evidencia.length ? '' : ' (sin usos con efecto en la base)'} → ${sonido.notasPorCiclo} notas por ciclo de ${sonido.cicloSeg} s.`,
  `${puntos.toLocaleString('es-MX')} puntos → densidad ${sonido.densidad}, acordes de ${sonido.acorde} notas.`,
  `Partes: pétalos ${Math.round(cuantitativo.partes.petalo * 100)} %, hojas ${Math.round(cuantitativo.partes.hoja * 100)} %, tallo ${Math.round(cuantitativo.partes.tallo * 100)} %; ${stems.length} capullos detectados.`,
];

const profile = { id_flor: specimen.dataId, nombre: flower.nombre_comun, cuantitativo, cualitativo, sonido, contorno, explicacion };
const profiles = existsSync(OUTPUT) ? JSON.parse(readFileSync(OUTPUT, 'utf8')) : {};
profiles[specimen.dataId] = profile;
writeFileSync(OUTPUT, `${JSON.stringify(profiles, null, 2)}\n`);
console.log(explicacion.join('\n'));
console.log(`\nPerfil guardado en ${OUTPUT}`);
