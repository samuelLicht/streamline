import { useState } from "react";
import { api, type UpdateInfo } from "../lib/api";
import type { T } from "../lib/i18n";

/** Buscar e instalar la versión nueva. Solo se conecta a GitHub al tocar el botón. */
export function UpdatePanel({ t }: { t: T }) {
  const [state, setState] = useState<"idle" | "checking" | "installing">("idle");
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const check = async () => {
    setState("checking"); setError(null);
    try { setInfo(await api.updateCheck()); } catch (e) { setError(String(e)); setInfo(null); }
    setState("idle");
  };
  const install = async () => {
    if (!info?.asset) return;
    setState("installing"); setError(null);
    try { await api.updateInstall(info.tag, info.asset); } catch (e) { setError(String(e)); setState("idle"); }
  };

  return (
    <div className="update">
      <div className="label">{t.update.title}</div>
      {info?.available ? (
        <>
          <p className="update-new">{t.update.available.replace("{v}", info.latest)}</p>
          {info.notes && <pre className="update-notes">{info.notes}</pre>}
          <button className="btn primary" onClick={install} disabled={state !== "idle"}>
            {state === "installing" ? t.update.installing : t.update.install.replace("{v}", info.latest)}
          </button>
          <p className="meta">{t.update.installHint}</p>
        </>
      ) : (
        <>
          {info && <p className="meta">{t.update.upToDate.replace("{v}", info.current)}</p>}
          <button className="btn" onClick={check} disabled={state !== "idle"}>
            {state === "checking" ? t.update.checking : t.update.check}
          </button>
          <p className="meta">{t.update.privacy}</p>
        </>
      )}
      {error && <p className="meta error-text" role="alert">{error}</p>}
    </div>
  );
}
