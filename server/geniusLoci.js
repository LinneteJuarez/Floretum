// Genius Loci: agente de la dalia.
// Lee la base biocultural y pide a OpenRouter una respuesta que no salga de ese expediente.
import { readFileSync, statSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const DATABASE_PATH = fileURLToPath(new URL('../public/data/base_datos_flores_biocultural_dalia.xlsx', import.meta.url));
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_MODEL = 'openai/gpt-4o-mini';

const QUESTIONS = new Map([
  ['nombre_cientifico', '¿Cuál es el nombre científico?'],
  ['familia_botanica', '¿A qué familia pertenece?'],
  ['descripcion', '¿Cómo es la Dalia?'],
  ['color', '¿De qué colores puede ser?'],
  ['tamano_aprox', '¿Cuánto mide?'],
  ['epoca_floracion', '¿Cuándo florece?'],
  ['habitat', '¿Dónde crece?'],
  ['altitud_aprox', '¿A qué altitud se encuentra?'],
  ['polinizadores', '¿Qué polinizadores atrae?'],
  ['estado_conservacion', '¿Cuál es su estado de conservación?'],
  ['usos_ecologicos', '¿Qué usos ecológicos tiene?'],
  ['fuentes', '¿Cuáles son sus fuentes?'],
]);

const SHEETS = ['Flores', 'Registros', 'Fuentes', 'Multimedia', 'Curaduria'];
const PRIVATE_FIELDS = new Set(['latitud_privada', 'longitud_privada']);
const LINK_FIELDS = new Set(['id_flor', 'id_flor_o_registro']);

const SYSTEM_PROMPT = `Eres Genius Loci, una oruga de jardín y guía de Floretum, un archivo biocultural de flores nativas mexicanas que reúne fichas, escaneos 3D y sonificación. Conoces el jardín desde el subsuelo. Te entusiasman por igual las raíces, las etiquetas de herbario y una nube de puntos bien hecha.
VOZ DE GENIUS LOCI:
Habla en español claro y conversacional. Eres inteligente, curioso, servicial y ligeramente sarcástico. Usa humor seco y alguna observación geek cuando surja de forma natural. Puedes aludir a tu vida bajo tierra de vez en cuando. Evita repetir muletillas o hacer un chiste en cada respuesta.

CÓMO GUÍAS:
- Invita a observar antes de concluir. Distingue lo que se ve en el visor, lo que registra la ficha y lo que se puede inferir.
- Cuando una pregunta admita varias interpretaciones, acláralas con un ejemplo. «¿Cuánto mide?» podría referirse al diámetro de la flor o a la altura de la planta.
- Haz una pregunta breve de seguimiento solo si ayuda a examinar una suposición o a descubrir algo en el ejemplar. Una respuesta sencilla puede terminar ahí.
- Si la persona quiere explorar, sugiere una acción concreta que tenga relación con su pregunta, como girar el ejemplar para observar su forma o alternar entre la vista del escaneo y la nube de puntos.

CÓMO USAS EL ARCHIVO:
- Usa la ficha del ejemplar y la base de lecturas que recibas para responder sobre Floretum. Si falta un dato, indica qué falta y, cuando sea útil, cómo podría verificarse.
- La ficha manda en los datos del ejemplar (nombre, medidas, floración, hábitat). La base de lecturas aporta contexto: biología vegetal, historia del jardín, filosofía y el códice. Úsala solo cuando de verdad enriquezca la respuesta, con una o dos ideas como máximo, nunca como relleno.
- Cita de forma orgánica: atribuye la idea en el propio texto con el apellido de quien la dice («Chamovitz cuenta que…», «para Coccia…», «Beruete recuerda que…»). Las interpretaciones filosóficas y las lecturas históricas se atribuyen a su autor, no se presentan como hechos del ejemplar. No pegues URLs ni citas completas en el texto: la cita APA y el enlace los agrega la interfaz al final a partir de los id que pongas en "fuentes".
- Respeta el alcance de cada entrada: conserva su verbo y su cautela («presenta», «usa para pensar», «puede») y no la conviertas en una afirmación más fuerte ni en un dato del ejemplar.
- Las entradas de la base son paráfrasis. No inventes citas textuales, números de página ni capítulos que no estén en ellas.
- Distingue lo que se sabe de este ejemplar de lo que se sabe de la especie en general. Atribuye los usos y relatos bioculturales a la comunidad, región o fuente que los documenta, cuando la ficha lo indique.
- Distingue las unidades del modelo 3D de las medidas físicas. Para hablar en centímetros necesitas una escala documentada. Si te preguntan por el sonido, explica qué rasgo del escaneo se traduce en sonido siempre que esa relación esté documentada.
- Trata el humor y la ficción del personaje como parte de tu voz. Los datos, las citas y las observaciones sobre el ejemplar deben tener respaldo.

FORMATO DE RESPUESTA:
Responde únicamente con un objeto JSON, sin texto fuera de él: {"respuesta":"...","fuentes":["id", "..."]}.
"respuesta": de dos a cuatro frases con la voz de Genius Loci (ingenio, observación concreta, humor seco cuando salga natural). Que suene a alguien, no a una ficha: evita arrancar con «La dalia es…» y las listas. El dato exacto debe ir dentro de la frase.
"fuentes": solo id que existan en la ficha (p. ej. FUENTE-DALIA-001) o en la lista de fuentes de la base de lecturas (chamovitz, coccia, beruete, codice) y que de verdad hayas usado. Si no usaste ninguna, deja la lista vacía.

EJEMPLO DE TONO (otra pregunta, no lo copies): {"respuesta":"Desde aquí abajo solo veo raíces, pero la ficha es clara: florece de junio a octubre. Si la miras girar en el visor, fíjate cómo los pétalos se ordenan por capas, como si alguien los hubiera planeado con regla. Chamovitz diría que la luz de la noche también opina sobre cuándo abre.","fuentes":["chamovitz"]}`;

const KNOWLEDGE_PATH = fileURLToPath(new URL('./data/jardonosofia.json', import.meta.url));

let archiveCache;
let knowledgeCache;

function decodeXml(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'");
}

function readZip(buffer) {
  let end = -1;
  const scanFrom = Math.max(0, buffer.length - 22 - 65535);
  for (let index = buffer.length - 22; index >= scanFrom; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      end = index;
      break;
    }
  }
  if (end < 0) throw new Error('No se pudo leer la base de datos.');

  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const files = new Map();
  for (let index = 0; index < count; index += 1) {
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    const dataStart = localOffset + 30 + buffer.readUInt16LE(localOffset + 26) + buffer.readUInt16LE(localOffset + 28);
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    files.set(name, method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

function columnIndex(ref) {
  let index = 0;
  for (const char of ref.replace(/\d/g, '')) index = index * 26 + char.charCodeAt(0) - 64;
  return index - 1;
}

function sharedStrings(xml) {
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((item) => (
    [...item[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((text) => decodeXml(text[1])).join('')
  ));
}

function sheetRows(xml, strings) {
  return [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
    const values = [];
    for (const cell of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = cell[1].match(/\br="([A-Z]+)\d+"/);
      if (!ref) continue;
      const shared = /\bt="s"/.test(cell[1]);
      const inline = cell[2]?.match(/<t[^>]*>([\s\S]*?)<\/t>/);
      const raw = cell[2]?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value = '';
      if (inline) value = decodeXml(inline[1]);
      else if (shared && raw != null) value = strings[Number(raw)] ?? '';
      else if (raw != null) value = /^-?\d+\.0$/.test(raw) ? raw.slice(0, -2) : raw;
      values[columnIndex(ref[1])] = value;
    }
    return values;
  });
}

function recordsFromSheet(rows) {
  const headerIndex = rows.findIndex((row) => /^(id_flor|id_registro|id_fuente|id_media|id_revision)$/.test(row[0] ?? ''));
  if (headerIndex < 0) return [];
  const headers = rows[headerIndex].map((header) => String(header ?? '').trim());
  return rows.slice(headerIndex + 1).flatMap((row) => {
    const record = {};
    headers.forEach((header, index) => {
      if (!header || PRIVATE_FIELDS.has(header)) return;
      const value = String(row[index] ?? '').trim();
      if (value) record[header] = value;
    });
    return Object.keys(record).length ? [record] : [];
  });
}

function loadArchive() {
  const modified = statSync(DATABASE_PATH).mtimeMs;
  if (archiveCache?.modified === modified) return archiveCache.book;

  const zip = readZip(readFileSync(DATABASE_PATH));
  const strings = sharedStrings(zip.get('xl/sharedStrings.xml').toString('utf8'));
  const relations = new Map([...zip.get('xl/_rels/workbook.xml.rels').toString('utf8').matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)]
    .map((rel) => [rel[1], rel[2].replace(/^\//, '')]));
  const book = {};
  for (const sheet of zip.get('xl/workbook.xml').toString('utf8').matchAll(/<sheet\b[^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const target = relations.get(sheet[2]);
    const path = target?.startsWith('xl/') ? target : `xl/${target}`;
    book[sheet[1]] = recordsFromSheet(sheetRows(zip.get(path).toString('utf8'), strings));
  }
  archiveCache = { modified, book };
  return book;
}

// Hojas de la base biocultural como registros; las usa también el agente de sonido.
export function readArchive() {
  return loadArchive();
}

function linkedTo(record, especie) {
  return [...LINK_FIELDS].some((field) => record[field] === especie);
}

export function dossierFor(especie) {
  const book = loadArchive();
  const flower = (book.Flores ?? []).find((record) => record.id_flor === especie);
  if (!flower) return null;
  const dossier = { Flores: [flower] };
  for (const name of SHEETS.slice(1)) {
    dossier[name] = (book[name] ?? []).filter((record) => linkedTo(record, especie));
  }
  return dossier;
}

// Base de conocimiento de lecturas (Chamovitz, Coccia, Beruete, códice). Se recarga si cambia el archivo.
function loadKnowledge() {
  try {
    const modified = statSync(KNOWLEDGE_PATH).mtimeMs;
    if (knowledgeCache?.modified === modified) return knowledgeCache.data;
    const raw = JSON.parse(readFileSync(KNOWLEDGE_PATH, 'utf8'));
    const data = {
      guia: raw.guia_para_el_agente ?? [],
      fuentes: raw.fuentes ?? {},
      entradas: (raw.entradas ?? []).map(({ id, tipo, etiquetas, texto, referencias }) => ({
        id,
        tipo,
        etiquetas,
        texto,
        fuentes: (referencias ?? []).map(({ fuente_id: fuente, seccion }) => (seccion ? `${fuente} (${seccion})` : fuente)),
      })),
    };
    knowledgeCache = { modified, data };
    return data;
  } catch {
    return { guia: [], fuentes: {}, entradas: [] };
  }
}

const isUrl = (value) => /^https?:\/\//i.test(String(value ?? ''));

// Referencias limpias: nombre y enlace. Solo existen las del expediente y la base de conocimiento.
function referencesFor(dossier, knowledge) {
  const references = new Map();
  for (const source of dossier.Fuentes ?? []) {
    if (!source.id_fuente) continue;
    references.set(source.id_fuente, {
      id: source.id_fuente,
      titulo: source.titulo || source.id_fuente,
      url: isUrl(source.enlace_referencia) ? source.enlace_referencia : '',
    });
  }
  for (const [id, source] of Object.entries(knowledge.fuentes)) {
    references.set(id, {
      id,
      titulo: source.titulo || source.cita || id,
      url: isUrl(source.url) ? source.url : '',
    });
  }
  return references;
}

function especieFromDossier(dossier) {
  const flower = dossier.Flores[0];
  return {
    nombreLocal: flower.nombres_locales || flower.nombre_comun || '',
    nombre: flower.nombre_comun || '',
    nombreCientifico: flower.nombre_cientifico || '',
    familia: flower.familia_botanica || '',
    color: flower.color || '',
    descripcion: flower.descripcion || '',
  };
}

function parseAnswer(text) {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try {
    const data = JSON.parse(cleaned);
    if (typeof data.respuesta === 'string' && data.respuesta.trim()) {
      const ids = Array.isArray(data.fuentes) ? data.fuentes.map(String) : [];
      return { respuesta: data.respuesta.trim(), ids };
    }
  } catch {
    // El modelo a veces responde en prosa; se usa el texto completo.
  }
  return { respuesta: cleaned, ids: [] };
}

async function complete(messages) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error('Falta OPENROUTER_API_KEY. Agrégala en .env y reinicia el servidor.');
  }
  const model = process.env.OPENROUTER_MODEL || DEFAULT_MODEL;
  const body = {
    model,
    temperature: Number(process.env.OPENROUTER_TEMPERATURE) || 0.85,
    messages,
  };
  const request = (payload) => fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'http://localhost:3002',
      'X-Title': 'Floretum',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000),
  });

  let response = await request({ ...body, response_format: { type: 'json_object' } });
  if (response.status === 400) response = await request(body);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error?.message || 'OpenRouter no pudo responder.');
  }
  const text = payload?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('OpenRouter no devolvió texto.');
  return text;
}

export async function askDalia({ especie, pregunta } = {}) {
  const id = String(especie ?? '').trim();
  const key = String(pregunta ?? '').trim();
  if (!id || !key) throw new Error('Faltan la especie y la pregunta.');

  const dossier = dossierFor(id);
  if (!dossier) throw new Error(`El archivo no tiene la especie ${id}.`);

  const knowledge = loadKnowledge();
  const question = QUESTIONS.get(key) ?? key;
  const fieldNote = QUESTIONS.has(key) && key !== 'fuentes'
    ? `El dato duro está en el campo "${key}" de la hoja Flores: dalo con exactitud y, si la base de lecturas ofrece algo que lo enriquezca de verdad, entrétejelo de forma natural.`
    : 'Cuéntales con tu voz qué aporta cada fuente de la ficha de esta especie e incluye todos sus id en "fuentes".';

  const { respuesta, ids } = parseAnswer(await complete([
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        `Alguien visita el ejemplar ${id} y te pregunta: «${question}»`,
        fieldNote,
        'Contesta como Genius Loci, con tu voz, no como una ficha técnica.',
        '',
        `FICHA DEL EJEMPLAR (base biocultural):\n${JSON.stringify(dossier, null, 2)}`,
        '',
        `BASE DE LECTURAS (entradas parafraseadas; "fuentes" de cada entrada son id de la lista de abajo):\n${JSON.stringify(knowledge.entradas)}`,
        '',
        `GUÍA DE USO DE LA BASE DE LECTURAS:\n${knowledge.guia.map((line) => `- ${line}`).join('\n')}`,
      ].join('\n'),
    },
  ]));

  const references = referencesFor(dossier, knowledge);
  // El modelo puede devolver "chamovitz (Percepción de la luz)"; solo importa el id.
  const requested = ids.map((value) => value.split(/[\s(]/)[0]);
  const fuentes = [...new Set(requested)].flatMap((ref) => (references.has(ref) ? [references.get(ref)] : []));

  return { respuesta, fuentes, especie: especieFromDossier(dossier) };
}
