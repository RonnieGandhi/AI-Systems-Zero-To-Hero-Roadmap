"""
Dev-only UML ASCII layout helper for machine-coding problem diagrams.

IMPORTANT: This helper performs WHITESPACE-ONLY layout. All semantic content
(class names, fields, methods, relationships, notes) is authored by hand in the
per-problem spec. This file only pads boxes to a uniform width and joins them
into aligned columns/tiers, then injects the result into the target .tsx by
replacing a `@@UML@@` sentinel inside the class-diagram AsciiDiagram literal.

Usage (from a Python heredoc):

    import sys; sys.path.insert(0, "scripts")
    from _uml_layout import Box, hstack, vstack, indent, bus, inject

    lot = Box("ParkingLot", stereotype="«singleton»",
              fields=["- floors: List<Floor>"],
              methods=["+ parkVehicle(v): Ticket"])
    ...
    diagram = vstack(title, blank, indent(hstack([a,b,c], gap=8)[0], 2), ...)
    inject("content/machine-coding/problems/01-parking-lot.tsx", diagram)
"""
from __future__ import annotations


def _disp(s: str) -> int:
    return len(s)


class Box:
    def __init__(self, name, fields=None, methods=None, stereotype=None, width=None):
        self.name = name
        self.stereotype = stereotype
        self.fields = fields or []
        self.methods = methods or []
        self._forced = width
        self.w = self._compute_width()

    def _compute_width(self):
        cand = [_disp(self.name)]
        if self.stereotype:
            cand.append(_disp(self.stereotype))
        for x in self.fields + self.methods:
            cand.append(_disp(x) + 1)  # leading space
        inner = max(cand) + 2
        if self._forced:
            inner = max(inner, self._forced)
        return inner + 2  # plus the two border columns

    def render(self):
        inner = self.w - 2
        def center(t):
            pad = inner - _disp(t)
            l = pad // 2
            return " " * l + t + " " * (pad - l)
        def left(t):
            t = " " + t
            return t + " " * (inner - _disp(t))
        top = "┌" + "─" * inner + "┐"
        mid = "├" + "─" * inner + "┤"
        bot = "└" + "─" * inner + "┘"
        out = [top]
        if self.stereotype:
            out.append("│" + center(self.stereotype) + "│")
        out.append("│" + center(self.name) + "│")
        out.append(mid)
        for f in self.fields:
            out.append("│" + left(f) + "│")
        if self.methods:
            if self.fields:
                out.append(mid)
            for m in self.methods:
                out.append("│" + left(m) + "│")
        out.append(bot)
        return out


def _as_lines(block):
    if isinstance(block, Box):
        return block.render()
    return list(block)


