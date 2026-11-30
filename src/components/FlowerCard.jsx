import { useEffect, useRef } from 'react';

const MAX_TILT = 20; // grados
const EASE = 0.12;

// Carta con inclinación 3D: cada capa se mueve con distinta profundidad (paralaje).
export default function FlowerCard({ specimen }) {
  const cardRef = useRef(null);
  const tilt = useRef({ x: 0, y: 0, targetX: 0, targetY: 0, frame: 0 });

  useEffect(() => () => cancelAnimationFrame(tilt.current.frame), []);

  const step = () => {
    const state = tilt.current;
    const card = cardRef.current;
    if (!card) return;
    state.x += (state.targetX - state.x) * EASE;
    state.y += (state.targetY - state.y) * EASE;
    card.style.setProperty('--rx', `${state.y.toFixed(2)}deg`);
    card.style.setProperty('--ry', `${state.x.toFixed(2)}deg`);
    const settled = Math.abs(state.targetX - state.x) < 0.02 && Math.abs(state.targetY - state.y) < 0.02;
    state.frame = settled ? 0 : requestAnimationFrame(step);
  };

  const aim = (targetX, targetY) => {
    const state = tilt.current;
    state.targetX = targetX;
    state.targetY = targetY;
    if (!state.frame) state.frame = requestAnimationFrame(step);
  };

  const onPointerMove = (event) => {
    if (event.pointerType === 'touch') return;
    const bounds = cardRef.current.getBoundingClientRect();
    const dx = ((event.clientX - bounds.left) / bounds.width - 0.5) * 2;
    const dy = ((event.clientY - bounds.top) / bounds.height - 0.5) * 2;
    aim(dx * MAX_TILT, -dy * MAX_TILT);
  };

  return (
    <a
      ref={cardRef}
      className="flower-card"
      href={`#/${specimen.id}`}
      aria-label={`Abrir ${specimen.cardName}`}
      onPointerMove={onPointerMove}
      onPointerLeave={() => aim(0, 0)}
      onBlur={() => aim(0, 0)}
    >
      <span className="flower-card-shadow" />
      <span className="flower-card-back" />
      <span className="flower-card-cutout"><img src={`${import.meta.env.BASE_URL}${specimen.cardImage}`} alt="" draggable="false" /></span>
      <span className="flower-card-content"><h2>{specimen.cardName}</h2></span>
    </a>
  );
}
