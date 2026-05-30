import { ContentTable } from "./content-table";
import { HLD_CAPACITY_HEADERS } from "@/content/system-design/hld-section-meta";

type Row = Record<string, string | number>;

type Props = {
  rows: Row[];
  caption?: string;
};

/** Capacity table with consistent 3-column layout across all HLD problems */
export function CapacityTable({ rows, caption }: Props) {
  return (
    <ContentTable
      headers={[...HLD_CAPACITY_HEADERS]}
      rows={rows}
      caption={caption}
    />
  );
}
