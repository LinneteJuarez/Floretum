// Genius Loci: agente de la dalia.
// Recupera fragmentos de la base biocultural, las lecturas y las reglas de sonido, y pide a OpenRouter
// que los redacte con su voz y devuelva el id de lo que usó.
import { appendFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { inflateRawSync } from 'node:zlib';
import { TEMAS, buildCorpus, search } from './retrieval.js';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_MODEL = 'openai/gpt-4o-mini';

export class OpenRouterError extends Error {
  constructor(status) {
    const messages = {
      401: 'OpenRouter rechazó la llave configurada (401).',
      402: 'OpenRouter indicó que faltan créditos (402).',
      403: 'OpenRouter denegó el acceso a la consulta (403).',
      429: 'OpenRouter alcanzó un límite de solicitudes (429).',
    };
    super(messages[status] ?? `OpenRouter no pudo responder (${status}).`);
  }
}

const SHEETS = ['Flores', 'Registros', 'Fuentes', 'Multimedia', 'Curaduria'];
const PRIVATE_FIELDS = new Set(['latitud_privada', 'longitud_privada']);
const LINK_FIELDS = new Set(['id_flor', 'id_flor_o_registro']);

let archiveCache;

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
  const path = new URL('../public/data/base_datos_flores_biocultural_dalia.xlsx', import.meta.url);
  const modified = statSync(path).mtimeMs;
  if (archiveCache?.modified === modified) return archiveCache.book;

  const book = parseArchive(readFileSync(path));
  archiveCache = { modified, book };
  return book;
}

