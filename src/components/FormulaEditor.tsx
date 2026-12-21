import { autocompletion, closeBrackets, type Completion, type CompletionContext } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { linter, type Diagnostic } from "@codemirror/lint";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useEffect, useRef, useState } from "react";
import type { FormulaCheck, FunctionInfo } from "../lib/api";

/** Colores de la fórmula: columnas, textos, números y funciones se distinguen. */
const style = HighlightStyle.define([
  { tag: tags.variableName, color: "var(--cat-in)" },
  { tag: tags.string, color: "var(--ok)" },
  { tag: tags.number, color: "var(--cat-out)" },
  { tag: tags.function(tags.variableName), color: "var(--cat-tx)", fontWeight: "600" },
  { tag: tags.keyword, color: "var(--cat-tx)" },
  { tag: tags.operator, color: "var(--text-2)" },
]);

/** Resaltado con el mismo léxico del motor (formula.rs). */
const formulaLanguage = StreamLanguage.define<{ inColumn: boolean }>({
  startState: () => ({ inColumn: false }),
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match(/^\[[^\]]*\]?/)) return "variableName";
    if (stream.match(/^"([^"]|"")*"?/) || stream.match(/^'([^']|'')*'?/)) return "string";
    if (stream.match(/^\d+(\.\d+)?/) || stream.match(/^\.\d+/)) return "number";
    if (stream.match(/^(<=|>=|<>|!=|[-+*/^&%=<>])/)) return "operator";
    const word = stream.match(/^[\p{L}_][\p{L}\p{N}_]*/u) as RegExpMatchArray | null;
    if (word) {
      const w = word[0].toUpperCase();
      if (["Y", "O", "NO", "AND", "OR", "NOT", "VERDADERO", "FALSO", "TRUE", "FALSE", "NULO", "NULL", "VACIO"].includes(w)) return "keyword";
      return stream.peek() === "(" ? "function" : "variableName";
    }
    stream.next();
    return null;
  },
  tokenTable: { function: tags.function(tags.variableName) },
});

interface Props {
  value: string;
  onChange: (v: string) => void;
  columns: string[];
  functions: FunctionInfo[];
  lang: "es" | "en";
  check: (expr: string) => Promise<FormulaCheck>;
  describeError: (code: string, detail: string) => string;
  label: string;
  hint: string;
  okText: string;
}

/** Editor de fórmulas: colores, autocompletado de columnas y funciones, y errores en su lugar. */
export function FormulaEditor(p: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // Lo último que llegó por props, para que las extensiones no queden viejas.
  const latest = useRef(p);
  latest.current = p;
  // Estado de la revisión, visible bajo el editor (no solo al pasar el cursor).
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const complete = (ctx: CompletionContext) => {
      const col = ctx.matchBefore(/\[[^\]]*/);
      if (col) {
        // Si ya hay un ] (lo puso el cierre automático), no lo repite.
        const options: Completion[] = latest.current.columns.map((c) => ({
          label: `[${c}]`,
          type: "variable",
          apply: (v: EditorView, _c: Completion, from: number, to: number) => {
            const text = `[${c}]`;
            const end = v.state.sliceDoc(to, to + 1) === "]" ? to + 1 : to;
            v.dispatch({ changes: { from, to: end, insert: text }, selection: { anchor: from + text.length } });
          },
        }));
        return { from: col.from, options, validFor: /^\[[^\]]*$/ };
      }
      const word = ctx.matchBefore(/[\p{L}_][\p{L}\p{N}_]*/u);
      if (!word || (word.from === word.to && !ctx.explicit)) return null;
      const { functions, lang, columns } = latest.current;
      const options: Completion[] = [
        ...functions.map((f) => {
          const name = lang === "es" ? f.es : f.en;
          return {
            label: name,
            type: "function",
            detail: lang === "es" ? f.signature_es : f.signature_en,
            // Escribe NOMBRE() y deja el cursor entre los paréntesis.
            apply: (v: EditorView, _c: Completion, from: number, to: number) => {
              const hasParen = v.state.sliceDoc(to, to + 1) === "(";
              const text = hasParen ? name : `${name}()`;
              v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + name.length + 1 } });
            },
          };
        }),
        ...columns.filter((c) => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(c)).map((c) => ({ label: c, type: "variable" })),
      ];
      return { from: word.from, options };
    };
    const lint = linter(async (v): Promise<Diagnostic[]> => {
      const text = v.state.doc.toString();
      if (!text.trim()) { setStatus(null); return []; }
      const r = await latest.current.check(text);
      if (!r.error) { setStatus({ ok: true, text: latest.current.okText }); return []; }
      setStatus({ ok: false, text: latest.current.describeError(r.error.code, r.error.detail) });
      // El motor cuenta caracteres; CodeMirror cuenta unidades de UTF-16.
      const toPos = (chars: number) => [...text].slice(0, chars).join("").length;
      const from = Math.min(toPos(r.error.start), text.length);
      const to = Math.max(from, Math.min(toPos(r.error.end), text.length));
      return [{ from, to: to === from && from < text.length ? from + 1 : to, severity: "error", message: latest.current.describeError(r.error.code, r.error.detail) }];
    }, { delay: 300 });

    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: p.value,
        extensions: [
          history(),
          closeBrackets(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          formulaLanguage,
          syntaxHighlighting(style),
          autocompletion({ override: [complete], activateOnTyping: true }),
          lint,
          placeholder("[precio] * 1.19"),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ "aria-label": p.label }),
          EditorView.updateListener.of((u) => { if (u.docChanged) latest.current.onChange(u.state.doc.toString()); }),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
    // El editor se crea una vez por nodo; el valor de afuera se sincroniza abajo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== p.value) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: p.value } });
    }
  }, [p.value]);

  return (
    <div className="field">
      <div className="label">{p.label}</div>
      <div className="formula" ref={host} />
      {status && <p className={`formula-status ${status.ok ? "ok" : "bad"}`} role="status">{status.text}</p>}
      <p className="meta">{p.hint}</p>
    </div>
  );
}
