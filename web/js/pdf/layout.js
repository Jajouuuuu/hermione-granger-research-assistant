import { openDocument, placeItem } from "./pdfjs.js";

const DOI_RE = /\b(10\.\d{4,9}\/[^\s"<>]+)/i;
const CAPTION_RE = /^(fig\.?|figure|table|tableau|tab\.|abb\.|abbildung|tabel|tabelle|figura|tabela)\s*\d+/i;
const REFERENCE_HEADINGS =
  /^\s*(references?|literature cited|bibliograph(y|ie)|références( bibliographiques)?|works cited|literatur(verzeichnis)?|referências( bibliográficas)?|literatuur(lijst)?|referenties)\s*:?\s*$/i;
const MARGIN_RATIO = 0.1;
const PRIVATE = /[-�]/g;

export function findDoi(text) {
  const match = (text || "").match(DOI_RE);
  return match ? match[1].replace(/[.,;)\]}]+$/, "") : "";
}

function joinText(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (/[A-Za-zÀ-ÿ]-$/.test(a) && /^[a-zà-ÿ]/.test(b)) return a.slice(0, -1) + b;
  return `${a} ${b}`;
}

function clean(text) {
  return text.replace(PRIVATE, "").replace(/\s+/g, " ").trim();
}

function fontInfo(page, fontName, styles) {
  let name = styles[fontName]?.fontFamily || "";
  try {
    if (page.commonObjs.has(fontName)) {
      const font = page.commonObjs.get(fontName);
      name = `${font?.name || ""} ${name}`;
      if (font?.bold || font?.black) return true;
    }
  } catch {}
  return /bold|black|heavy|semibold|demi|,b\b|-b\b|\bbd\b/i.test(name);
}

function buildLines(page, viewport, content) {
  const lines = [];
  let line = null;
  const finish = () => {
    if (line && line.text.trim()) {
      let best = 0;
      for (const [size, n] of line.sizes) if (n > (line.sizes.get(best) || 0)) best = size;
      line.size = best || line.size;
      line.bold = line.chars ? line.boldChars / line.chars > 0.6 : false;
      line.text = line.text.trim();
      lines.push(line);
    }
    line = null;
  };
  for (const item of content.items) {
    if (typeof item.str !== "string") continue;
    const str = item.str;
    if (!str.trim()) {
      if (line && str.length) line.text += " ";
      if (item.hasEOL) finish();
      continue;
    }
    const box = placeItem(viewport, item);
    if (!box.horizontal || box.size < 2) {
      if (item.hasEOL) finish();
      continue;
    }
    const bold = fontInfo(page, item.fontName, content.styles);
    const size = Math.round(box.size * 10) / 10;
    if (line) {
      const sameRow = Math.abs(box.base - line.base) < Math.max(line.size, size) * 0.45 || (box.y0 < line.y1 && box.y1 > line.y0 && size < line.size * 0.85);
      const forward = box.x0 >= line.x1 - Math.max(size, line.size) * 0.6 && box.x0 - line.x1 < Math.max(size, line.size) * 2.5;
      if (!sameRow || !forward) finish();
    }
    if (!line) {
      line = { x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y1, base: box.base, size, text: "", sizes: new Map(), chars: 0, boldChars: 0 };
    } else {
      const gap = box.x0 - line.x1;
      if (gap > size * 0.12 && !/\s$/.test(line.text) && !/^\s/.test(str)) line.text += " ";
      line.x1 = Math.max(line.x1, box.x1);
      line.y0 = Math.min(line.y0, box.y0);
      line.y1 = Math.max(line.y1, box.y1);
    }
    line.text += str;
    const n = str.trim().length;
    line.sizes.set(size, (line.sizes.get(size) || 0) + n);
    line.chars += n;
    if (bold) line.boldChars += n;
    if (item.hasEOL) finish();
  }
  finish();
  return lines;
}

