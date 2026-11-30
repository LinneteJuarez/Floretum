// Recuperación para Genius Loci: convierte la ficha, las lecturas y las reglas de sonido en
// fragmentos con id, y los busca por palabras clave. El modelo solo ve lo que esta capa recupera.

export const TEMAS = [
  {
    id: 'identidad',
    label: 'Identidad',
    campos: ['nombre_comun', 'nombre_cientifico', 'familia_botanica', 'nombres_locales', 'estado_taxonomico', 'notas'],
    semillas: 'lugar espíritu genius loci nombre náhuatl códice medicina',
  },
  {
    id: 'morfologia',
    label: 'Morfología',
    campos: ['descripcion', 'forma', 'tamano_aprox', 'color'],
    semillas: 'hoja raíz flor luz aire fotosíntesis atmósfera',
  },
  {
    id: 'habitat',
    label: 'Hábitat',
    campos: ['epoca_floracion', 'habitat', 'altitud_aprox'],
    semillas: 'floración fotoperiodo frío suelo agua jardín paisaje',
  },
  {
    id: 'ecologia',
    label: 'Ecología',
    campos: ['polinizadores', 'usos_ecologicos', 'estado_conservacion'],
    semillas: 'flores atracción reproducción mixtura entorno insectos defensa',
  },
  { id: 'sonido', label: 'Sonido y escaneo', campos: [], semillas: 'sonido música vibración' },
];

// claves: palabras con las que alguien pregunta por ese dato. apoyo: qué fuente de la hoja Fuentes lo respalda.
const CAMPOS = {
  nombre_comun: { etiqueta: 'Nombre común', claves: 'nombre comun llama llaman conoce se llama', apoyo: /nombres comunes/ },
  nombre_cientifico: { etiqueta: 'Nombre científico', claves: 'nombre cientifico latin taxonomia especie binomio', apoyo: /nombre cientifico/ },
  familia_botanica: { etiqueta: 'Familia botánica', claves: 'familia botanica pertenece asteraceae compuestas parentesco', apoyo: /familia/ },
  nombres_locales: { etiqueta: 'Nombres locales', claves: 'nombres locales otros nombres xicamaxochitl santa catarina llaman tambien', apoyo: /nombres comunes/ },
  estado_taxonomico: { etiqueta: 'Estado taxonómico', claves: 'confirmada taxonomico taxonomia identificada seguro confirmado', apoyo: /taxonomic/ },
  notas: { etiqueta: 'Nota de la ficha', claves: 'nota advertencia limite alcance variedad cultivar determinacion campo prototipo', apoyo: null },
  descripcion: { etiqueta: 'Descripción', claves: 'como es descripcion aspecto planta tallo tallos hojas raiz raices cabezuela herbacea perenne', apoyo: /descripcion/ },
  forma: { etiqueta: 'Forma', claves: 'forma cabezuela radiada simple doble petalos', apoyo: /descripcion/ },
  tamano_aprox: { etiqueta: 'Tamaño aproximado', claves: 'mide medida medidas tamano altura alto alta diametro grande centimetros metros', apoyo: /altura|tamano/ },
  color: { etiqueta: 'Color', claves: 'color colores tono pigmento blanco amarillo rosa rojo naranja violeta morado', apoyo: /descripcion|color/ },
  epoca_floracion: { etiqueta: 'Época de floración', claves: 'florece floracion florecer epoca cuando mes meses temporada estacion', apoyo: /floracion/ },
  habitat: { etiqueta: 'Hábitat', claves: 'donde crece habitat vive ecosistema bosque clima suelo', apoyo: /habitat|vegetacion|distribucion/ },
  altitud_aprox: { etiqueta: 'Altitud aproximada', claves: 'altitud altura nivel del mar elevacion monte montana', apoyo: /elevacion|altitud/ },
  polinizadores: { etiqueta: 'Polinizadores', claves: 'polinizadores abejas insectos nectar polen visitan atrae', apoyo: /nectar|polen|polinizador/ },
  usos_ecologicos: { etiqueta: 'Usos ecológicos', claves: 'usos ecologicos ornamental uso sirve para medicinal etnobotanico raices tuberosas', apoyo: /ornamental|uso|nectar/ },
  estado_conservacion: { etiqueta: 'Estado de conservación', claves: 'conservacion amenaza peligro extincion protegida nom-059 iucn riesgo', apoyo: /conservacion/ },
};

