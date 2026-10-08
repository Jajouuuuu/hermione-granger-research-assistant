import re
import unicodedata
from collections import Counter
from pathlib import Path

import pymupdf

DOI_RE = re.compile(r"\b(10\.\d{4,9}/[^\s\"<>]+)", re.IGNORECASE)
CAPTION_RE = re.compile(r"^(fig\.?|figure|table|tableau|tab\.)\s*\d+", re.IGNORECASE)
REFERENCE_HEADINGS = re.compile(
    r"^\s*(references?|literature cited|bibliograph(y|ie)|références( bibliographiques)?|works cited)\s*:?\s*$",
    re.IGNORECASE,
)
MARGIN_RATIO = 0.1


def _join_lines(lines: list[str]) -> str:
    text = ""
    for line in lines:
        line = line.strip()
        if not line:
            continue
        if not text:
            text = line
        elif text.endswith("-") and len(text) > 1 and text[-2].isalpha() and line[:1].islower():
            text = text[:-1] + line
        else:
            text = f"{text} {line}"
    text = re.sub(r"[\ue000-\uf8ff\ufffd]", "", text)
    return re.sub(r"\s+", " ", text).strip()


def _block_info(block: dict) -> dict | None:
    lines = []
    sizes = Counter()
    bold = 0
    total = 0
    for line in block.get("lines", []):
        parts = []
        for span in line.get("spans", []):
            t = span.get("text", "")
            parts.append(t)
            n = len(t.strip())
            sizes[round(span.get("size", 0), 1)] += n
            total += n
            if span.get("flags", 0) & 16 or "bold" in span.get("font", "").lower():
                bold += n
        lines.append("".join(parts))
    text = _join_lines(lines)
    if len(text) < 2 or total == 0:
        return None
    return {
        "bbox": list(block["bbox"]),
        "text": text,
        "lines": len(lines),
        "size": sizes.most_common(1)[0][0],
        "bold": bold / total > 0.6,
    }


def _mergeable(prev: dict, cur: dict) -> bool:
    if abs(prev["size"] - cur["size"]) > 0.3 or prev["bold"] != cur["bold"]:
        return False
    if prev["lines"] > 3 or cur["lines"] > 3:
        return False
    gap = cur["bbox"][1] - prev["bbox"][3]
    if gap < -1 or gap > prev["size"] * 0.9:
        return False
    same_left = abs(prev["bbox"][0] - cur["bbox"][0]) < 3
    prev_center = (prev["bbox"][0] + prev["bbox"][2]) / 2
    cur_center = (cur["bbox"][0] + cur["bbox"][2]) / 2
    same_center = abs(prev_center - cur_center) < 6
    return (same_left or same_center) and not prev["text"].endswith(".")


def _union(a: list[float], b: list[float]) -> list[float]:
    return [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]


def extract_layout(path: Path) -> dict:
    doc = pymupdf.open(path)
    pages = []
    raw: list[tuple[int, dict]] = []
    size_weights: Counter = Counter()

    for page_index, page in enumerate(doc):
        rect = page.rect
        pages.append({"width": rect.width, "height": rect.height})
        blocks = page.get_text("dict", flags=pymupdf.TEXTFLAGS_TEXT)["blocks"]
        infos = []
        for block in blocks:
            if block.get("type") != 0:
                continue
            info = _block_info(block)
            if not info:
                continue
            bbox = pymupdf.Rect(info["bbox"])
            if page.rotation:
                bbox = bbox * page.rotation_matrix
            info["bbox"] = [bbox.x0, bbox.y0, bbox.x1, bbox.y1]
            infos.append(info)

        merged: list[dict] = []
        for info in infos:
            if merged and _mergeable(merged[-1], info):
                prev = merged[-1]
                prev["text"] = _join_lines([prev["text"], info["text"]])
                prev["bbox"] = _union(prev["bbox"], info["bbox"])
                prev["lines"] += info["lines"]
            else:
                merged.append(info)

        for info in merged:
            size_weights[info["size"]] += len(info["text"])
            raw.append((page_index, info))

    body_size = size_weights.most_common(1)[0][0] if size_weights else 10.0
    paragraphs = []
    counters: Counter = Counter()
    in_references = False

    for page_index, info in raw:
        page = pages[page_index]
        x0, y0, x1, y1 = info["bbox"]
        text = info["text"]
        words = len(text.split())
        top, bottom = y0 / page["height"], y1 / page["height"]

        if (bottom < MARGIN_RATIO or top > 1 - MARGIN_RATIO) and words < 12:
            continue
        if words <= 2 and re.fullmatch(r"[\d\s\-–/.]+", text):
            continue

        if REFERENCE_HEADINGS.match(text):
            kind = "heading"
            in_references = True
        elif CAPTION_RE.match(text):
            kind = "caption"
        elif words <= 18 and (info["size"] > body_size + 0.4 or (info["bold"] and info["lines"] <= 2)):
            kind = "heading"
            if in_references and info["size"] > body_size + 0.4:
                in_references = False
        elif in_references:
            kind = "reference"
        else:
            kind = "body"

        counters[page_index] += 1
        paragraphs.append(
            {
                "id": f"p{page_index + 1}-{counters[page_index]}",
                "index": len(paragraphs),
                "page": page_index + 1,
                "kind": kind,
                "text": text,
                "box": [
                    round(max(0.0, x0 / page["width"]), 5),
                    round(max(0.0, y0 / page["height"]), 5),
                    round(min(1.0, x1 / page["width"]), 5),
                    round(min(1.0, y1 / page["height"]), 5),
                ],
            }
        )

    metadata = doc.metadata or {}
    doc.close()
    return {
        "pages": pages,
        "paragraphs": paragraphs,
        "pdf_title": (metadata.get("title") or "").strip(),
        "doi": find_doi(" ".join(p["text"] for p in paragraphs if p["page"] <= 2)),
    }


