import type { Column, ExportFormat, FillStrategy, FlowNode, FormulaCheck, FunctionInfo, JoinKind, NodeKind, Profile, TargetType, TextOp } from "../lib/api";
import { baseName } from "../lib/flowModel";
import { formatMs } from "../lib/format";
import type { T } from "../lib/i18n";
import { FormulaEditor } from "./FormulaEditor";
import { QualityList } from "./QualityList";

interface Props {
  t: T;
  locale: string;
  node: FlowNode;
  /** Columnas que llegan al nodo (o las del archivo, para "Leer archivo"). */
  columns: Column[] | null;
  /** En "Unir tablas", las columnas de la entrada de abajo. */
  rightColumns: Column[] | null;
  /** Cuántas entradas tiene conectadas el nodo. */
  inputCount: number;
  source?: { rows: number; millis: number; profile: Profile; sheets?: string[]; sheet?: string | null };
  onChange: (kind: NodeKind) => void;
  onDelete: () => void;
  onChooseFile: () => void;
  onChooseSheet: (sheet: string) => void;
  onChooseDest: () => void;
  onExportNow: () => void;
  onFix: (kind: NodeKind) => void;
  busy: boolean;
  lang: "es" | "en";
  functions: FunctionInfo[];
  checkFormula: (expr: string, columns: string[]) => Promise<FormulaCheck>;
}

const TYPES: TargetType[] = ["text", "integer", "decimal", "date", "timestamp", "boolean"];
const OPS = ["eq", "ne", "gt", "ge", "lt", "le", "contains", "is_null", "not_null"];
const AGGS = ["count", "sum", "avg", "min", "max"];
const STRATEGIES: FillStrategy[] = ["value", "mean", "median", "most_common", "drop_rows"];
const TEXT_OPS: TextOp[] = ["trim", "collapse_spaces", "lower", "upper", "title", "remove_accents", "empty_to_null"];
const JOIN_KINDS: JoinKind[] = ["left", "inner", "full"];
const EXPORT_FORMATS: ExportFormat[] = ["csv", "excel", "parquet", "json"];

function ColumnSelect({ id, label, value, columns, onChange }: { id: string; label: string; value: string; columns: Column[]; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
      </select>
    </div>
  );
}

/** Convierte lo que escribe el usuario en número si parece número. */
const parseValue = (s: string): string | number => (s.trim() !== "" && !Number.isNaN(Number(s)) ? Number(s) : s);

