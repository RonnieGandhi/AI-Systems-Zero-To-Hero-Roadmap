"use client";

import Link from "@/components/link";
import React, { type ReactNode } from "react";
import { buildLinkRegex, getInternalLinkEntries, type InternalLinkEntry, type LinkSection } from "./registry";
import { useInternalLinkContext } from "./context";

type TextMatch = {
  start: number;
  end: number;
  href: string;
  label: string;
};

type OrderHref = { href: string; slug?: string };

const orderHrefCacheBySection = new Map<LinkSection, Map<number, OrderHref>>();

function getOrderHrefMap(section: LinkSection): Map<number, OrderHref> {
  const cached = orderHrefCacheBySection.get(section);
  if (cached) return cached;
  const map = new Map<number, OrderHref>();
  for (const entry of getInternalLinkEntries(section)) {
    const m = /^#(\d+)$/.exec(entry.text);
    if (m) map.set(parseInt(m[1], 10), { href: entry.href, slug: entry.slug });
  }
  orderHrefCacheBySection.set(section, map);
  return map;
}

/** Descriptive label + (#N) — e.g. "Full payment processing (#24)" */
const PHRASE_WITH_REF =
  /([A-Za-z](?:[^\n(]|\/(?!#\d))(?:[^(\n]|\/(?!#\d))*?)\s*\(#(\d+)\)(?!\s*,\s*#)/g;

/** Parenthetical ref — e.g. "(#24)" or the (#N) tail after bold text */
const PAREN_REF = /\(#(\d+)\)(?!\s*,\s*#)/g;

function findProblemReferenceMatches(text: string, section: LinkSection, excludeSlug?: string): TextMatch[] {
  const orderMap = getOrderHrefMap(section);
  const raw: TextMatch[] = [];

  for (const match of text.matchAll(PHRASE_WITH_REF)) {
    if (match.index === undefined) continue;
    const order = parseInt(match[2], 10);
    const info = orderMap.get(order);
    if (!info || info.slug === excludeSlug) continue;
    raw.push({
      start: match.index,
      end: match.index + match[0].length,
      href: info.href,
      label: match[0],
    });
  }

  for (const match of text.matchAll(PAREN_REF)) {
    if (match.index === undefined) continue;
    const order = parseInt(match[1], 10);
    const info = orderMap.get(order);
    if (!info || info.slug === excludeSlug) continue;
    raw.push({
      start: match.index,
      end: match.index + match[0].length,
      href: info.href,
      label: match[0],
    });
  }

  return raw;
}

function findRegistryMatches(text: string, entries: InternalLinkEntry[], excludeSlug?: string): TextMatch[] {
  const raw: TextMatch[] = [];

  for (const entry of entries) {
    if (entry.slug && entry.slug === excludeSlug) continue;

    const regex = buildLinkRegex(entry);
    regex.lastIndex = 0;
    for (const match of text.matchAll(regex)) {
      if (match.index === undefined) continue;
      raw.push({
        start: match.index,
        end: match.index + match[0].length,
        href: entry.href,
        label: match[0],
      });
    }
  }

  return raw;
}

function pickNonOverlapping(raw: TextMatch[]): TextMatch[] {
  raw.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);

  const picked: TextMatch[] = [];
  for (const m of raw) {
    const overlaps = picked.some((p) => !(m.end <= p.start || m.start >= p.end));
    if (!overlaps) picked.push(m);
  }

  picked.sort((a, b) => a.start - b.start);
  return picked;
}

function findMatches(text: string, entries: InternalLinkEntry[], section: LinkSection, excludeSlug?: string): TextMatch[] {
  const raw = [
    ...findProblemReferenceMatches(text, section, excludeSlug),
    ...findRegistryMatches(text, entries, excludeSlug),
  ];
  return pickNonOverlapping(raw);
}

export function linkifyPlainText(
  text: string,
  excludeSlug?: string,
  section: LinkSection = "system-design",
): ReactNode {
  if (!text) return text;

  const entries = getInternalLinkEntries(section);
  const matches = findMatches(text, entries, section, excludeSlug);
  if (matches.length === 0) return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;

  for (const m of matches) {
    if (m.start > cursor) nodes.push(text.slice(cursor, m.start));
    nodes.push(
      <Link
        prefetch={false}
        key={`${m.start}-${m.href}`}
        href={m.href}
        className="content-internal-link"
        title={`Go to ${m.label}`}
      >
        {m.label}
      </Link>,
    );
    cursor = m.end;
  }

  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes.length === 1 ? nodes[0] : <React.Fragment>{nodes}</React.Fragment>;
}

export function useLinkifyPlainText(text: string): ReactNode {
  const { excludeSlug, section } = useInternalLinkContext();
  return linkifyPlainText(text, excludeSlug, section);
}
