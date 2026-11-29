import * as Tone from 'tone';

// Muestras en public/audio/instrumentos/<instrumento>/<nota>.mp3 (ver CREDITOS.md).
const SAMPLES = {
  piano: { notes: ['A1', 'A2', 'C3', 'A3', 'C4', 'A4', 'C5', 'A5'], attack: 0, release: 1.6 },
  flauta: { notes: ['C4', 'E4', 'A4', 'C5', 'E5', 'A5', 'C6'], attack: 0.05, release: 1.2 },
  arpa: { notes: ['C3', 'G3', 'D4', 'A4', 'E5', 'B5', 'F6'], attack: 0, release: 2.2 },
  guitarra: { notes: ['A2', 'C3', 'E3', 'A3', 'C4', 'E4', 'A4', 'D5'], attack: 0, release: 1.4 },
};

export function loadInstrument(name, signal) {
  const spec = SAMPLES[name];
  if (!spec) return Promise.reject(new Error(`Instrumento desconocido: ${name}`));
  return new Promise((resolve, reject) => {
    const sampler = new Tone.Sampler({
      urls: Object.fromEntries(spec.notes.map((note) => [note, `${note}.mp3`])),
      baseUrl: new URL(`${import.meta.env.BASE_URL}audio/instrumentos/${name}/`, document.baseURI).href,
      attack: spec.attack,
      release: spec.release,
      onload: () => (signal.aborted ? sampler.dispose() : resolve(sampler)),
      onerror: (error) => {
        sampler.dispose();
        reject(new Error(`No se pudo cargar el instrumento ${name}.`, { cause: error }));
      },
    });
    signal.addEventListener('abort', () => {
      sampler.dispose();
      reject(new DOMException('Carga cancelada', 'AbortError'));
    }, { once: true });
  });
}
