import { useEffect } from 'react';

// Panel lateral: la flor sigue visible mientras se lee la información o se conversa.
export default function Dock({ eyebrow, title, onClose, children }) {
  useEffect(() => {
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return (
    <aside className="dock" id="dock" aria-labelledby="dock-title">
      <header className="dock-head">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2 id="dock-title">{title}</h2>
        </div>
        <button type="button" className="dock-close" onClick={onClose} aria-label="Cerrar panel">×</button>
      </header>
      <div className="dock-body">{children}</div>
    </aside>
  );
}