function continues(block, ln) {
  const last = block.last;
  const size = Math.max(block.size, ln.size);
  if (Math.abs(block.size - ln.size) > 0.6 || block.bold !== ln.bold) return false;
  const gap = ln.y0 - last.y1;
  if (gap < -size * 0.6 || gap > size * 0.8) return false;
  if (ln.x0 > block.x1 - size || ln.x1 < block.x0 + size) return false;
  const sameLeft = Math.abs(ln.x0 - block.x0) < size * 1.6;
  const centered = Math.abs((ln.x0 + ln.x1) / 2 - (block.x0 + block.x1) / 2) < size * 1.2;
  if (!sameLeft && !centered) return false;
  const width = block.x1 - block.x0;
  const ended = /[.:!?]["»”)]?$/.test(last.text);
  if (ended && block.lines > 1 && last.x1 - last.x0 < width * 0.8) return false;
  if (ended && ln.x0 > block.x0 + size * 0.6) return false;
  return true;
}

function buildBlocks(lines) {
  const blocks = [];
  let block = null;
  for (const ln of lines) {
    if (block && continues(block, ln)) {
      block.text = joinText(block.text, ln.text);
      block.x0 = Math.min(block.x0, ln.x0);
      block.x1 = Math.max(block.x1, ln.x1);
      block.y1 = Math.max(block.y1, ln.y1);
      block.y0 = Math.min(block.y0, ln.y0);
      block.lines += 1;
      block.chars += ln.chars;
      block.last = ln;
    } else {
      block = { x0: ln.x0, x1: ln.x1, y0: ln.y0, y1: ln.y1, size: ln.size, bold: ln.bold, text: ln.text, lines: 1, chars: ln.chars, last: ln };
      blocks.push(block);
    }
  }
  return blocks;
}

export async function extractLayout(source, { onProgress } = {}) {
  const pdf = await openDocument(source);
  try {
    const pages = [];
    const raw = [];
    const sizeWeights = new Map();
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      pages.push({ width: viewport.width, height: viewport.height });
      const content = await page.getTextContent();
      try {
        await page.getOperatorList();
      } catch {}
      for (const block of buildBlocks(buildLines(page, viewport, content))) {
        block.text = clean(block.text);
        if (block.text.length < 2) continue;
        sizeWeights.set(block.size, (sizeWeights.get(block.size) || 0) + block.text.length);
        raw.push({ page: number, block });
      }
      page.cleanup();
      onProgress?.(number, pdf.numPages);
    }

    let bodySize = 10;
    let best = 0;
    for (const [size, weight] of sizeWeights) if (weight > best) [bodySize, best] = [size, weight];

    const paragraphs = [];
    const counters = new Map();
    let inReferences = false;
    for (const { page: number, block } of raw) {
      const page = pages[number - 1];
      const { text } = block;
      const words = text.split(/\s+/).length;
      const top = block.y0 / page.height;
      const bottom = block.y1 / page.height;
      if ((bottom < MARGIN_RATIO || top > 1 - MARGIN_RATIO) && words < 12) continue;
      if (words <= 2 && /^[\d\s\-–/.]+$/.test(text)) continue;

      let kind;
      if (REFERENCE_HEADINGS.test(text)) {
        kind = "heading";
        inReferences = true;
      } else if (CAPTION_RE.test(text)) {
        kind = "caption";
      } else if (words <= 18 && (block.size > bodySize + 0.4 || (block.bold && block.lines <= 2))) {
        kind = "heading";
        if (inReferences && block.size > bodySize + 0.4) inReferences = false;
      } else {
        kind = inReferences ? "reference" : "body";
      }

      const n = (counters.get(number) || 0) + 1;
      counters.set(number, n);
      const round = (v) => Math.round(v * 1e5) / 1e5;
      paragraphs.push({
        id: `p${number}-${n}`,
        index: paragraphs.length,
        page: number,
        kind,
        text,
        box: [
          round(Math.max(0, block.x0 / page.width)),
          round(Math.max(0, block.y0 / page.height)),
          round(Math.min(1, block.x1 / page.width)),
          round(Math.min(1, block.y1 / page.height)),
        ],
      });
    }

    let pdfTitle = "";
    try {
      pdfTitle = ((await pdf.getMetadata())?.info?.Title || "").trim();
    } catch {}
    return {
      pages,
      paragraphs,
      pdf_title: pdfTitle,
      doi: findDoi(paragraphs.filter((p) => p.page <= 2).map((p) => p.text).join(" ")),
    };
  } finally {
    pdf.destroy();
  }
}

export function referencesText(layout) {
  return layout.paragraphs.filter((p) => p.kind === "reference").map((p) => p.text).join("\n");
}

export function layoutText(layout) {
  const lines = [];
  let page = 0;
  for (const paragraph of layout.paragraphs) {
    if (paragraph.page !== page) {
      page = paragraph.page;
      lines.push(`\n=== Page ${page} ===`);
    }
    lines.push(paragraph.text);
  }
  return lines.join("\n").trim();
}

export async function plainText(source, maxChars = 200_000) {
  const pdf = await openDocument(source);
  try {
    let text = "";
    for (let number = 1; number <= pdf.numPages && text.length < maxChars; number += 1) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      text += `\n=== Page ${number} ===\n${content.items.map((i) => (i.str || "") + (i.hasEOL ? "\n" : "")).join("")}`;
      page.cleanup();
    }
    return text.slice(0, maxChars).trim();
  } finally {
    pdf.destroy();
  }
}
