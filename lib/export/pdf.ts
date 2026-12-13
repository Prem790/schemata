import { PDFDocument, type PDFFont, type PDFPage, StandardFonts, rgb } from "pdf-lib";
import { DIAGRAM_LABELS } from "@/lib/uml/types";
import type { DesignDoc } from "./markdown";

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 50;
const INK = rgb(0.09, 0.09, 0.11);
const MUTED = rgb(0.42, 0.42, 0.46);

/**
 * The standard PDF fonts only have Latin characters (WinAnsi). Common symbols become ASCII and anything else that
 * can't be drawn is dropped, so a name with an unusual character never breaks the export.
 */
const REPLACE: Record<string, string> = { "→": "->", "←": "<-", "↔": "<->", "≤": "<=", "≥": ">=", "✓": "v", "✔": "v", "×": "x", "≈": "~", "‑": "-" };
const WINANSI_EXTRA = new Set([..."€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"]);
export function winAnsi(s: string): string {
  return [...s.replace(/[\t\r]+/g, " ")]
    .map((ch) => REPLACE[ch] ?? ch)
    .join("")
    .split("")
    .filter((ch) => {
      const c = ch.charCodeAt(0);
      return ch === "\n" || (c >= 32 && c <= 126) || (c >= 160 && c <= 255) || WINANSI_EXTRA.has(ch);
    })
    .join("");
}

/** A printable design: cover with the requirements, then one page per diagram (landscape for wide ones). */
export async function toPdf(doc: DesignDoc, pngs: Map<string, Uint8Array>): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(winAnsi(doc.spec.title));
  pdf.setCreator("Schemata (schemata.co.in)");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const { spec } = doc;
  const req = spec.requirements;

  // A simple flowing text writer for the first pages.
  let page = pdf.addPage(A4);
  let y = A4[1] - MARGIN;
  const width = A4[0] - 2 * MARGIN;
  const ensure = (h: number) => {
    if (y - h < MARGIN) {
      page = pdf.addPage(A4);
      y = A4[1] - MARGIN;
    }
  };
  const write = (text: string, opts: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; indent?: number; after?: number } = {}) => {
    const font = opts.font ?? regular;
    const size = opts.size ?? 10.5;
    const indent = opts.indent ?? 0;
    for (const line of wrap(winAnsi(text), font, size, width - indent)) {
      ensure(size * 1.45);
      page.drawText(line, { x: MARGIN + indent, y: y - size, size, font, color: opts.color ?? INK });
      y -= size * 1.45;
    }
    y -= opts.after ?? 0;
  };
  const heading = (text: string) => {
    ensure(40);
    y -= 8;
    write(text, { font: bold, size: 13, after: 4 });
  };
  const bullets = (items: string[]) => {
    for (const item of items) {
      ensure(16);
      page.drawText("•", { x: MARGIN + 2, y: y - 10.5, size: 10.5, font: regular, color: INK });
      write(item, { indent: 14, after: 2 });
    }
  };

  write(spec.title, { font: bold, size: 22, after: 4 });
  write(`Design version ${doc.versionNo} · ${new Date(doc.createdAt).toISOString().slice(0, 10)} · made with Schemata (schemata.co.in)`, {
    size: 9,
    color: MUTED,
    after: 12,
  });
  write(spec.summary, { after: 6 });
  heading("Request");
  write(doc.originalPrompt, { color: MUTED });
  if (req?.systemRole) {
    heading("What we are building");
    write(req.systemRole);
  }
  if (req?.essentials?.length) {
    heading("Essentials");
    bullets(req.essentials);
  }
  if (req?.constraints?.length) {
    heading("Time limits");
    bullets(req.constraints.map((c) => `${c.id}: ${c.budget}, from ${c.startsAt} to ${c.endsAt}.${c.onBreach ? ` If missed: ${c.onBreach}` : ""}`));
  }
  const assumptions = [...(req?.assumptions ?? []).map((a) => `${a.statement}${a.reason ? ` (${a.reason})` : ""}`), ...spec.assumptions];
  if (assumptions.length) {
    heading("Assumptions");
    bullets(assumptions);
  }
  if (spec.components.length) {
    heading("Components");
    bullets(spec.components.map((c) => `${c.name} (${c.kind}): ${c.responsibility}`));
  }

  // One page per diagram, oriented to fit it.
  for (const d of doc.diagrams) {
    const png = pngs.get(d.id);
    if (!png) continue;
    const image = await pdf.embedPng(png);
    const landscape = image.width > image.height * 1.15;
    const size: [number, number] = landscape ? [A4[1], A4[0]] : A4;
    const p: PDFPage = pdf.addPage(size);
    let top = size[1] - MARGIN;
    const textWidth = size[0] - 2 * MARGIN;
    p.drawText(winAnsi(`${DIAGRAM_LABELS[d.type] ?? d.type} diagram`), { x: MARGIN, y: top - 15, size: 15, font: bold, color: INK });
    top -= 26;
    for (const line of wrap(winAnsi(d.explanation ?? ""), regular, 9.5, textWidth).slice(0, 5)) {
      p.drawText(line, { x: MARGIN, y: top - 9.5, size: 9.5, font: regular, color: MUTED });
      top -= 13.5;
    }
    top -= 10;
    // Scale down to the space left (never up: PNGs are rendered at print resolution already).
    const scale = Math.min(textWidth / image.width, (top - MARGIN) / image.height, 72 / 150);
    const w = image.width * scale;
    const h = image.height * scale;
    p.drawImage(image, { x: MARGIN + (textWidth - w) / 2, y: top - h, width: w, height: h });
  }
  return pdf.save();
}

/** Splits text into lines that fit `maxWidth`, keeping paragraph breaks. */
function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= maxWidth) line = next;
      else {
        if (line) lines.push(line);
        // A single word wider than the line is cut into pieces.
        let rest = word;
        while (font.widthOfTextAtSize(rest, size) > maxWidth) {
          let cut = rest.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut--;
          lines.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        line = rest;
      }
    }
    lines.push(line);
  }
  return lines;
}
