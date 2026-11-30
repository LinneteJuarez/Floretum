// Anillo de botones que gira alrededor del centro (la flor). Los botones giran en
// sentido contrario para quedar siempre derechos, y el anillo se detiene al tocarlo.
export default function OrbitMenu({ items, activeId, onSelect, children }) {
  return (
    <div className="orbit">
      <span className="orbit-guide" aria-hidden="true" />
      <span className="orbit-guide is-inner" aria-hidden="true" />
      <nav className="orbit-ring" aria-label="Temas del archivo">
        <ul style={{ '--n': items.length }}>
          {items.map((item, index) => (
            <li key={item.id} style={{ '--i': index }}>
              <button
                type="button"
                className={`orbit-chip ${item.primary ? 'is-primary' : ''} ${item.visited ? 'is-visited' : ''}`}
                aria-expanded={activeId === item.id}
                aria-controls="dock"
                onClick={() => onSelect(item.id)}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="orbit-core">{children}</div>
    </div>
  );
}
