import { highlight } from "./highlight";

/** Fences that are really lists: API calls, and "name   what it holds" layouts. */

type ApiRow = { method: string; call: string; body: string; result: string; note: string };

const CALL = /^(?:(?:GET|POST|PUT|PATCH|DELETE|WS|SSE)\b|[A-Za-z_][\w.]*\()/;

export function parseApi(source: string): ApiRow[] | null {
  const joined: string[] = [];
  for (const line of source.split("\n")) {
    if (!line.trim()) continue;
    if (/^\s/.test(line) && joined.length) joined[joined.length - 1] += `   ${line.trim()}`;
    else joined.push(line);
  }
  if (joined.length < 2 || !joined.every((line) => CALL.test(line))) return null;
  return joined.map((line) => {
    const [rest, ...comment] = line.split(/\s+(?:#|--|\/\/)\s+/);
    const [request, ...results] = rest.split(/\s*->\s*/);
    const method = /^(GET|POST|PUT|PATCH|DELETE|WS|SSE)\b\s*/.exec(request);
    const after = method ? request.slice(method[0].length) : request;
    const parts = after.split(/\s{2,}/).filter(Boolean);
    // A signature that wraps onto a second line is one call, not a call and a body.
    const open = (parts[0]?.match(/\(/g)?.length ?? 0) > (parts[0]?.match(/\)/g)?.length ?? 0);
    const call = open ? parts.join(" ") : (parts[0] ?? "");
    const tail = open ? [] : parts.slice(1);
    const note = [...comment, ...(results.length ? [] : tail.filter((part) => !part.startsWith("{")))].join(" ");
    const body = results.length ? tail.join("  ") : tail.filter((part) => part.startsWith("{")).join("  ");
    return { method: method?.[1] ?? "", call, body, result: results.join(" → ").replace(/\s{2,}/g, "  "), note };
  });
}

export function ApiList({ rows }: { rows: ApiRow[] }) {
  return (
    <ul className="api-list">
      {rows.map((row, i) => (
        <li key={i}>
          <div className="api-call">
            {row.method ? <span className={`api-method api-${row.method.toLowerCase()}`}>{row.method}</span> : null}
            <code>{highlight(row.call, "api")}</code>
            {row.body ? <code className="api-body">{highlight(row.body, "api")}</code> : null}
          </div>
          {row.result ? (
            <div className="api-result">
              <span aria-label="returns">→</span> <code>{row.result}</code>
            </div>
          ) : null}
          {row.note ? <div className="api-note">{row.note}</div> : null}
        </li>
      ))}
    </ul>
  );
}

type ColumnRow = { indent: number; name: string; text: string };

export function parseColumns(source: string): ColumnRow[] | null {
  const lines = source.split("\n").filter((line) => line.trim());
  const isCode = lines.some((line) => /\b(SELECT|UPDATE|INSERT|CREATE|DELETE FROM|WHERE)\b|(^|\s)(--|\/\/)\s|[;{]\s*$|^\s*(if|for|while|return|def|function|local)\b/.test(line));
  if (lines.length < 3 || isCode) return null;
  const starts = new Map<number, number>();
  const rows = lines.map((line) => {
    const match = /^(\s*)(\S.*?)(\s{3,})(\S.*)$/.exec(line);
    if (!match) return { indent: line.length - line.trimStart().length, name: line.trim(), text: "" };
    // More than one wide gap means a grid, which needs a real table.
    if (/\S\s{3,}\S/.test(match[4])) return null;
    const column = match[1].length + match[2].length + match[3].length;
    starts.set(column, (starts.get(column) ?? 0) + 1);
    return { indent: match[1].length, name: match[2], text: match[4] };
  });
  if (rows.some((row) => row === null)) return null;
  const aligned = Math.max(0, ...starts.values());
  return aligned >= Math.max(3, lines.length * 0.6) ? (rows as ColumnRow[]) : null;
}

export function ColumnList({ rows }: { rows: ColumnRow[] }) {
  return (
    <div className="column-list">
      {rows.map((row, i) => (
        <div key={i} className={row.text ? "column-row" : "column-row column-full"}>
          <code style={{ paddingLeft: `${row.indent * 0.5}ch` }}>{highlight(row.name, "")}</code>
          {row.text ? <span>{row.text}</span> : null}
        </div>
      ))}
    </div>
  );
}
