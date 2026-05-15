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
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {headers.map((h) => (
                <td key={h}>{row[h] ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}