def find_doi(text: str) -> str:
    match = DOI_RE.search(text or "")
    if not match:
        return ""
    return match.group(1).rstrip(".,;)]}")


def references_text(layout: dict) -> str:
    return "\n".join(p["text"] for p in layout["paragraphs"] if p["kind"] == "reference")


def _fold_token(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"^[^a-z0-9]+|[^a-z0-9]+$", "", text)


def _page_tokens(page: pymupdf.Page) -> list[tuple[str, list[tuple[float, float, float, float]], tuple[int, int]]]:
    words = page.get_text("words")
    tokens = []
    i = 0
    while i < len(words):
        x0, y0, x1, y1, word, block, line, _ = words[i]
        rects = [(x0, y0, x1, y1)]
        nxt = words[i + 1] if i + 1 < len(words) else None
        if word.endswith("-") and nxt and (nxt[5], nxt[6]) != (block, line) and nxt[4][:1].islower():
            word = word[:-1] + nxt[4]
            rects.append(tuple(nxt[:4]))
            i += 1
        token = _fold_token(word)
        if token:
            tokens.append((token, rects, (block, line)))
        i += 1
    return tokens


def _line_boxes(rects: list[tuple[float, float, float, float]]) -> list[list[float]]:
    lines: list[list[float]] = []
    for x0, y0, x1, y1 in rects:
        for box in lines:
            if abs(box[1] - y0) < 2 and abs(box[3] - y1) < 2 and x0 - box[2] < 20:
                box[0], box[1], box[2], box[3] = min(box[0], x0), min(box[1], y0), max(box[2], x1), max(box[3], y1)
                break
        else:
            lines.append([x0, y0, x1, y1])
    return lines


def locate_term(path: Path, term: str, limit: int = 300) -> list[dict]:
    wanted = [t for t in (_fold_token(w) for w in re.split(r"[\s/]+", term)) if t]
    if not wanted:
        return []
    last = wanted[-1]
    variants = {last, f"{last}s", f"{last}es"}
    if last.endswith("s"):
        variants.add(last[:-1])

    marks = []
    doc = pymupdf.open(path)
    for page_index, page in enumerate(doc):
        width, height = page.rect.width, page.rect.height
        tokens = _page_tokens(page)
        n = len(wanted)
        for i in range(len(tokens) - n + 1):
            window = tokens[i : i + n]
            if [t[0] for t in window[:-1]] != wanted[:-1] or window[-1][0] not in variants:
                continue
            rects = [r for t in window for r in t[1]]
            if page.rotation:
                rects = [tuple(pymupdf.Rect(r) * page.rotation_matrix) for r in rects]
            for x0, y0, x1, y1 in _line_boxes(rects):
                marks.append(
                    {
                        "page": page_index + 1,
                        "box": [round(x0 / width, 5), round(y0 / height, 5), round(x1 / width, 5), round(y1 / height, 5)],
                    }
                )
            if len(marks) >= limit:
                doc.close()
                return marks
    doc.close()
    return marks
