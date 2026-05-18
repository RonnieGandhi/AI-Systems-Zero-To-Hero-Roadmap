import { parseMarkdownBold } from "@/lib/react-parser";

type Row = Record<string, string | number>;

type Props = {
  headers: string[];
  rows: Row[];
  caption?: string;
};

export function ContentTable({ headers, rows, caption }: Props) {
  return (
    <div className="table-wrap">
      <table className="content-table">
        {caption ? <caption>{caption}</caption> : null}
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{parseMarkdownBold(h)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {headers.map((h, colIdx) => {
                // 1. Direct match
                if (row[h] !== undefined) {
                  return <td key={h}>{parseMarkdownBold(row[h])}</td>;
                }

                // 2. Normalized alphanumeric case-insensitive match
                const normHeader = h.toLowerCase().replace(/[^a-z0-9]/g, "");
                const keys = Object.keys(row);
                for (const k of keys) {
                  if (k.toLowerCase().replace(/[^a-z0-9]/g, "") === normHeader) {
                    return <td key={h}>{parseMarkdownBold(row[k])}</td>;
                  }
                }

                // 3. Index-based match
                if (colIdx < keys.length) {
                  return <td key={h}>{parseMarkdownBold(row[keys[colIdx]])}</td>;
                }

                return <td key={h}>—</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}