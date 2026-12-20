import { PALETTE, type NodeType } from "../lib/flowModel";
import type { T } from "../lib/i18n";

export function Palette({ t, onAdd, disabled }: { t: T; onAdd: (type: NodeType) => void; disabled: boolean }) {
  return (
    <aside className="palette" aria-label={t.nodes}>
      {PALETTE.map((g) => (
        <div key={g.cat}>
          <div className="label">{t.cat[g.cat]}</div>
          {g.types.map((ty) => (
            <button key={ty} className="pal-item" onClick={() => onAdd(ty)} disabled={disabled && ty !== "read_file"}>
              <span className="dot" style={{ background: `var(--cat-${g.cat})` }} />
              {t.node[ty]}
            </button>
          ))}
        </div>
      ))}
      <p className="meta">{t.addHint}</p>
    </aside>
  );
}
