/** Component-specific outlines and icons for whiteboard boxes. Every shape fills the same bounding box. */

export type Shape =
  | "box" | "service" | "worker" | "database" | "cache" | "queue" | "bucket" | "browser" | "mobile" | "gateway" | "external";

export type Icon =
  | "gear" | "bolt" | "search" | "phone" | "person" | "window" | "route" | "cloud" | "globe" | "clock"
  | "shield" | "chart" | "spark" | "bell" | "card" | "trash" | "lock" | "map" | "file";

export const SHAPES: Shape[] = ["box", "service", "worker", "database", "cache", "queue", "bucket", "browser", "mobile", "gateway", "external"];

const SHAPE_RULES: [RegExp, Shape][] = [
  [/gateway|balancer|\brouter\b|proxy|ingress/, "gateway"],
  [/worker|consumer|processor|encoder|transcod|applier|relay|sweeper|collector|reconciler|aggregator|flink|\bjobs?\b|runner|executor/, "worker"],
  [/service|\bapi\b|server|engine|matcher|coordinator|controller|manager|ranker|scheduler|orchestrator/, "service"],
  [/kafka|queue|topic|stream|pub\/?sub|event log|change log|score log|\bbus\b/, "queue"],
  [/redis|cache|memcached/, "cache"],
  [/object stor|\bs3\b|bucket|blob|chunk store|file store|segments/, "bucket"],
  [/database|\bdb\b|postgres|mysql|cassandra|store|ledger|table|journal|registry|clickhouse|dynamo|warehouse|\bindex\b|\blog\b|etcd|zookeeper|history|shards?\b|primary|replica|follower|leader/, "database"],
  [/provider|external|third.party|apns|\bfcm\b|twilio|\bbank\b|\bpsp\b|origin$/, "external"],
  [/phone|mobile|\bapp\b|\brider\b|driver app/, "mobile"],
  [/client|browser|user|buyer|viewer|creator|player|\bsdk\b|trader|sender|recipient|shopper|guest|admin|\bweb\b|device/, "browser"],
];

const ICON_RULES: [RegExp, Icon][] = [
  [/search|inverted|elasticsearch/, "search"],
  [/schedul|timer|cron|clock|expiry|ntp/, "clock"],
  [/\bauth(?!or)|secur|fraud|shield|policy|\bkms\b|secret|guard|limiter|firewall|verif/, "shield"],
  [/\block\b|lease|fenc/, "lock"],
  [/metric|dashboard|analytics|billing|report|monitor|\bcount/, "chart"],
  [/model|\bllm\b|\bgpu\b|inference|ranker|embedding|recommend|\bml\b|agent/, "spark"],
  [/notif|push|alert|email|sms/, "bell"],
  [/payment|wallet|charge|\bpsp\b|\bcard/, "card"],
  [/\bgeo|\bmaps?\b|location|routing|\beta\b|nearby/, "map"],
  [/cleanup|garbage|\bgc\b|sweep|purge/, "trash"],
  [/\bcdn\b|\bedge\b|anycast|\bdns\b/, "globe"],
  [/\bfiles?\b|document|manifest|upload/, "file"],
];

const SHAPE_ICON: Partial<Record<Shape, Icon>> = {
  service: "gear", worker: "gear", cache: "bolt", browser: "person", mobile: "phone", gateway: "route", external: "cloud",
};

export function classify(title: string, tone: string): { shape: Shape; icon?: Icon } {
  // State names in flow boards (REQUESTED, PAID) stay plain.
  if (/^[A-Z0-9_ ]{3,}$/.test(title)) return { shape: "box" };
  const name = title.toLowerCase();
  let shape = SHAPE_RULES.find(([rule]) => rule.test(name))?.[1];
  shape ??= tone === "yellow" ? "database" : tone === "purple" ? "queue" : "box";
  const icon = ICON_RULES.find(([rule]) => rule.test(name))?.[1] ?? SHAPE_ICON[shape];
  return { shape, icon };
}

/** How far the outline sits inside the bounding box where an arrow meets it. */
export function outlineInset(shape: Shape, side: number, offset: number, w: number, h: number): number {
  const vertical = side === 1 || side === 3;
  if ((shape === "database" || shape === "cache") && vertical) return 12 * (1 - Math.sqrt(1 - (offset / (w / 2)) ** 2));
  if (shape === "gateway" && !vertical) return (16 * Math.abs(offset)) / (h / 2);
  if (shape === "bucket" && !vertical) return (14 * (h / 2 + offset)) / h;
  return 0;
}

