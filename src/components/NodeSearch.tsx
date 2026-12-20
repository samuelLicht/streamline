import { useEffect, useMemo, useRef, useState } from "react";
import { PALETTE, type NodeType } from "../lib/flowModel";
import type { T } from "../lib/i18n";

interface Props {
  t: T;
  at: { x: number; y: number };
  onPick: (type: NodeType) => void;
  onClose: () => void;
}

/** Buscador que aparece al soltar una conexión en un espacio vacío (idea de Orange). */
export function NodeSearch({ t, at, onPick, onClose }: Props) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const options = useMemo(() => {
    const all = PALETTE.flatMap((g) => g.types).filter((x) => x !== "read_file");
    const n = q.trim().toLowerCase();
    return all.filter((x) => !n || t.node[x].toLowerCase().includes(n));
  }, [q, t]);

  return (
    <div className="popover" style={{ left: at.x, top: at.y }} role="dialog" aria-label={t.searchNodes}>
      <input
        ref={input}
        className="input"
        placeholder={t.searchNodes}
        value={q}
        onChange={(e) => { setQ(e.target.value); setActive(0); }}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, options.length - 1));
          if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
          if (e.key === "Enter" && options[active]) onPick(options[active]);
        }}
        aria-label={t.searchNodes}
      />
      <ul role="listbox">
        {options.map((o, i) => (
          <li key={o}>
            <button className={`option${i === active ? " active" : ""}`} onClick={() => onPick(o)} role="option" aria-selected={i === active}>
              {t.node[o]}
            </button>
          </li>
        ))}
        {!options.length && <li className="meta">{t.noMatches}</li>}
      </ul>
    </div>
  );
}