const STOP = new Set(('de la que el en y a los se del las un por con no una su para es al lo como mas pero sus le ya o este si porque esta entre muy sin sobre '
  + 'tambien me hasta hay desde todo nos durante todos uno les ni contra otros ese eso ante ellos e esto mi antes algunos unos yo otro otras otra tanto esa estos '
  + 'mucho quienes nada muchos cual cuales poco ella estar estas algunas algo tu te ti tus mis puede pueden tiene tienen dime cuentame hablame favor quiero saber '
  + 'sabes ser son fue era eres soy dalia dalias flor planta genius loci').split(' '));

export const norm = (text) => String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function stems(text) {
  return norm(text)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3 && !STOP.has(word))
    .map((word) => (word.length > 5 ? word.slice(0, 5) : word));
}

const isUrl = (value) => /^https?:\/\//i.test(String(value ?? ''));

function apa(source) {
  const parts = [source.autor_institucion, source.ano ? `(${source.ano})` : '', source.titulo ? `${source.titulo}.` : '', source.pagina_seccion ? `${source.pagina_seccion}.` : ''];
  return parts.filter(Boolean).join(' ').replace(/\.\s*\./g, '.');
}

function chunk(base) {
  return {
    ...base,
    refs: base.refs ?? [],
    index: {
      claves: new Set(stems(base.claves ?? '')),
      etiqueta: new Set(stems(base.etiqueta ?? '')),
      texto: new Set(stems(base.texto ?? '')),
    },
  };
}