export function drawShape(shape: Shape, x: number, y: number, w: number, h: number, fill: string): { markup: string; textShift: number } {
  const line = `fill="${fill}" stroke="#1e1e1e" stroke-width="1.3"`;
  const rect = (dx = 0, dy = 0, rx = 14, extra = "") =>
    `<rect x="${x + dx}" y="${y + dy}" width="${w}" height="${h}" rx="${rx}" ${line}${extra}/>`;
  switch (shape) {
    case "database":
    case "cache":
      return {
        markup:
          `<path d="M${x} ${y + 12}v${h - 24}c0 16 ${w} 16 ${w} 0v${-(h - 24)}" ${line}/>` +
          `<ellipse cx="${x + w / 2}" cy="${y + 12}" rx="${w / 2}" ry="12" ${line}/>`,
        textShift: 9,
      };
    case "queue":
      return {
        markup:
          `<path d="M${x + 12} ${y}h${w - 24}c16 0 16 ${h} 0 ${h}h${-(w - 24)}c-16 0 -16 ${-h} 0 ${-h}z" ${line}/>` +
          `<path d="M${x + w - 12} ${y}c-10 0 -10 ${h} 0 ${h}" fill="none" stroke="#1e1e1e" stroke-width="1.4"/>`,
        textShift: 0,
      };
    case "bucket":
      return {
        markup:
          `<path d="M${x} ${y + 10}l14 ${h - 16}c4 8 ${w - 32} 8 ${w - 28} 0l14 ${-(h - 16)}" ${line}/>` +
          `<ellipse cx="${x + w / 2}" cy="${y + 10}" rx="${w / 2}" ry="10" ${line}/>`,
        textShift: 7,
      };
    case "browser":
      return {
        markup:
          rect(0, 0, 12) +
          `<path d="M${x} ${y + 17}h${w}" stroke="#1e1e1e" stroke-width="1.2"/>` +
          [w - 40, w - 28, w - 16].map((dx) => `<circle cx="${x + dx}" cy="${y + 9}" r="3.2" fill="none" stroke="#1e1e1e" stroke-width="1.2"/>`).join(""),
        textShift: 8,
      };
    case "mobile":
      return {
        markup:
          rect(0, 0, 24, "") +
          `<rect x="${x + w / 2 - 24}" y="${y + 6}" width="48" height="5" rx="2.5" fill="#1e1e1e" opacity="0.75"/>`,
        textShift: 5,
      };
    case "gateway":
      return {
        markup: `<path d="M${x} ${y + h / 2}L${x + 16} ${y}H${x + w - 16}L${x + w} ${y + h / 2}L${x + w - 16} ${y + h}H${x + 16}Z" ${line} stroke-linejoin="round"/>`,
        textShift: 0,
      };
    case "worker":
      return {
        markup: rect(7, -7, 12, ` opacity="0.55"`) + rect(3.5, -3.5, 12, ` opacity="0.8"`) + rect(0, 0, 12),
        textShift: 0,
      };
    case "external":
      return { markup: rect(0, 0, 14, ` stroke-dasharray="7 5"`), textShift: 0 };
    default:
      return { markup: rect(), textShift: 0 };
  }
}

// 20 x 20 line drawings.
const ICONS: Record<Icon, string> = {
  gear: `<circle cx="10" cy="10" r="3"/><path d="M10 2v3M10 15v3M2 10h3M15 10h3M4.3 4.3l2.2 2.2M13.5 13.5l2.2 2.2M4.3 15.7l2.2-2.2M13.5 6.5l2.2-2.2"/>`,
  bolt: `<path d="M11.5 2L4.5 11.5H10L8.5 18L15.5 8.5H10Z"/>`,
  search: `<circle cx="8.5" cy="8.5" r="5"/><path d="M12.5 12.5L17 17"/>`,
  phone: `<rect x="6" y="2" width="8" height="16" rx="2"/><path d="M9 15h2"/>`,
  person: `<circle cx="10" cy="6.5" r="3.5"/><path d="M3.5 17c.5-4 3.3-5.5 6.5-5.5s6 1.500 6.500 5.500"/>`,
  window: `<rect x="2" y="4" width="16" height="12" rx="2"/><path d="M2 8h16"/>`,
  route: `<path d="M3 10h5M8 10c3 0 3-5 6-5h3M8 10c3 0 3 5 6 5h3M15 3l2 2-2 2M15 13l2 2-2 2"/>`,
  cloud: `<path d="M6 15h9a3 3 0 0 0 .3-6A5 5 0 0 0 5.6 8 3.6 3.6 0 0 0 6 15Z"/>`,
  globe: `<circle cx="10" cy="10" r="7.5"/><path d="M2.500 10h15M10 2.500c4 4 4 11 0 15M10 2.500c-4 4-4 11 0 15"/>`,
  clock: `<circle cx="10" cy="10" r="7.5"/><path d="M10 5.500V10l3 2"/>`,
  shield: `<path d="M10 2.500l6.500 2.500v4.500c0 4-2.800 6.800-6.500 8-3.700-1.200-6.500-4-6.500-8V5Z"/><path d="M7 10l2 2 4-4"/>`,
  chart: `<path d="M3 17h14M5 14v-4M10 14V5M15 14V8"/>`,
  spark: `<path d="M10 2.500l1.800 5.700 5.700 1.800-5.700 1.800L10 17.500l-1.800-5.700L2.500 10l5.700-1.800Z"/>`,
  bell: `<path d="M5 14V9a5 5 0 0 1 10 0v5l1.500 1.500h-13ZM8.500 17.500h3"/>`,
  card: `<rect x="2.500" y="5" width="15" height="10.500" rx="2"/><path d="M2.500 8.500h15M5.500 12.500h4"/>`,
  trash: `<path d="M4 6h12M8 6V4h4v2M6 6l.8 11h6.4L14 6M8.700 9v5M11.300 9v5"/>`,
  lock: `<rect x="4.500" y="9" width="11" height="8" rx="1.500"/><path d="M7 9V6.500a3 3 0 0 1 6 0V9"/>`,
  map: `<path d="M10 18s6-5.500 6-10a6 6 0 0 0-12 0c0 4.500 6 10 6 10Z"/><circle cx="10" cy="8" r="2.200"/>`,
  file: `<path d="M5 2.500h7l4 4v11H5ZM12 2.500v4h4M8 11h5M8 14h5"/>`,
};

/** A round badge on the box's top-left corner, clear of the centred text. */
export function drawIcon(icon: Icon, x: number, y: number): string {
  return (
    `<circle cx="${x + 18}" cy="${y + 6}" r="15" fill="#ffffff" stroke="#1e1e1e" stroke-width="1.5"/>` +
    `<g transform="translate(${x + 8} ${y - 4})" fill="none" stroke="#1e1e1e" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[icon]}</g>`
  );
}