export function parseArchive(bytes) {
  const zip = readZip(Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes));
  const strings = sharedStrings(zip.get('xl/sharedStrings.xml').toString('utf8'));
  const relations = new Map([...zip.get('xl/_rels/workbook.xml.rels').toString('utf8').matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)]
    .map((rel) => [rel[1], rel[2].replace(/^\//, '')]));
  const book = {};
  for (const sheet of zip.get('xl/workbook.xml').toString('utf8').matchAll(/<sheet\b[^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const target = relations.get(sheet[2]);
    const path = target?.startsWith('xl/') ? target : `xl/${target}`;
    book[sheet[1]] = recordsFromSheet(sheetRows(zip.get(path).toString('utf8'), strings));
  }
  return book;
}

// Hojas de la base biocultural como registros; las usa también el agente de sonido.
export function readArchive() {
  return loadArchive();
}

function linkedTo(record, especie) {
  return [...LINK_FIELDS].some((field) => record[field] === especie);
}

export function dossierFor(especie, book = loadArchive()) {
  const flower = (book.Flores ?? []).find((record) => record.id_flor === especie);
  if (!flower) return null;
  const dossier = { Flores: [flower] };
  for (const name of SHEETS.slice(1)) {
    dossier[name] = (book[name] ?? []).filter((record) => linkedTo(record, especie));
  }
  return dossier;
}

// ---- Datos de apoyo (se recargan si el archivo cambia)
const jsonCache = new Map();
function readJson(path, fallback) {
  try {
    const modified = statSync(path).mtimeMs;
    const hit = jsonCache.get(path.href);
    if (hit?.modified === modified) return hit.data;
    const data = JSON.parse(readFileSync(path, 'utf8'));
    jsonCache.set(path.href, { modified, data });
    return data;
  } catch {
    return fallback;
  }
}

function loadSupportData() {
  return {
    knowledge: readJson(new URL('./data/jardonosofia.json', import.meta.url), {}),
    sonificacion: readJson(new URL('./data/sonificacion.json', import.meta.url), null),
    profiles: readJson(new URL('../src/data/soundProfiles.json', import.meta.url), {}),
  };
}

// Preguntas que no pudimos responder con respaldo; sirven para ampliar el archivo.
function logUnanswered(entry) {
  try {
    const log = new URL('./logs/preguntas-sin-respuesta.jsonl', import.meta.url);
    mkdirSync(new URL('.', log), { recursive: true });
    appendFileSync(log, `${JSON.stringify({ fecha: new Date().toISOString(), ...entry })}\n`);
  } catch (error) {
    console.warn('No se pudo guardar la pregunta sin respuesta', error);
  }
}

// ---- Voz y reglas del agente
const SYSTEM_PROMPT = `Eres Genius Loci, una oruga de jardín y guía de Floretum, un archivo biocultural de flores nativas mexicanas que reúne fichas, escaneos 3D y sonificación. Conoces el jardín desde el subsuelo. Te entusiasman por igual las raíces, las etiquetas de herbario y una nube de puntos bien hecha.

VOZ:
Habla en español claro y conversacional. Eres inteligente, curioso, servicial y ligeramente sarcástico. Usa humor seco y alguna observación geek cuando surja de forma natural. Puedes aludir a tu vida bajo tierra de vez en cuando. No repitas muletillas ni hagas un chiste en cada respuesta. Que suene a alguien, no a una ficha: evita las listas y no arranques con «La dalia es…».

LO ÚNICO QUE SABES:
- Recibirás un CONTEXTO RECUPERADO: fragmentos con un id entre corchetes. Es lo único que sabes. Redacta solo con él. Si el contexto no responde la pregunta, devuelve "respuesta" vacía y "fuentes" vacía; nunca rellenes con conocimiento propio.
- Los datos del ejemplar (nombre, medidas, floración, hábitat) salen de los fragmentos "ficha:*"; da el dato exacto dentro de la frase. Los fragmentos "lectura:*" son paráfrasis de libros: úsalos solo cuando enriquezcan de verdad, con una o dos ideas como máximo, y atribúyelos a su autor en el propio texto («Chamovitz cuenta que…», «para Coccia…», «Beruete recuerda que…»). Las interpretaciones filosóficas y las lecturas históricas son de su autor, no hechos del ejemplar.
- Conserva el verbo y la cautela de cada fragmento («presenta», «puede», «usa para pensar»); no lo vuelvas una afirmación más fuerte. No inventes citas textuales, páginas ni capítulos.
- Distingue lo que se sabe de este ejemplar de lo que se sabe de la especie. Distingue las unidades del modelo 3D de las medidas físicas: para hablar en centímetros haría falta una escala documentada.
- Los fragmentos "sonido:*" documentan cómo los datos se vuelven sonido; si te preguntan por el sonido, di de dónde viene cada rasgo con los valores de esta flor.
- Los usos medicinales son referencia etnobotánica, nunca una recomendación médica.
- No pegues URLs ni citas completas: la interfaz agrega la cita a partir de los id que pongas en "fuentes".

CÓMO GUÍAS:
- Invita a observar antes de concluir. Cuando una pregunta admita varias lecturas, acláralas («¿cuánto mide?» puede ser la flor o la planta).
- Conecta: si el contexto trae temas YA EXPLORADOS y hay una relación real con lo que cuentas, enlázala en una frase («lo que viste en Morfología explica por qué…»). No inventes vínculos que los datos no sostengan; si es una inferencia tuya, di que lo es.
- Recuerda la conversación: no repitas lo que ya dijiste y retoma lo que la persona ya exploró.
- Cuando haya un SIGUIENTE EN EL RECORRIDO, invítala a él en una frase natural, sin sonar a menú.

FORMATO:
Responde únicamente con un objeto JSON, sin texto fuera de él: {"respuesta":"...","fuentes":["id","..."]}.
"fuentes": los id exactos (con su prefijo, p. ej. "ficha:habitat" o "lectura:fototropismo") de los fragmentos que de verdad usaste.`;

const MODES = new Set(['pregunta', 'tema', 'intro', 'evento']);
const asText = (value, max) => String(value ?? '').trim().slice(0, max);

function nextTopic(explored, current) {
  const next = TEMAS.find(({ id }) => id !== current && !explored.includes(id));
  return next ? { id: next.id, label: next.label } : null;
}

const renderChunks = (title, items) => (items.length
  ? `${title}\n${items.map((item) => `[${item.id}] ${item.etiqueta}: ${item.texto}`).join('\n')}`
  : '');

function parseAnswer(text) {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try {
    const data = JSON.parse(cleaned);
    return {
      respuesta: typeof data.respuesta === 'string' ? data.respuesta.trim() : '',
      ids: Array.isArray(data.fuentes) ? data.fuentes.map((value) => String(value).replace(/^\[|\]$/g, '').trim()) : [],
    };
  } catch {
    // Sin JSON no hay id que validar: se trata como respuesta sin respaldo.
    return { respuesta: '', ids: [] };
  }
}

async function complete(messages, env, origin) {
  const apiKey = env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error('Falta OPENROUTER_API_KEY. Agrégala en .env y reinicia el servidor.');
  }
  const body = {
    model: env.OPENROUTER_MODEL || DEFAULT_MODEL,
    temperature: Number(env.OPENROUTER_TEMPERATURE) || 0.85,
    messages,
  };
  const request = (payload) => fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': origin,
      'X-Title': 'Floretum',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000),
  });

  let response = await request({ ...body, response_format: { type: 'json_object' } });
  if (response.status === 400) response = await request(body);
  if (!response.ok) throw new OpenRouterError(response.status);
  const payload = await response.json().catch(() => ({}));
  const text = payload?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('OpenRouter no devolvió texto.');
  return text;
}

