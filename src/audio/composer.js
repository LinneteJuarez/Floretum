// Convierte el perfil sonoro de una flor en notas. No toca el audio: solo calcula.
export const LOOP_SECONDS = 16;
const SECTORS = 32;

export function scaleNote(sound, degree) {
  const length = sound.escala.length;
  const octave = Math.floor(degree / length);
  return sound.raiz + 12 * octave + sound.escala[((degree % length) + length) % length];
}

// Melodía general (la floración): contorno de los pétalos, de principio a fin del ciclo.
// Radio de la nube -> grado de la escala; concentración de puntos -> fuerza; ángulo -> paneo.
export function composeMelody(profile) {
  const { sonido, contorno } = profile;
  const notes = sonido.notasPorCiclo;
  const step = LOOP_SECONDS / notes;
  const topDegree = sonido.escala.length * 2 - 1;
  const events = [];
  for (let index = 0; index < notes; index += 1) {
    const from = Math.floor((index * SECTORS) / notes);
    const to = Math.max(from + 1, Math.floor(((index + 1) * SECTORS) / notes));
    const group = contorno.slice(from, to);
    const radius = group.reduce((sum, sector) => sum + sector.radio, 0) / group.length;
    const density = group.reduce((sum, sector) => sum + sector.densidad, 0) / group.length;
    if (density < 0.08) continue;
    const pan = group.reduce((sum, sector) => sum + sector.pan, 0) / group.length;
    const base = {
      time: index * step,
      midi: scaleNote(sonido, Math.round(radius * topDegree)),
      duration: Math.min(2.6, step * 1.4),
      velocity: sonido.velocidad * (0.55 + 0.45 * density),
      pan,
    };
    events.push({ ...base, voice: 'main' });
    if (sonido.instrumentoSecundario && index % 2 === 1) {
      events.push({ ...base, voice: 'second', velocity: base.velocity * sonido.mezclaSecundaria });
    }
  }
  return events;
}

// Armonía: tallo, hojas y pétalos suenan por turnos (de abajo hacia arriba), nunca juntos.
export function composeHarmony(profile) {
  const { sonido } = profile;
  const section = LOOP_SECONDS / 3;
  const chord = (count, offset = 0) => Array.from({ length: count }, (_, i) => offset + 2 * i);
  const layers = [
    { part: 'tallo', degrees: [-5, -3], gap: section / 2, duration: section * 0.9, velocity: 0.5 },
    { part: 'hoja', degrees: chord(sonido.acorde + 1), gap: section / (sonido.acorde + 1), duration: 1.6, velocity: 0.42 },
    { part: 'petalo', degrees: chord(sonido.acorde * 2, 5), gap: section / (sonido.acorde * 2), duration: 0.9, velocity: 0.38 },
  ];
  return layers.flatMap((layer, index) => layer.degrees.map((degree, noteIndex) => ({
    time: index * section + noteIndex * layer.gap + 0.05,
    midi: scaleNote(sonido, degree),
    duration: layer.duration,
    velocity: sonido.velocidad * layer.velocity,
    pan: layer.part === 'hoja' ? (noteIndex % 2 ? 0.35 : -0.35) : 0,
    voice: layer.part === 'hoja' && sonido.instrumentoSecundario ? 'second' : 'main',
    part: layer.part,
  })));
}

// Nota que suena al pasar el cursor por una parte de la flor.
export function hoverNote(sound, part, counter) {
  if (part === 'tallo') return scaleNote(sound, [-5, -3, -5, -2][counter % 4]);
  if (part === 'hoja') return scaleNote(sound, [0, 2, 4, 2][counter % 4]);
  return scaleNote(sound, 5 + 2 * (counter % sound.acorde));
}

export const HOVER_LEVEL = { tallo: 0.75, hoja: 0.6, petalo: 0.8 };