export function Inspector(props: Props) {
  const { t, locale, node, columns, rightColumns, inputCount, source, onChange, onDelete, onChooseFile, onChooseSheet, onChooseDest, onExportNow, onFix, busy, lang, functions, checkFormula } = props;
  const cols = columns ?? [];
  const k = node;
  const body = (() => {
    if (k.type === "read_file") {
      return (
        <>
          <button className="btn primary" onClick={onChooseFile} disabled={busy}>{busy ? t.generating : t.chooseFile}</button>
          {k.path && (
            <dl className="kv">
              <dt>{t.file}</dt><dd title={k.path}>{baseName(k.path)}</dd>
              {source && <><dt>{t.rows}</dt><dd>{source.rows.toLocaleString(locale)}</dd>
              <dt>{t.loadedIn}</dt><dd>{formatMs(source.millis, locale)}</dd></>}
            </dl>
          )}
          {source?.sheets && source.sheets.length > 1 && (
            <div className="field">
              <label htmlFor="rf-sheet">{t.sheet}</label>
              <select id="rf-sheet" className="input" value={source.sheet ?? ""} disabled={busy} onChange={(e) => onChooseSheet(e.target.value)}>
                {source.sheets.map((sh) => <option key={sh} value={sh}>{sh}</option>)}
              </select>
            </div>
          )}
          {source && <QualityList t={t} profile={source.profile} locale={locale} onFix={onFix} />}
        </>
      );
    }
    if (k.type === "join") {
      if (columns === null || rightColumns === null) return <p className="meta">{t.joinNeeds}</p>;
      return (
        <>
          <div className="field">
            <label htmlFor="j-kind">{t.joinKind}</label>
            <select id="j-kind" className="input" value={k.kind} onChange={(e) => onChange({ ...k, kind: e.target.value as JoinKind })}>
              {JOIN_KINDS.map((x) => <option key={x} value={x}>{t.joinKinds[x]}</option>)}
            </select>
          </div>
          <div className="label">{t.matchColumn}</div>
          <ColumnSelect id="j-left" label={t.leftTable} value={k.left_on} columns={columns}
            onChange={(v) => onChange({ ...k, left_on: v, right_on: k.right_on || (rightColumns.some((c) => c.name === v) ? v : "") })} />
          <ColumnSelect id="j-right" label={t.rightTable} value={k.right_on} columns={rightColumns} onChange={(v) => onChange({ ...k, right_on: v })} />
        </>
      );
    }
    if (k.type === "union") {
      return (
        <>
          <p className="meta">{inputCount >= 2 ? t.unionHint : t.unionNeeds}</p>
          <dl className="kv"><dt>{t.inputs}</dt><dd>{inputCount}</dd></dl>
        </>
      );
    }
    if (columns === null) return <p className="meta">{t.needsInput}</p>;
    switch (k.type) {
      case "select_columns": {
        const picked = new Map(k.columns.map((c) => [c.name, c.rename ?? ""]));
        const set = (m: Map<string, string>) =>
          onChange({ type: "select_columns", columns: cols.filter((c) => m.has(c.name)).map((c) => ({ name: c.name, rename: m.get(c.name) || null })) });
        return (
          <>
            <div className="row-btns">
              <button className="btn small" onClick={() => set(new Map(cols.map((c) => [c.name, picked.get(c.name) ?? ""])))}>{t.allColumns}</button>
              <button className="btn small" onClick={() => set(new Map())}>{t.noneColumns}</button>
            </div>
            <div className="col-list">
              {cols.map((c) => (
                <div key={c.name} className="col-item">
                  <input
                    type="checkbox"
                    id={`sel-${c.name}`}
                    checked={picked.has(c.name)}
                    onChange={(e) => { const m = new Map(picked); if (e.target.checked) m.set(c.name, ""); else m.delete(c.name); set(m); }}
                  />
                  <label htmlFor={`sel-${c.name}`}>{c.name}</label>
                  {picked.has(c.name) && (
                    <input
                      className="input small"
                      aria-label={`${t.newName}: ${c.name}`}
                      placeholder={t.newName}
                      value={picked.get(c.name)}
                      onChange={(e) => { const m = new Map(picked); m.set(c.name, e.target.value); set(m); }}
                    />
                  )}
                </div>
              ))}
            </div>
          </>
        );
      }
      case "change_type":
        return (
          <>
            <ColumnSelect id="ct-col" label={t.column} value={k.column} columns={cols} onChange={(v) => onChange({ ...k, column: v })} />
            <div className="field">
              <label htmlFor="ct-to">{t.toType}</label>
              <select id="ct-to" className="input" value={k.to} onChange={(e) => onChange({ ...k, to: e.target.value as TargetType })}>
                {TYPES.map((x) => <option key={x} value={x}>{t.types[x]}</option>)}
              </select>
            </div>
            {(k.to === "date" || k.to === "timestamp") && (
              <div className="field">
                <label htmlFor="ct-fmt">{t.dateFormat}</label>
                <input id="ct-fmt" className="input" value={k.format ?? ""} placeholder="%d/%m/%Y" onChange={(e) => onChange({ ...k, format: e.target.value || null })} />
                <p className="meta">{t.dateFormatHint}</p>
              </div>
            )}
          </>
        );
      case "filter":
        return (
          <>
            <ColumnSelect id="f-col" label={t.column} value={k.column} columns={cols} onChange={(v) => onChange({ ...k, column: v })} />
            <div className="field">
              <label htmlFor="f-op">{t.operator}</label>
              <select id="f-op" className="input" value={k.op} onChange={(e) => onChange({ ...k, op: e.target.value })}>
                {OPS.map((o) => <option key={o} value={o}>{t.ops[o]}</option>)}
              </select>
            </div>
            {k.op !== "is_null" && k.op !== "not_null" && (
              <div className="field">
                <label htmlFor="f-val">{t.value}</label>
                <input id="f-val" className="input" value={k.value === undefined || k.value === null ? "" : String(k.value)} onChange={(e) => onChange({ ...k, value: parseValue(e.target.value) })} />
              </div>
            )}
          </>
        );
      case "remove_duplicates":
        return (
          <>
            <div className="label">{t.dupBy}</div>
            <div className="col-list">
              {cols.map((c) => (
                <div key={c.name} className="col-item">
                  <input type="checkbox" id={`dup-${c.name}`} checked={k.columns.includes(c.name)}
                    onChange={(e) => onChange({ ...k, columns: e.target.checked ? [...k.columns, c.name] : k.columns.filter((x) => x !== c.name) })} />
                  <label htmlFor={`dup-${c.name}`}>{c.name}</label>
                </div>
              ))}
            </div>
            <p className="meta">{t.dupAll}</p>
          </>
        );
      case "group_by":
        return (
          <>
            <div className="label">{t.groupBy}</div>
            <div className="col-list">
              {cols.map((c) => (
                <div key={c.name} className="col-item">
                  <input type="checkbox" id={`g-${c.name}`} checked={k.keys.includes(c.name)}
                    onChange={(e) => onChange({ ...k, keys: e.target.checked ? [...k.keys, c.name] : k.keys.filter((x) => x !== c.name) })} />
                  <label htmlFor={`g-${c.name}`}>{c.name}</label>
                </div>
              ))}
            </div>
            <div className="label">{t.summaries}</div>
            {k.aggregates.map((a, i) => {
              const set = (patch: Partial<typeof a>) => onChange({ ...k, aggregates: k.aggregates.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <div key={i} className="agg">
                  <select className="input" aria-label={t.summaries} value={a.func} onChange={(e) => set({ func: e.target.value, column: e.target.value === "count" ? null : a.column })}>
                    {AGGS.map((g) => <option key={g} value={g}>{t.aggs[g]}</option>)}
                  </select>
                  {a.func !== "count" && (
                    <select className="input" aria-label={t.column} value={a.column ?? ""} onChange={(e) => set({ column: e.target.value || null, alias: a.alias || `${a.func}_${e.target.value}` })}>
                      <option value="">—</option>
                      {cols.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                    </select>
                  )}
                  <input className="input" aria-label={t.name} value={a.alias} onChange={(e) => set({ alias: e.target.value })} />
                  <button className="btn small" onClick={() => onChange({ ...k, aggregates: k.aggregates.filter((_, j) => j !== i) })}>{t.remove}</button>
                </div>
              );
            })}
            <button className="btn small" onClick={() => onChange({ ...k, aggregates: [...k.aggregates, { func: "sum", column: null, alias: "" }] })}>{t.addSummary}</button>
          </>
        );
      case "sort":
        return (
          <>
            <div className="label">{t.sortBy}</div>
            {k.keys.map((key, i) => (
              <div key={i} className="agg">
                <select className="input" aria-label={t.column} value={key.column} onChange={(e) => onChange({ ...k, keys: k.keys.map((x, j) => (j === i ? { ...x, column: e.target.value } : x)) })}>
                  <option value="">—</option>
                  {cols.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                </select>
                <label className="inline">
                  <input type="checkbox" checked={key.descending} onChange={(e) => onChange({ ...k, keys: k.keys.map((x, j) => (j === i ? { ...x, descending: e.target.checked } : x)) })} />
                  {t.descending}
                </label>
                <button className="btn small" onClick={() => onChange({ ...k, keys: k.keys.filter((_, j) => j !== i) })}>{t.remove}</button>
              </div>
            ))}
            <button className="btn small" onClick={() => onChange({ ...k, keys: [...k.keys, { column: "", descending: false }] })}>{t.addKey}</button>
          </>
        );
      case "fill_nulls":
        return (
          <>
            <ColumnSelect id="fn-col" label={t.column} value={k.column} columns={cols} onChange={(v) => onChange({ ...k, column: v })} />
            <div className="field">
              <label htmlFor="fn-st">{t.strategy}</label>
              <select id="fn-st" className="input" value={k.strategy} onChange={(e) => onChange({ ...k, strategy: e.target.value as FillStrategy })}>
                {STRATEGIES.map((x) => <option key={x} value={x}>{t.strategies[x]}</option>)}
              </select>
            </div>
            {k.strategy === "value" && (
              <div className="field">
                <label htmlFor="fn-val">{t.value}</label>
                <input id="fn-val" className="input" value={k.value === undefined || k.value === null ? "" : String(k.value)} onChange={(e) => onChange({ ...k, value: parseValue(e.target.value) })} />
              </div>
            )}
          </>
        );
      case "clean_text": {
        const toggle = (op: TextOp, on: boolean) => {
          const set = new Set(k.ops);
          if (on) set.add(op); else set.delete(op);
          // Siempre en el orden de la lista, así el resultado es predecible.
          onChange({ ...k, ops: TEXT_OPS.filter((x) => set.has(x)) });
        };
        return (
          <>
            <ColumnSelect id="ct2-col" label={t.column} value={k.column} columns={cols.filter((c) => c.data_type.toUpperCase() === "VARCHAR")} onChange={(v) => onChange({ ...k, column: v })} />
            <div className="col-list options">
              {TEXT_OPS.map((op) => (
                <div key={op} className="col-item">
                  <input type="checkbox" id={`op-${op}`} checked={k.ops.includes(op)} onChange={(e) => toggle(op, e.target.checked)} />
                  <label htmlFor={`op-${op}`}>{t.textOps[op]}</label>
                </div>
              ))}
            </div>
            <p className="meta">{t.textOpsHint}</p>
          </>
        );
      }
      case "formula": {
        const names = cols.map((c) => c.name);
        return (
          <>
            <div className="field">
              <label htmlFor="fx-name">{t.columnName}</label>
              <input id="fx-name" className="input" value={k.name} onChange={(e) => onChange({ ...k, name: e.target.value, replace: names.includes(e.target.value) })} />
              {k.replace && <p className="meta">{t.replaces}</p>}
            </div>
            <FormulaEditor
              key={node.id}
              value={k.expr}
              onChange={(v) => onChange({ ...k, expr: v, replace: names.includes(k.name) })}
              columns={names}
              functions={functions}
              lang={lang}
              check={(expr) => checkFormula(expr, names)}
              describeError={(code, d) => (t.formulaErrors[code] ?? code).replace("{d}", d)}
              label={t.formula}
              hint={t.formulaHint}
              okText={t.formulaOk}
            />
          </>
        );
      }
      case "export":
        return (
          <>
            <div className="field">
              <label htmlFor="ex-fmt">{t.exportFormat}</label>
              <select id="ex-fmt" className="input" value={k.format} onChange={(e) => onChange({ ...k, format: e.target.value as ExportFormat, path: "" })}>
                {EXPORT_FORMATS.map((x) => <option key={x} value={x}>{t.exportFormats[x]}</option>)}
              </select>
              {k.format === "excel" && <p className="meta">{t.excelLimit}</p>}
            </div>
            <button className="btn" onClick={onChooseDest}>{t.chooseDest}</button>
            {k.path && <dl className="kv"><dt>{t.file}</dt><dd title={k.path}>{baseName(k.path)}</dd></dl>}
            <button className="btn primary" onClick={onExportNow} disabled={!k.path || busy}>{busy ? t.generating : t.saveNow}</button>
          </>
        );
    }
  })();

  return (
    <aside className="side" aria-label={t.inspector}>
      <div>
        <div className="label">{t.inspector}</div>
        <h2 className="node-title">{t.node[node.type]}</h2>
      </div>
      {body}
      <button className="btn danger" onClick={onDelete}>{t.deleteNode}</button>
    </aside>
  );
}
