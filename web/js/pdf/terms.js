import { placeItem } from "./pdfjs.js";

function foldToken(text) {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
}

async function pageTokens(page) {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const words = [];
  let lineKey = 0;
  let lastBase = null;
  for (const item of content.items) {
    if (!item.str || !item.str.trim()) {
      if (item.hasEOL) lineKey += 1;
      continue;
    }
    const box = placeItem(viewport, item);
    if (!box.horizontal) continue;
    if (lastBase !== null && Math.abs(box.base - lastBase) > box.size * 0.45) lineKey += 1;
    lastBase = box.base;
    const per = (box.x1 - box.x0) / Math.max(item.str.length, 1);
    for (const match of item.str.matchAll(/\S+/g)) {
      const x0 = box.x0 + match.index * per;
      words.push({ word: match[0], rect: [x0, box.y0, x0 + match[0].length * per, box.y1], line: lineKey });
    }
    if (item.hasEOL) lineKey += 1;
  }
  const tokens = [];
  for (let i = 0; i < words.length; i += 1) {
    let { word } = words[i];
    const rects = [words[i].rect];
    const next = words[i + 1];
    if (word.endsWith("-") && next && next.line !== words[i].line && /^[a-zà-ÿ]/.test(next.word)) {
      word = word.slice(0, -1) + next.word;
      rects.push(next.rect);
      i += 1;
    }
    const token = foldToken(word);
    if (token) tokens.push({ token, rects });
  }
  return { tokens, width: viewport.width, height: viewport.height };
}

function lineBoxes(rects) {
  const lines = [];
  for (const [x0, y0, x1, y1] of rects) {
    const box = lines.find((b) => Math.abs(b[1] - y0) < 2 && Math.abs(b[3] - y1) < 2 && x0 - b[2] < 20);
    if (box) {
      box[0] = Math.min(box[0], x0);
      box[1] = Math.min(box[1], y0);
      box[2] = Math.max(box[2], x1);
      box[3] = Math.max(box[3], y1);
    } else lines.push([x0, y0, x1, y1]);
  }
  return lines;
}

const cache = new WeakMap();

export async function locateTerm(pdf, term, limit = 300) {
  const wanted = term
    .split(/[\s/]+/)
    .map(foldToken)
    .filter(Boolean);
  if (!wanted.length) return [];
  const last = wanted[wanted.length - 1];
  const variants = new Set([last, `${last}s`, `${last}es`]);
  if (last.endsWith("s")) variants.add(last.slice(0, -1));

  if (!cache.has(pdf)) cache.set(pdf, new Map());
  const pagesCache = cache.get(pdf);
  const marks = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    if (!pagesCache.has(number)) pagesCache.set(number, pdf.getPage(number).then(pageTokens));
    const { tokens, width, height } = await pagesCache.get(number);
    const n = wanted.length;
    for (let i = 0; i + n <= tokens.length; i += 1) {
      let ok = true;
      for (let k = 0; k < n - 1; k += 1) if (tokens[i + k].token !== wanted[k]) ok = false;
      if (!ok || !variants.has(tokens[i + n - 1].token)) continue;
      const rects = tokens.slice(i, i + n).flatMap((t) => t.rects);
      for (const [x0, y0, x1, y1] of lineBoxes(rects)) {
        const r = (v) => Math.round(v * 1e5) / 1e5;
        marks.push({ page: number, box: [r(x0 / width), r(y0 / height), r(x1 / width), r(y1 / height)] });
      }
      if (marks.length >= limit) return marks;
    }
  }
  return marks;
}
