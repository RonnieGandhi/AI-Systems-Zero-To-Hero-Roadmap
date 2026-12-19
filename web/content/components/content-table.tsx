"use client";

import type { ReactNode } from "react";
import { RichText } from "@/components/rich-text";
import { parseContentRichText } from "@/lib/react-parser";

type Row = Record<string, string | number | ReactNode>;

type Props = {
  headers: string[];
  rows: Row[];
  caption?: string;
};

function renderCell(value: string | number | ReactNode | undefined) {
  if (value === undefined) return "n/a";
  if (typeof value === "string" || typeof value === "number") {
    return <RichText semicolonBullets>{String(value)}</RichText>;
  }
  return value;
}

export function ContentTable({ headers, rows, caption }: Props) {
  return (
    <div className="table-wrap">
      <table className="content-table">
        {caption ? <caption>{caption}</caption> : null}
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{parseContentRichText(h, { inlineCode: false })}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {headers.map((h, colIdx) => {
                if (row[h] !== undefined) {
                  return <td key={h}>{renderCell(row[h])}</td>;
                }

                const normHeader = h.toLowerCase().replace(/[^a-z0-9]/g, "");
                const keys = Object.keys(row);
                for (const k of keys) {
                  if (k.toLowerCase().replace(/[^a-z0-9]/g, "") === normHeader) {
                    return <td key={h}>{renderCell(row[k])}</td>;
                  }
                }

                if (colIdx < keys.length) {
                  return <td key={h}>{renderCell(row[keys[colIdx]])}</td>;
                }

                return <td key={h}>n/a</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
