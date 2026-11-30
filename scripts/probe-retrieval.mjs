// Prueba la búsqueda de Genius Loci sin llamar al modelo.
//   node scripts/probe-retrieval.mjs "¿cuánto mide?" "¿para qué sirve?"
import { readFileSync } from 'node:fs';
import { dossierFor } from '../server/geniusLoci.js';
import { buildCorpus, search } from '../server/retrieval.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const raw = read('../server/data/jardonosofia.json');
const dossier = dossierFor('FLOR-DALIA-001');
const { chunks } = buildCorpus({
  flower: dossier.Flores[0],
  flowerSources: dossier.Fuentes,
  knowledge: { fuentes: raw.fuentes, entradas: raw.entradas },
  sonificacion: read('../server/data/sonificacion.json'),
  perfil: read('../src/data/soundProfiles.json')['FLOR-DALIA-001'],
});

console.log(`${chunks.length} fragmentos`);
for (const question of process.argv.slice(2)) {
  const hits = search(chunks, question);
  console.log(`\n${question}`);
  if (!hits.length) console.log('  (sin coincidencia)');
  for (const { chunk, score } of hits) console.log(`  ${score.toFixed(1).padStart(5)}  ${chunk.id}`);
}
