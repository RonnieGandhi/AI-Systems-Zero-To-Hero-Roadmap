import { asciiToSvg } from "@/lib/diagrams/ascii-to-svg";
import { DiagramFrame } from "./diagram-frame";

export function AsciiDiagram({ diagram }: { diagram: string }) {
  const { svg, title, width } = asciiToSvg(diagram);
  return (
    <DiagramFrame source={diagram} label={title}>
      <div style={{ "--wb-min": `${Math.min(width, 640)}px` } as React.CSSProperties} dangerouslySetInnerHTML={{ __html: svg }} />
    </DiagramFrame>
  );
}
