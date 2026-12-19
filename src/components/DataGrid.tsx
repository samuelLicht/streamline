import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Column } from "../lib/api";
import { formatCell, isNumericType } from "../lib/format";

const PAGE = 200;
const ROW_H = 28;

interface Props {
  total: number;
  columns: Column[];
  /** Pide una página al motor. La tabla nunca carga todas las filas. */
  fetchPage: (offset: number, limit: number) => Promise<unknown[][]>;
  locale: string;
  loadingText: string;
  onPageTime?: (ms: number) => void;
}

export function DataGrid({ total, columns, fetchPage, locale, loadingText, onPageTime }: Props) {
  const parent = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<Map<number, unknown[][]>>(new Map());
  const pending = useRef<Set<number>>(new Set());

  useEffect(() => {
    setPages(new Map());
    pending.current.clear();
  }, [fetchPage, total]);

  const v = useVirtualizer({ count: total, getScrollElement: () => parent.current, estimateSize: () => ROW_H, overscan: 20 });
  const items = v.getVirtualItems();

  const load = useCallback(
    (p: number) => {
      if (pages.has(p) || pending.current.has(p)) return;
      pending.current.add(p);
      const t = performance.now();
      fetchPage(p * PAGE, PAGE)
        .then((rows) => {
          onPageTime?.(performance.now() - t);
          setPages((old) => {
            const next = new Map(old);
            next.set(p, rows);
            if (next.size > 30) next.delete(next.keys().next().value as number);
            return next;
          });
        })
        .finally(() => pending.current.delete(p));
    },
    [pages, fetchPage, onPageTime],
  );

  useEffect(() => {
    if (!items.length) return;
    const first = Math.floor(items[0].index / PAGE);
    const last = Math.floor(items[items.length - 1].index / PAGE);
    for (let p = first; p <= last; p++) load(p);
  }, [items, load]);

  const template = `64px repeat(${columns.length}, minmax(110px, 1fr))`;
  const numeric = columns.map((c) => isNumericType(c.data_type));

  return (
    <div ref={parent} className="grid" role="table" aria-rowcount={total}>
      <div className="head" role="row" style={{ gridTemplateColumns: template }}>
        <div className="cell rowno" role="columnheader">#</div>
        {columns.map((c, i) => (
          <div key={c.name} className={`cell${numeric[i] ? " num" : ""}`} role="columnheader" title={c.data_type}>
            {c.name}
          </div>
        ))}
      </div>
      <div style={{ height: v.getTotalSize(), position: "relative" }}>
        {items.map((it) => {
          const row = pages.get(Math.floor(it.index / PAGE))?.[it.index % PAGE];
          return (
            <div
              key={it.key}
              className="row"
              role="row"
              style={{ gridTemplateColumns: template, position: "absolute", top: 0, left: 0, right: 0, height: ROW_H, transform: `translateY(${it.start}px)` }}
            >
              <div className="cell rowno">{(it.index + 1).toLocaleString(locale)}</div>
              {row
                ? row.map((cell, i) => (
                    <div key={i} className={`cell${numeric[i] ? " num" : ""}`} role="cell">
                      {formatCell(cell, locale)}
                    </div>
                  ))
                : <div className="cell loading">{loadingText}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
