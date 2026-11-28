import type { DiagramType } from "./types";

/**
 * Readability settings we add ourselves, so the model never has to write skinparam.
 * Polyline edges keep labels readable (orthogonal edges drop or misplace labels in Graphviz),
 * and extra spacing stops arrows from crowding boxes.
 */
const LAYOUT: Partial<Record<DiagramType, string[]>> = {
  component: ["skinparam linetype polyline", "skinparam nodesep 60", "skinparam ranksep 70", "skinparam componentStyle uml2"],
  "composite-structure": ["skinparam linetype polyline", "skinparam nodesep 50", "skinparam ranksep 60"],
  deployment: ["skinparam linetype polyline", "skinparam nodesep 60", "skinparam ranksep 70"],
  package: ["skinparam linetype polyline", "skinparam nodesep 50", "skinparam ranksep 60"],
  class: ["skinparam nodesep 50", "skinparam ranksep 60"],
  usecase: ["skinparam nodesep 40", "skinparam ranksep 50"],
  // Profiles are drawn with class syntax; hide the class "C" badges and empty compartments.
  profile: ["skinparam nodesep 50", "skinparam ranksep 60", "hide circle", "hide empty members"],
};

const COMMON = ["skinparam shadowing false", "skinparam defaultFontSize 13"];

export function applyLayout(code: string, type: DiagramType): string {
  if (!code.startsWith("@startuml")) return code;
  const lines = code.split("\n");
  // Drop any skinparam/direction the model added; we control layout centrally.
  const body = lines
    .slice(1)
    .filter((l) => !/^\s*skinparam\b/.test(l))
    // Component diagrams read better top-down in a narrow card; other types keep the model's choice.
    .filter((l) => type !== "component" || !/^\s*(left to right|top to bottom) direction\s*$/.test(l));
  return [lines[0], ...COMMON, ...(LAYOUT[type] ?? []), ...body].join("\n");
}
