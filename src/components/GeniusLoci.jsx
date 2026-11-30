import { useEffect, useRef, useState } from 'react';

const SUGGESTED = [
  '¿Cuál es el nombre científico?',
  '¿A qué familia pertenece?',
  '¿Cómo es la Dalia?',
  '¿De qué colores puede ser?',
  '¿Cuánto mide?',
  '¿Cuándo florece?',
  '¿Dónde crece?',
  '¿A qué altitud se encuentra?',
  '¿Qué polinizadores atrae?',
  '¿Cuál es su estado de conservación?',
  '¿Qué usos ecológicos tiene?',
  '¿Por qué suena así?',
  '¿Cuáles son sus fuentes?',
];

function Evidence({ turn }) {
  const { evidencia = [], fuentes = [] } = turn;
  if (!evidencia.length && !fuentes.length) return null;
  return (
    <details className="chat-evidence">
      <summary>Ver fuente y datos</summary>
      {evidencia.length > 0 && (
        <dl className="dock-facts">
          {evidencia.map((item) => (
            <div key={item.id}><dt>{item.etiqueta}</dt><dd>{item.valor}</dd></div>
          ))}
        </dl>
      )}
      {fuentes.length > 0 && (
        <ul className="chat-citations" aria-label="Citas">
          {fuentes.map((source) => (
            <li key={source.id}>
              {source.cita || source.titulo}
              {source.url && <> <a href={source.url} target="_blank" rel="noopener noreferrer">Abrir enlace</a></>}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

// Chat con Genius Loci: texto libre, preguntas sugeridas y las respuestas de los botones del anillo.
export default function GeniusLoci({ thread, busy, focus, onAsk, onTopic }) {
  const [text, setText] = useState('');
  const threadRef = useRef(null);
  const lastAnswered = [...thread].reverse().find((turn) => !turn.pending && !turn.error);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' });
  }, [thread.length]);

  useEffect(() => {
    if (focus) document.getElementById(`turn-${focus.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [focus]);

  const submit = (event) => {
    event.preventDefault();
    if (busy || !text.trim()) return;
    onAsk(text);
    setText('');
  };

  return (
    <div className="chat">
      <div className="chat-thread" ref={threadRef} aria-live="polite">
        {thread.map((turn) => (
          <div className="chat-turn" id={`turn-${turn.id}`} key={turn.id}>
            {turn.etiqueta && <p className={`chat-question ${turn.kind === 'tema' ? 'is-topic' : ''}`}>{turn.etiqueta}</p>}
            <div className={`chat-answer ${turn.kind === 'evento' ? 'is-event' : ''} ${turn.verificado === false ? 'is-unverified' : ''}`}>
              {turn.pending && <span className="chat-typing" role="status" aria-label="Consultando"><i /><i /><i /></span>}
              {turn.error && <p className="chat-error" role="alert">{turn.error}</p>}
              {turn.respuesta && <p>{turn.respuesta}</p>}
              {turn.kind !== 'intro' && <Evidence turn={turn} />}
              {turn === lastAnswered && turn.siguiente && !busy && (
                <button type="button" className="chat-next" onClick={() => onTopic(turn.siguiente.id)}>
                  Seguir con {turn.siguiente.label} →
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <form className="chat-form" onSubmit={submit}>
        <input
          type="text"
          value={text}
          maxLength={300}
          placeholder="Escribe tu pregunta…"
          aria-label="Tu pregunta para Genius Loci"
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" disabled={busy || !text.trim()}>{busy ? 'Consultando…' : 'Preguntar'}</button>
        <select
          value=""
          aria-label="Preguntas sugeridas"
          disabled={busy}
          onChange={(event) => onAsk(event.target.value)}
        >
          <option value="" disabled>Preguntas sugeridas…</option>
          {SUGGESTED.map((question) => <option key={question} value={question}>{question}</option>)}
        </select>
      </form>
    </div>
  );
}