def hstack(blocks, gap=8):
    """Place blocks side by side. Returns (lines, centers) where centers are the
    absolute x of each block's horizontal midpoint in the composed output."""
    rendered = [_as_lines(b) for b in blocks]
    widths = [max((_disp(l) for l in r), default=0) for r in rendered]
    height = max((len(r) for r in rendered), default=0)
    # pad each block to equal height and equal per-line width
    padded = []
    for r, w in zip(rendered, widths):
        rr = [ln + " " * (w - _disp(ln)) for ln in r]
        rr += [" " * w] * (height - len(rr))
        padded.append(rr)
    sep = " " * gap
    lines = [sep.join(p[i] for p in padded) for i in range(height)]
    centers = []
    x = 0
    for w in widths:
        centers.append(x + w // 2)
        x += w + gap
    return lines, centers


def vstack(*blocks):
    out = []
    for b in blocks:
        out.extend(_as_lines(b))
    return out


def indent(lines, n):
    pad = " " * n
    return [pad + ln if ln.strip() else ln for ln in _as_lines(lines)]


def put(width, items):
    """Build a single line with (x, text) items placed at x.

    The line auto-extends to fit the longest item so text is never truncated;
    `width` is only a minimum hint for left padding.
    """
    needed = width
    for x, text in items:
        needed = max(needed, x + len(text))
    row = [" "] * needed
    for x, text in items:
        for i, ch in enumerate(text):
            if 0 <= x + i < needed:
                row[x + i] = ch
    return "".join(row).rstrip()


def bus(parent_center, child_centers, down="▼"):
    """Horizontal distribution bus from a parent column to several children."""
    lo, hi = min(child_centers), max(child_centers)
    width = hi + 1
    line = [" "] * width
    for i in range(lo, hi + 1):
        line[i] = "─"
    for c in child_centers:
        line[c] = "┬"
    if lo <= parent_center <= hi:
        line[parent_center] = "┼" if parent_center in child_centers else "┴"
    line[lo] = "┌" if lo != parent_center else line[lo]
    line[hi] = "┐" if hi != parent_center else line[hi]
    busline = "".join(line)
    arrows = put(width, [(c, down) for c in child_centers])
    return [busline, arrows]


def up_rel(center, label="implements", dashed=True, height=4):
    """Draw a single vertical relationship line from child UP to parent interface/superclass.
    UML convention: arrow △ is at the TOP (ahead in the direction of the arrow) pointing
    into the parent, followed by the line (dashed for realization/implements, solid for extends).
    """
    ch = "┊" if dashed else "│"
    lines = []
    lines.append(" " * center + "△")
    mid = height // 2
    for r in range(1, height):
        if r == mid and label:
            text = f"{label} {ch}"
            lines.append(" " * max(0, center - len(label) - 1) + text)
        else:
            lines.append(" " * center + ch)
    return lines


def up_bus(parent_center, child_centers, label="implements", dashed=True, stem_height=3):
    """Horizontal bus where multiple children implement/extend a parent.
    Arrow △ is at the TOP (parent_center), followed by a stem line down to a bus,
    which distributes down to child centers.
    """
    ch = "┊" if dashed else "│"
    lines = []
    lines.append(" " * parent_center + "△")
    mid = stem_height // 2
    for r in range(1, stem_height):
        if r == mid and label:
            text = f"{label} {ch}"
            lines.append(" " * max(0, parent_center - len(label) - 1) + text)
        else:
            lines.append(" " * parent_center + ch)
    lo, hi = min(child_centers), max(child_centers)
    width = hi + 1
    busline = [" "] * width
    for i in range(lo, hi + 1):
        busline[i] = "─"
    for c in child_centers:
        busline[c] = "┬"
    if lo <= parent_center <= hi:
        busline[parent_center] = "┼" if parent_center in child_centers else "┴"
    busline[lo] = "┌" if lo != parent_center else busline[lo]
    busline[hi] = "┐" if hi != parent_center else busline[hi]
    lines.append("".join(busline).rstrip())

    drops = [" "] * width
    for c in child_centers:
        drops[c] = ch
    lines.append("".join(drops).rstrip())
    return lines



def inject(relpath, diagram_lines):
    """Replace the `@@UML@@` sentinel template literal in a .tsx with the diagram."""
    body = "\n" + "\n".join(l.rstrip() for l in diagram_lines).rstrip() + "\n"
    with open(relpath, encoding="utf-8") as fh:
        s = fh.read()
    sentinel = "`@@UML@@`"
    if sentinel not in s:
        raise SystemExit(f"sentinel {sentinel} not found in {relpath}")
    s = s.replace(sentinel, "`" + body + "`", 1)
    with open(relpath, "w", encoding="utf-8") as fh:
        fh.write(s)
    print(f"injected diagram ({len(diagram_lines)} lines) into {relpath}")


def check(relpath):
    """Print box-border column consistency for the first class diagram block."""
    with open(relpath, encoding="utf-8") as fh:
        s = fh.read()
    i = s.index("AsciiDiagram")
    start = s.index("`", i) + 1
    end = s.index("`", start)
    block = s[start:end]
    borders = set("│┌┐├┤└┘")
    from collections import Counter
    col = Counter()
    for ln in block.split("\n"):
        for j, ch in enumerate(ln):
            if ch in borders:
                col[j] += 1
    print("border columns:", dict(sorted(col.items())))
