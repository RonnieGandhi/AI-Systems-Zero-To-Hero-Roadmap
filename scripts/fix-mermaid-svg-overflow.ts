#!/usr/bin/env tsx
/**
 * Mermaid CLI exports HTML labels as SVG foreignObject elements. In some
 * browsers the foreignObject viewport clips text if the runtime font metrics
 * are even slightly wider than the font Mermaid used while measuring.
 *
 * This post-process keeps the generated diagrams as static SVGs, but makes
 * label viewports overflow-visible and adds a small root viewBox gutter so
 * labels near the image edge do not get shaved off.
 */

import { readdirSync, readFileSync, writeFileSync } from "fs";
import { join, resolve } from "path";

const ROOT = resolve(__dirname, "..");
const DIAGRAMS_DIR = join(ROOT, "web", "public", "diagrams");
const SVG_GUTTER = 24;

function addAttribute(tag: string, name: string, value: string): string {
  const attrPattern = new RegExp(`\\s${name}="[^"]*"`, "i");
  if (attrPattern.test(tag)) {
    return tag.replace(attrPattern, ` ${name}="${value}"`);
  }
  return tag.replace(/>$/, ` ${name}="${value}">`);
}

function addStyleDeclaration(style: string | undefined, declaration: string): string {
  if (!style?.trim()) return declaration;
  const [property] = declaration.split(":");
  const propertyPattern = new RegExp(`(^|;)\\s*${property}\\s*:[^;]*`, "i");
  if (propertyPattern.test(style)) {
    return style.replace(propertyPattern, `$1${declaration}`);
  }
  return `${style.replace(/;\s*$/, "")}; ${declaration}`;
}

function patchRootSvg(svg: string): string {
  return svg.replace(/<svg\b[^>]*>/i, (tag) => {
    const alreadyPadded = /\sdata-mermaid-overflow-fixed="true"/i.test(tag);
    let next = addAttribute(tag, "overflow", "visible");
    next = addAttribute(next, "data-mermaid-overflow-fixed", "true");

    next = next.replace(/\sstyle="([^"]*)"/i, (_match, style) => {
      return ` style="${addStyleDeclaration(style, "overflow: visible")}"`;
    });
    if (!/\sstyle="/i.test(next)) {
      next = next.replace(/>$/, ' style="overflow: visible">');
    }

    const viewBoxMatch = next.match(/\sviewBox="([^"]+)"/i);
    if (viewBoxMatch && !alreadyPadded) {
      const parts = viewBoxMatch[1].trim().split(/\s+/).map(Number);
      if (parts.length === 4 && parts.every(Number.isFinite)) {
        const [x, y, width, height] = parts;
        const padded = [
          x - SVG_GUTTER,
          y - SVG_GUTTER,
          width + SVG_GUTTER * 2,
          height + SVG_GUTTER * 2,
        ].join(" ");
        next = next.replace(/\sviewBox="[^"]+"/i, ` viewBox="${padded}"`);

        const widthMatch = next.match(/\swidth="([0-9.]+)"/i);
        if (widthMatch) {
          next = next.replace(/\swidth="[0-9.]+"/i, ` width="${Number(widthMatch[1]) + SVG_GUTTER * 2}"`);
        }

        const heightMatch = next.match(/\sheight="([0-9.]+)"/i);
        if (heightMatch) {
          next = next.replace(/\sheight="[0-9.]+"/i, ` height="${Number(heightMatch[1]) + SVG_GUTTER * 2}"`);
        }
      }
    }

    return next;
  });
}

function patchForeignObjects(svg: string): string {
  return svg
    .replace(/<foreignObject\b[^>]*>/gi, (tag) => {
      let next = addAttribute(tag, "overflow", "visible");
      next = next.replace(/\sstyle="([^"]*)"/i, (_match, style) => {
        return ` style="${addStyleDeclaration(style, "overflow: visible")}"`;
      });
      if (!/\sstyle="/i.test(next)) {
        next = next.replace(/>$/, ' style="overflow: visible">');
      }
      return next;
    })
    .replace(
      /(<foreignObject\b[^>]*>\s*<div\b[^>]*?)\sstyle="([^"]*)"/gi,
      (_match, prefix, style) => `${prefix} style="${addStyleDeclaration(style, "overflow: visible")}"`
    );
}

function patchSvg(svg: string): string {
  return patchRootSvg(patchForeignObjects(svg));
}

let changed = 0;

for (const file of readdirSync(DIAGRAMS_DIR)) {
  if (!file.endsWith(".svg")) continue;

  const path = join(DIAGRAMS_DIR, file);
  const before = readFileSync(path, "utf8");
  const after = patchSvg(before);

  if (after !== before) {
    writeFileSync(path, after, "utf8");
    changed++;
  }
}

console.log(`Patched ${changed} Mermaid SVG diagram(s).`);
