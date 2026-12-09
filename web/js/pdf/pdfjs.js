import * as pdfjsLib from "../../vendor/pdfjs/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("../../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
export const FONTS_URL = new URL("../../vendor/pdfjs/standard_fonts/", import.meta.url).href;
export { pdfjsLib };

export async function openDocument(source) {
  const data = source instanceof Blob ? new Uint8Array(await source.arrayBuffer()) : new Uint8Array(source.slice(0));
  return pdfjsLib.getDocument({ data, standardFontDataUrl: FONTS_URL, isEvalSupported: false }).promise;
}

export function placeItem(viewport, item) {
  const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
  const size = Math.hypot(tx[2], tx[3]) || item.height || 0;
  const horizontal = Math.abs(tx[1]) <= Math.abs(tx[0]) * 0.05 + 0.01;
  const scaleX = Math.hypot(tx[0], tx[1]) / (Math.hypot(item.transform[0], item.transform[1]) || 1);
  const width = item.width * (Number.isFinite(scaleX) && scaleX > 0 ? scaleX : 1);
  return { x0: tx[4], x1: tx[4] + width, base: tx[5], y0: tx[5] - size * 0.82, y1: tx[5] + size * 0.22, size, horizontal };
}
