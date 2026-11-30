import { useCallback, useMemo, useRef, useState } from 'react';

export const TOPICS = [
  { id: 'identidad', label: 'Identidad' },
  { id: 'morfologia', label: 'Morfología' },
  { id: 'habitat', label: 'Hábitat' },
  { id: 'ecologia', label: 'Ecología' },
  { id: 'sonido', label: 'Sonido y escaneo' },
];

const PROACTIVE_COOLDOWN_MS = 30_000;

async function post(body) {
  const response = await fetch('/api/genius-loci', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.error) {
    throw new Error(data?.error || `No se pudo consultar el archivo (HTTP ${response.status}).`);
  }
  return data;
}

const exploredOf = (thread) => [...new Set(thread.flatMap((turn) => (
  turn.tema && !turn.pending && !turn.error && turn.verificado !== false ? [turn.tema] : []
)))];

// Conversación con Genius Loci: preguntas, temas del anillo, presentación y comentarios sobre la experiencia.
// La memoria de la sesión (qué se exploró y los últimos turnos) viaja en cada consulta.
export function useGeniusLoci(specimen) {
  const [thread, setThread] = useState([]);
  const live = useRef({ thread, introduced: false, seen: new Set(), lastProactive: 0 });
  live.current.thread = thread;

  const explored = useMemo(() => exploredOf(thread), [thread]);
  const busy = thread.some((turn) => turn.pending);

  const send = useCallback(async (turn, payload) => {
    const id = crypto.randomUUID();
    const current = live.current.thread;
    const memory = {
      explorado: exploredOf(current),
      historial: current
        .filter((item) => item.etiqueta && item.respuesta && item.verificado !== false)
        .slice(-4)
        .map((item) => ({ pregunta: item.etiqueta, respuesta: item.respuesta })),
    };
    setThread((items) => [...items, { id, pending: true, ...turn }]);
    try {
      const data = await post({ especie: specimen.dataId, ...memory, ...payload });
      setThread((items) => items.map((item) => (item.id === id ? { ...item, ...data, pending: false } : item)));
    } catch (error) {
      console.error(error);
      const known = error instanceof Error && error.message && !error.message.startsWith('Unexpected');
      setThread((items) => items.map((item) => (item.id === id ? {
        ...item,
        pending: false,
        error: known ? error.message : 'No fue posible consultar el archivo de la dalia.',
      } : item)));
    }
    return id;
  }, [specimen.dataId]);

  const ask = useCallback((text) => {
    const question = text.trim();
    if (question) send({ kind: 'pregunta', etiqueta: question }, { modo: 'pregunta', pregunta: question });
  }, [send]);

  // Devuelve el id del turno existente si el tema ya se contó, para llevar la vista hasta él.
  const openTopic = useCallback((topicId) => {
    const existing = live.current.thread.find((turn) => turn.kind === 'tema' && turn.tema === topicId && !turn.error);
    if (existing) return { existing: existing.id };
    const topic = TOPICS.find(({ id }) => id === topicId);
    send({ kind: 'tema', tema: topicId, etiqueta: topic.label }, { modo: 'tema', tema: topicId });
    return { existing: null };
  }, [send]);

  const introduce = useCallback(() => {
    if (live.current.introduced) return;
    live.current.introduced = true;
    send({ kind: 'intro' }, { modo: 'intro' });
  }, [send]);

  // La rotación se comenta una sola vez; el sonido, cada vez que se activa. Nunca más de uno cada 30 s.
  const react = useCallback((event, soundActive) => {
    const state = live.current;
    const now = Date.now();
    if (state.thread.some((turn) => turn.pending)) return;
    if (now - state.lastProactive < PROACTIVE_COOLDOWN_MS) return;
    if (event === 'rotacion' && state.seen.has(event)) return;
    state.seen.add(event);
    state.lastProactive = now;
    send({ kind: 'evento', evento: event }, { modo: 'evento', evento: event, sonidoActivo: soundActive });
  }, [send]);

  const reset = useCallback(() => {
    live.current = { thread: [], introduced: false, seen: new Set(), lastProactive: 0 };
    setThread([]);
  }, []);

  return { thread, explored, busy, ask, openTopic, introduce, react, reset };
}
