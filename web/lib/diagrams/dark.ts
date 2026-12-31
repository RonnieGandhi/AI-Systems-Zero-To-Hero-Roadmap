/** Dark-theme copy of a whiteboard SVG that is loaded as an image, where page CSS cannot reach. */
const FILL: Record<string, string> = {
  // surfaces
  "#eaeff6": "#0a0a0a", "#f1f4f9": "#0a0a0a", "#f8f9fa": "#101010", "#f8fafc": "#101010",
  "#e7eef5": "#0a0a0a", "#f1f5f9": "#101010", "#e9ecef": "#161616", "#fffdf0": "#111111", "#fff9db": "#17140d",
  // boxes: near black with a trace of the role's colour
  "#ffffff": "#111111", "#d0ebff": "#121a23", "#d3f9d8": "#111d1b", "#fff3bf": "#1d1911",
  "#e5dbff": "#191622", "#ffe3e3": "#211411", "#fff0f0": "#1a1210",
  // group washes
  "#ebfbee": "#0c100f", "#e7f5ff": "#0c0f13", "#f3f0ff": "#0e0d13",
  // text
  "#1e1e1e": "#ededed", "#495057": "#a1a1a1", "#2b8a3e": "#4fb8a9", "#1864ab": "#4c8dd6",
  "#1971c2": "#4c8dd6", "#5f3dc4": "#9a86e0", "#c92a2a": "#e0704a",
};

const STROKE: Record<string, string> = {
  "#1e1e1e": "#5c5c5c", "#495057": "#262626", "#868e96": "#3a3a3a", "#c92a2a": "#e0704a",
  "#2b8a3e": "#2f6f66", "#2f9e44": "#2f6f66", "#1864ab": "#2f557f", "#1971c2": "#2f557f",
  "#1c7ed6": "#2f557f", "#7048e8": "#5b4f86",
};

export function toDark(svg: string): string {
  return svg.replace(/(fill|stroke)="(#[0-9a-fA-F]{6})"/g, (match, attr: string, colour: string) => {
    const dark = (attr === "fill" ? FILL : STROKE)[colour.toLowerCase()];
    return dark ? `${attr}="${dark}"` : match;
  });
}
