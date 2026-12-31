#!/usr/bin/env python3
"""Zero-dependency validator for internal Markdown links and heading anchors."""

from __future__ import annotations

import re
import sys
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[2]
FENCE_RE = re.compile(r"```.*?```", re.DOTALL)
INLINE_CODE_RE = re.compile(r"`[^`\n]+`")
LINK_RE = re.compile(r"!?\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$", re.MULTILINE)
SKIP_PREFIXES = ("http://", "https://", "mailto:", "tel:", "//")


def strip_code(text: str) -> str:
    text = FENCE_RE.sub("", text)
    text = INLINE_CODE_RE.sub("", text)
    return text


def github_slug(heading: str) -> str:
    # Strip inline markdown links [text](url) -> text and emphasis/backticks
    h = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", heading)
    h = re.sub(r"[`*_~]", "", h)
    h = h.strip().lower()
    # GitHub strips punctuation (keeping unicode word chars, spaces, hyphens),
    # then converts each remaining space to a hyphen without collapsing.
    h = re.sub(r"[^\w\s-]", "", h, flags=re.UNICODE)
    h = h.replace(" ", "-")
    return h


def collect_anchors(md_path: Path, cache: dict[Path, set[str]]) -> set[str]:
    if md_path in cache:
        return cache[md_path]
    anchors: set[str] = set()
    counts: dict[str, int] = {}
    text = FENCE_RE.sub("", md_path.read_text(encoding="utf-8"))
    for match in HEADING_RE.finditer(text):
        base = github_slug(match.group(2))
        if not base:
            continue
        if base in counts:
            counts[base] += 1
            anchors.add(f"{base}-{counts[base]}")
        else:
            counts[base] = 0
            anchors.add(base)
    cache[md_path] = anchors
    return anchors


def main() -> int:
    md_files = sorted(
        p for p in ROOT.rglob("*.md") if ".git" not in p.parts
    )
    anchor_cache: dict[Path, set[str]] = {}
    errors: list[str] = []
    checked = 0

    for md_file in md_files:
        text = strip_code(md_file.read_text(encoding="utf-8"))
        for match in LINK_RE.finditer(text):
            raw_target = match.group(1).strip()
            if not raw_target or raw_target.startswith(SKIP_PREFIXES):
                continue
            checked += 1
            if "#" in raw_target:
                path_part, anchor = raw_target.split("#", 1)
                anchor = unquote(anchor)
            else:
                path_part, anchor = raw_target, ""
            path_part = unquote(path_part)

            target_path = md_file if not path_part else (md_file.parent / path_part).resolve()
            if not target_path.exists():
                rel_src = md_file.relative_to(ROOT)
                errors.append(f"BROKEN PATH: {rel_src} -> {raw_target}")
                continue

            if anchor and target_path.is_file() and target_path.suffix.lower() == ".md":
                anchors = collect_anchors(target_path, anchor_cache)
                if anchor not in anchors:
                    rel_src = md_file.relative_to(ROOT)
                    errors.append(f"BROKEN ANCHOR: {rel_src} -> {raw_target}")

    print(f"Scanned {len(md_files)} Markdown files, checked {checked} internal links.")
    if errors:
        print(f"Found {len(errors)} broken link(s):")
        for err in errors:
            print(f"  - {err}")
        return 1

    print("All internal links and heading anchors are valid.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
