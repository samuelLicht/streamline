import type { NodeKind, Profile } from "../lib/api";
import type { T } from "../lib/i18n";

const levelColor = { ok: "var(--ok)", warn: "var(--warn)", bad: "var(--bad)" } as const;
const levelIcon = { ok: "✓", warn: "!", bad: "×" } as const;

interface Props {
  t: T;
  profile: Profile;
  locale: string;
  onFix: (kind: NodeKind) => void;
}

/** Semáforo de calidad por columna, con botón para crear el nodo que lo arregla. */
export function QualityList({ t, profile, locale, onFix }: Props) {
  const n = (x: number) => x.toLocaleString(locale);
  return (
    <section className="quality" aria-label={t.quality}>
      <div className="label">{t.quality}</div>
      {profile.duplicate_rows > 0 && (
        <div className="q-row">
          <span className="q-icon" style={{ color: levelColor.warn, borderColor: levelColor.warn }} aria-hidden="true">!</span>
          <span className="q-text">{n(profile.duplicate_rows)} {profile.duplicate_rows === 1 ? t.duplicateRow : t.duplicateRows}</span>
          <button className="btn small" onClick={() => onFix({ type: "remove_duplicates", columns: [] })}>{t.fix}</button>
        </div>
      )}
      {profile.columns.map((c) => (
        <div key={c.name} className="q-col">
          <div className="q-row">
            <span className="q-icon" style={{ color: levelColor[c.level], borderColor: levelColor[c.level] }} aria-label={c.level}>{levelIcon[c.level]}</span>
            <span className="q-name" title={c.data_type}>{c.name}</span>
            <span className="q-type">{c.data_type.toLowerCase()}</span>
          </div>
          {c.issues.length === 0 ? null : (
            <ul className="q-issues">
              {c.issues.map((i) => (
                <li key={i.kind}>
                  <span>{n(i.count)} {t.issue[i.kind]}{i.sampled ? ` (${t.inSample})` : ""}</span>
                  {i.fix && <button className="btn small" onClick={() => onFix(i.fix!)}>{t.fix}</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
      {profile.duplicate_rows === 0 && profile.columns.every((c) => c.level === "ok") && <div className="meta">{t.allGood}</div>}
    </section>
  );
}
