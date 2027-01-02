/**
 * The comparison on the homepage. Every cell about another product comes from that product's own pages, read on
 * CHECKED. Read them again before a release, and change the date.
 */
export const CHECKED = "31 December 2026";

export const SOURCES = [
  { label: "GitDiagram's README", href: "https://github.com/ahmedkhaleel2004/gitdiagram" },
  { label: "draw.io on UML", href: "https://www.drawio.com/blog/uml-diagram-tools" },
  { label: "draw.io in 2026", href: "https://www.drawio.com/blog/drawio-2026/" },
  { label: "draw.io's export formats", href: "https://www.drawio.com/docs/manual/export/" },
];

export const PRODUCTS = ["Schemata", "GitDiagram", "draw.io"] as const;

/** Schemata's gaps are listed too: a table that only wins isn't worth reading. */
export const ROWS: { what: string; cells: [string, string, string] }[] = [
  { what: "You start from", cells: ["A public GitHub repo, or a description", "A GitHub repo", "Shapes, a template or an AI prompt"] },
  { what: "Step through one flow", cells: ["Yes, part by part", "Not listed", "Not listed"] },
  { what: "Ask about the code", cells: ["Yes, with the files it used", "Not listed", "Not listed"] },
  { what: "Arrows checked against the code", cells: ["Yes. Solid if found, dotted if not", "Yes", "Not listed"] },
  { what: "Open the source file", cells: ["Yes", "Yes", "Not listed"] },
  { what: "UML diagrams", cells: ["14 types, drawn from one design", "Not listed", "All types, with 220 UML shapes"] },
  { what: "Move shapes by hand", cells: ["No. You ask for a change", "Not listed", "Yes"] },
  { what: "Private repos", cells: ["No, public only", "Yes, with GitHub sign-in or a token", "Not listed"] },
  { what: "Explainer videos", cells: ["No", "Yes, about a minute long. New ones are in early access", "Not listed"] },
  { what: "MCP server for AI tools", cells: ["Yes, one for each mapped repo", "Yes", "Yes"] },
  { what: "Downloads", cells: ["Maps: SVG, PNG, Mermaid. Designs: PDF, Markdown, ZIP", "PNG, Mermaid, Markdown", "PNG, SVG, PDF and more"] },
];

export const WHEN = [
  { product: "Schemata", use: "to follow how a repo works, or to turn an idea into UML." },
  { product: "GitDiagram", use: "for a private repo, or a short video about one." },
  { product: "draw.io", use: "to place every shape yourself." },
];