// Fragmentos y referencias de una flor. Las referencias salen de la hoja Fuentes y del JSON de lecturas.
export function buildCorpus({ flower, flowerSources = [], knowledge, sonificacion, perfil }) {
  const references = new Map();
  for (const source of flowerSources) {
    if (!source.id_fuente) continue;
    references.set(source.id_fuente, {
      id: source.id_fuente,
      titulo: source.titulo || source.id_fuente,
      url: isUrl(source.enlace_referencia) ? source.enlace_referencia : '',
      cita: apa(source),
    });
  }
  for (const [id, source] of Object.entries(knowledge.fuentes ?? {})) {
    references.set(id, { id, titulo: source.titulo || source.cita || id, url: isUrl(source.url) ? source.url : '', cita: source.cita || '' });
  }
  if (sonificacion?.fuente) {
    references.set(sonificacion.fuente.id, { id: sonificacion.fuente.id, titulo: sonificacion.fuente.titulo, url: '', cita: sonificacion.fuente.cita });
  }

  const chunks = [];
  const topicOf = (field) => TEMAS.find((tema) => tema.campos.includes(field))?.id ?? null;

  for (const [field, meta] of Object.entries(CAMPOS)) {
    const value = field === 'estado_taxonomico' && flower.estado_taxonomico
      ? `${flower.estado_taxonomico}${flower.especie_confirmada ? `; especie confirmada: ${flower.especie_confirmada}` : ''}`
      : flower[field];
    if (!value) continue;
    const supporting = meta.apoyo
      ? flowerSources.filter((source) => meta.apoyo.test(norm(source.notas))).map((source) => source.id_fuente)
      : [];
    chunks.push(chunk({
      id: `ficha:${field}`,
      tipo: 'ficha',
      tema: topicOf(field),
      etiqueta: meta.etiqueta,
      texto: String(value),
      claves: meta.claves,
      refs: (supporting.length ? supporting : flowerSources.map((source) => source.id_fuente)).filter((id) => references.has(id)),
    }));
  }

  if (flowerSources.length) {
    chunks.push(chunk({
      id: 'ficha:fuentes',
      tipo: 'fuentes',
      tema: null,
      etiqueta: 'Fuentes de la ficha',
      texto: flowerSources.map((source) => `${source.titulo} (${source.autor_institucion}, ${source.ano}). ${source.notas ?? ''}${source.restricciones_uso ? ` Restricción de uso: ${source.restricciones_uso}.` : ''}`).join(' | '),
      claves: 'fuente fuentes referencias bibliografia cita respaldo confiable medicinal remedio salud curar enfermedad receta restriccion',
      refs: flowerSources.map((source) => source.id_fuente).filter((id) => references.has(id)),
    }));
  }

  for (const entry of knowledge.entradas ?? []) {
    const refs = (entry.referencias ?? []).map((ref) => ref.fuente_id).filter((id) => references.has(id));
    const cites = (entry.referencias ?? []).map((ref) => {
      const source = references.get(ref.fuente_id);
      if (!source) return '';
      const author = source.cita.split(/[,(]/)[0].trim();
      return `${author ? `${author} — ` : ''}${source.titulo}${ref.seccion ? `, ${ref.seccion}` : ''}`;
    }).filter(Boolean).join('; ');
    chunks.push(chunk({
      id: `lectura:${entry.id}`,
      tipo: 'lectura',
      tema: null,
      etiqueta: `Lectura · ${cites || entry.id}`,
      texto: entry.texto,
      claves: [entry.tipo, ...(entry.etiquetas ?? [])].join(' ').replaceAll('_', ' '),
      refs,
    }));
  }

  for (const rule of sonificacion?.reglas ?? []) {
    chunks.push(chunk({
      id: `sonido:regla-${rule.id}`,
      tipo: 'sonido',
      tema: 'sonido',
      etiqueta: 'Regla de sonificación',
      texto: rule.texto,
      claves: `sonido sonar suena nota notas musica ${(rule.etiquetas ?? []).join(' ')}`,
      refs: sonificacion.fuente ? [sonificacion.fuente.id] : [],
    }));
  }
  (perfil?.explicacion ?? []).forEach((line, index) => {
    chunks.push(chunk({
      id: `sonido:perfil-${index + 1}`,
      tipo: 'sonido',
      tema: 'sonido',
      etiqueta: 'Así suena esta flor',
      texto: line,
      claves: 'sonido sonar suena nota notas musica perfil esta flor instrumento',
      refs: sonificacion?.fuente ? [sonificacion.fuente.id] : [],
    }));
  });

  return { chunks, references };
}

// Búsqueda por palabras clave: cada término pesa por su rareza (idf) y según dónde aparece
// (claves 3, etiqueta 2, texto 1). Exige una coincidencia en claves/etiqueta o dos en el texto.
export function search(chunks, query, { limit = 5, minScore = 2.5 } = {}) {
  const terms = [...new Set(stems(query))];
  if (!terms.length || !chunks.length) return [];
  const idf = new Map(terms.map((term) => {
    const frequency = chunks.filter(({ index }) => index.claves.has(term) || index.etiqueta.has(term) || index.texto.has(term)).length;
    return [term, Math.log(1 + chunks.length / (1 + frequency))];
  }));

  const scored = chunks.map((item) => {
    let score = 0;
    let textHits = 0;
    let strongHit = false;
    for (const term of terms) {
      const { claves, etiqueta, texto } = item.index;
      const weight = (claves.has(term) ? 3 : 0) + (etiqueta.has(term) ? 2 : 0) + (texto.has(term) ? 1 : 0);
      if (!weight) continue;
      score += weight * idf.get(term);
      if (claves.has(term) || etiqueta.has(term)) strongHit = true;
      else textHits += 1;
    }
    return { chunk: item, score, valid: strongHit || textHits >= 2 };
  });

  const ranked = scored.filter(({ score, valid }) => valid && score >= minScore).sort((a, b) => b.score - a.score);
  if (!ranked.length) return [];
  return ranked.filter(({ score }) => score >= ranked[0].score * 0.4).slice(0, limit);
}
