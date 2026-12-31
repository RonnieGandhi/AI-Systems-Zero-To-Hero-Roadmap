import type { ReactNode } from "react";

/**
 * Small build-time colouring for article code: SQL, scripts, HTTP calls, schemas and pseudo-code
 * share one pass, because most fences mix them and carry no language.
 */

const SQL =
  "SELECT|FROM|WHERE|UPDATE|SET|INSERT|INTO|VALUES|DELETE|CREATE|ALTER|DROP|TABLE|INDEX|VIEW|UNIQUE|ON|AND|OR|NOT|PRIMARY|FOREIGN|KEY|REFERENCES|JOIN|LEFT|INNER|GROUP|ORDER|BY|LIMIT|OFFSET|RETURNING|BEGIN|COMMIT|ROLLBACK|CONFLICT|DO|NOTHING|ADD|DEFAULT|INTERVAL|IN|IS|AS|CHECK|FOR|WITH|DISTINCT|HAVING|PARTITION|USING|DESC|ASC|EXISTS|ANY|BETWEEN|CASE|WHEN|THEN|ELSE|END|SKIP|LOCKED|PK|FK|SERIALIZABLE|ISOLATION|LEVEL|TRANSACTION";
const WORDS =
  "if|then|else|elif|elseif|end|return|for|while|function|def|class|local|const|let|var|await|async|import|from|new|try|catch|except|finally|raise|throw|yield|func|public|private|static|void|interface|type|message|service|rpc|not|and|or|in|do";
/** In unlabelled fences these are only keywords at the start of a line, so ordinary sentences stay plain. */
const LINE_START = "if|else|elif|elseif|end|return|for|while|function|def|local|const|let|var|await";

function pattern(language: string): RegExp {
  const code = language !== "" && language !== "text" && language !== "diagram";
  const keyword = code
    ? `\\b(?:${SQL}|${WORDS})\\b`
    : `\\b(?:${SQL})\\b|(?<=^\\s*)(?:${LINE_START})\\b|\\bthen\\b(?=\\s*$)`;
  return new RegExp(
    [
      `(?<comment>(?<=^|\\s)(?:--|//|#)(?= ).*$)`,
      `(?<string>"(?:[^"\\\\\\n]|\\\\.)*"|(?<![\\w])'(?:[^'\\\\\\n]|\\\\.)*'(?![\\w]))`,
      `(?<method>(?<=^\\s*)(?:GET|POST|PUT|PATCH|DELETE|HEAD|WS|SSE)(?=\\s+[/{]))`,
      `(?<path>(?<=^|\\s)/[\\w\\-./{}:?=&%]+)`,
      `(?<literal>\\b(?:true|false|null|nil|NULL|TRUE|FALSE|None)\\b)`,
      `(?<keyword>${keyword})`,
      `(?<number>(?<![\\w.])\\d[\\d_,.]*(?:ms|s|KB|MB|GB|TB|%)?(?![\\w]))`,
      `(?<fn>\\b[A-Za-z_][\\w.:]*(?=\\())`,
      `(?<param>\\{[\\w.:-]+\\}|(?<![\\w:]):[a-z_]\\w*)`,
      `(?<op>-->|->|=>|<-|<=|>=|!=|==)`,
    ].join("|"),
    "gm",
  );
}

export function highlight(source: string, language: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  for (const match of source.matchAll(pattern(language))) {
    const kind = Object.entries(match.groups ?? {}).find(([, value]) => value !== undefined)?.[0];
    if (!kind || match.index === undefined) continue;
    if (match.index > cursor) nodes.push(source.slice(cursor, match.index));
    nodes.push(
      <span key={match.index} className={`hl-${kind}`}>
        {match[0]}
      </span>,
    );
    cursor = match.index + match[0].length;
  }
  nodes.push(source.slice(cursor));
  return nodes;
}
