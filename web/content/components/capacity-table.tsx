type CapacityRowInput = {
  metric?: string;
  calculation?: string;
  value?: string;
  Metric?: string;
  Calculation?: string;
  Value?: string;
};

type Props = {
  rows: CapacityRowInput[];
  caption?: string;
};

function normalizeRow(row: CapacityRowInput) {
  return {
    metric: row.metric ?? row.Metric ?? "—",
    calculation: row.calculation ?? row.Calculation ?? "",
    value: row.value ?? row.Value ?? "—",
  };
}

export function CapacityTable({ rows, caption }: Props) {
  return (
    <div className="problem-table-wrap">
      <table className="problem-table">
        {caption ? <caption>{caption}</caption> : null}
        <thead>
          <tr>
            <th>Metric</th>
            <th>Calculation</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const normalized = normalizeRow(row);
            return (
              <tr key={i}>
                <td>{normalized.metric}</td>
                <td>{normalized.calculation || "—"}</td>
                <td>{normalized.value}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