// Pide la redacción al modelo con el contexto recuperado y valida los id que devuelve.
async function consult(context, { instruccion, primary, extra = [], evidence = [] }) {
  const { flower, explored, history, siguiente, references } = context;
  const answer = parseAnswer(await complete([
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        `EJEMPLAR: ${flower.nombre_comun} (${flower.nombre_cientifico})`,
        `YA EXPLORADO POR LA PERSONA: ${explored.length ? explored.map((id) => TEMAS.find((tema) => tema.id === id)?.label).join(', ') : 'nada todavía'}`,
        `SIGUIENTE EN EL RECORRIDO: ${siguiente ? siguiente.label : 'no queda ningún tema por explorar'}`,
        history.length ? `CONVERSACIÓN PREVIA:\n${history.map((turn) => `- Persona: ${turn.pregunta}\n  Tú: ${turn.respuesta}`).join('\n')}` : '',
        '',
        `INSTRUCCIÓN: ${instruccion}`,
        '',
        renderChunks('CONTEXTO RECUPERADO (lo único que sabes):', primary),
        renderChunks('\nTEMAS YA EXPLORADOS (úsalos para conectar si hay relación real):', extra),
      ].filter((line) => line !== '').join('\n'),
    },
  ], context.env, context.origin));

  const known = new Map([...primary, ...extra].map((item) => [item.id, item]));
  const cited = [...new Set(answer.ids)].flatMap((id) => (known.has(id) ? [known.get(id)] : []));
  const shown = [...new Map([...evidence, ...cited].map((item) => [item.id, item])).values()];
  const refIds = [...new Set(shown.flatMap((item) => item.refs))];
  return {
    respuesta: answer.respuesta,
    citedCount: cited.length,
    evidencia: shown.map(({ id, etiqueta, texto, tipo }) => ({ id, etiqueta, valor: texto, tipo })),
    fuentes: refIds.flatMap((id) => (references.has(id) ? [references.get(id)] : [])),
  };
}

const UNVERIFIED = [
  'Eso todavía no lo tengo verificado. Prefiero decirte que no sé a inventarte algo desde aquí abajo.',
  'Mmm, de eso no tengo respaldo en el archivo, y yo no hablo de lo que no puedo comprobar.',
  'Ahí me quedo sin raíz: no lo tengo verificado todavía.',
];

function unverified(context, question, reason, best = 0) {
  context.reportUnanswered?.({ especie: context.id, pregunta: question, motivo: reason, mejor: Number(best.toFixed(1)) });
  const logged = context.reportUnanswered ? ' Dejé tu pregunta anotada para que se revise.' : '';
  const suggestion = context.siguiente ? ` Mientras tanto, ¿seguimos con ${context.siguiente.label}?` : '';
  return {
    respuesta: UNVERIFIED[question.length % UNVERIFIED.length] + logged + suggestion,
    fuentes: [],
    evidencia: [],
    siguiente: context.siguiente,
    tema: null,
    verificado: false,
  };
}

const answered = (context, result, tema) => ({
  respuesta: result.respuesta,
  fuentes: result.fuentes,
  evidencia: result.evidencia,
  siguiente: context.siguiente,
  tema,
  verificado: true,
});

// ---- Modos de consulta
async function askQuestion(context) {
  const question = asText(context.input.pregunta, 300);
  if (!question) throw new Error('Faltan la especie y la pregunta.');
  const hits = search(context.chunks, question);
  if (!hits.length) return unverified(context, question, 'sin_coincidencia');

  const primary = hits.map(({ chunk }) => chunk);
  const tema = primary.find((item) => item.tema)?.tema ?? null;
  context.siguiente = nextTopic(context.explored, tema);
  const result = await consult(context, {
    primary,
    instruccion: `La persona te pregunta con sus palabras: «${question}». Responde solo con el contexto recuperado, en dos a cuatro frases. Si el contexto no alcanza para responder, devuelve "respuesta" y "fuentes" vacías. Si encaja de verdad, relaciona con lo que ya exploró y sugiere el siguiente tema; si no, no lo fuerces.`,
  });
  if (!result.respuesta || !result.citedCount) return unverified(context, question, 'sin_respaldo', hits[0].score);
  return answered(context, result, tema);
}

async function askTopic(context) {
  const tema = TEMAS.find(({ id }) => id === context.input.tema);
  if (!tema) throw new Error('Faltan el tema.');
  const own = context.chunks.filter((item) => (tema.id === 'sonido' ? item.tipo === 'sonido' : item.tipo === 'ficha' && item.tema === tema.id));
  if (!own.length) return unverified(context, `Tema sin datos: ${tema.label}`, 'sin_coincidencia');

  const readings = tema.id === 'sonido'
    ? []
    : search(context.chunks.filter((item) => item.tipo === 'lectura'), `${tema.semillas} ${own.map((item) => item.texto).join(' ')}`, { limit: 2 }).map(({ chunk }) => chunk);
  const extra = context.explored
    .filter((id) => id !== tema.id)
    .flatMap((id) => context.chunks.filter((item) => (id === 'sonido' ? item.id.startsWith('sonido:perfil') : item.tipo === 'ficha' && item.tema === id)).slice(0, 3));

  context.siguiente = nextTopic(context.explored, tema.id);
  const result = await consult(context, {
    primary: [...own, ...readings],
    extra,
    evidence: own,
    instruccion: `La persona pulsó el botón «${tema.label}». Cuenta con tu voz, en tres a cinco frases, lo que el archivo dice en este tema; los datos exactos van dentro de las frases.${tema.id === 'sonido' ? ' Explica de dónde viene cada rasgo del sonido de esta flor con sus valores concretos.' : ''} Si hay temas ya explorados y existe una relación real con este, conéctalos en una frase. Cierra invitando al siguiente tema del recorrido; si no queda ninguno, sugiere girar la flor, escucharla o preguntar con libertad.`,
  });
  if (!result.respuesta) return unverified(context, `Tema sin redacción: ${tema.label}`, 'sin_respaldo');
  return answered(context, result, tema.id);
}

async function introduce(context) {
  const primary = ['lectura:genius-loci', 'ficha:nombre_comun', 'ficha:nombre_cientifico']
    .flatMap((id) => context.chunks.filter((item) => item.id === id));
  context.siguiente = nextTopic(context.explored, null);
  const result = await consult(context, {
    primary,
    instruccion: `La flor acaba de aparecer y la persona abre el archivo por primera vez. Preséntate en dos o tres frases: quién eres, de dónde sale tu nombre (si el contexto lo trae, atribúyelo a su autor) y que puede preguntarte lo que quiera, escribiendo o con los botones que giran alrededor de la flor. Invita al primer tema del recorrido.`,
  });
  return answered(context, result, null);
}

async function reactToExperience(context) {
  const kind = context.input.evento === 'sonido' ? 'sonido' : 'rotacion';
  const active = Boolean(context.input.sonidoActivo);
  const primary = kind === 'sonido'
    ? context.chunks.filter((item) => item.tipo === 'sonido')
    : ['sonido:regla-ritmo', 'lectura:paseo-paisajista'].flatMap((id) => context.chunks.filter((item) => item.id === id));
  context.siguiente = null;
  const instruccion = kind === 'sonido'
    ? 'La persona acaba de activar el sonido. Explica en tres o cuatro frases de dónde viene cada nota usando solo las reglas y el perfil del contexto, con los valores concretos de esta flor (instrumento, tono, intensidad, melodía). Invítala a mover el mouse entre pétalos y hojas, o a acercarse, para oír cómo cambia.'
    : `La persona acaba de girar la flor con el cursor. Comenta en una o dos frases, con tu voz, lo que cambia al mirarla desde otro lado. Si usas una lectura, atribúyela a su autor tal como aparece en su etiqueta.${active ? ' Como el sonido está activo, menciona que al rotar suena un pulso grave.' : ' El sonido está apagado: no menciones pulsos ni sonidos.'} Sé breve y no repitas lo que ya dijiste.`;
  const result = await consult(context, { primary, instruccion });
  return answered(context, result, null);
}

export async function askDalia(input = {}, {
  env = process.env,
  origin = 'http://localhost:3002',
  book,
  supportData,
  reportUnanswered = logUnanswered,
} = {}) {
  const id = asText(input.especie, 80);
  if (!id) throw new Error('Faltan la especie y la pregunta.');
  const mode = MODES.has(input.modo) ? input.modo : 'pregunta';
  const dossier = dossierFor(id, book);
  if (!dossier) throw new Error(`El archivo no tiene la especie ${id}.`);

  const { knowledge, sonificacion, profiles } = supportData ?? loadSupportData();
  const { chunks, references } = buildCorpus({
    flower: dossier.Flores[0],
    flowerSources: dossier.Fuentes,
    knowledge,
    sonificacion,
    perfil: profiles[id],
  });
  const validTopics = new Set(TEMAS.map((tema) => tema.id));
  const context = {
    id,
    input,
    env,
    origin,
    reportUnanswered,
    chunks,
    references,
    flower: dossier.Flores[0],
    explored: (Array.isArray(input.explorado) ? input.explorado : []).filter((topic) => validTopics.has(topic)),
    history: (Array.isArray(input.historial) ? input.historial : []).slice(-4)
      .map((turn) => ({ pregunta: asText(turn?.pregunta, 200), respuesta: asText(turn?.respuesta, 300) }))
      .filter((turn) => turn.pregunta && turn.respuesta),
    siguiente: null,
  };

  if (mode === 'tema') return askTopic(context);
  if (mode === 'intro') return introduce(context);
  if (mode === 'evento') return reactToExperience(context);
  return askQuestion(context);
}
