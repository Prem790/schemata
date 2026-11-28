import type { DiagramType } from "./types";

/** Remove markdown fences and surrounding noise the LLM sometimes adds, and make sure the @startuml/@enduml block is isolated. */
export function cleanPlantUml(raw: string): string {
  let code = raw.trim();
  code = code.replace(/^```[a-zA-Z]*\s*\n?/, "").replace(/\n?```\s*$/, "").trim();
  const start = code.indexOf("@startuml");
  const end = code.lastIndexOf("@enduml");
  if (start !== -1 && end !== -1 && end > start) {
    code = code.slice(start, end + "@enduml".length);
  }
  return code;
}

const SEQ_DECL = /^(\s*)(participant|actor|boundary|control|entity|database|collections|queue)\s+("[^"]+"|[\w.]+)\s+(<<[^>]+>>(?:\s*<<[^>]+>>)*)\s+as\s+([\w.]+)(.*)$/;

/**
 * Deterministic fixes for syntax mistakes LLMs make often, applied before rendering so they never cost a repair call.
 * Sequence: the stereotype must come after the alias (participant "X" as x <<external>>), not before it.
 */
export function fixKnownSyntax(code: string, type: string): string {
  if (type !== "sequence") return code;
  return code
    .split("\n")
    .map((line) => {
      const m = SEQ_DECL.exec(line);
      return m ? `${m[1]}${m[2]} ${m[3]} as ${m[5]} ${m[4]}${m[6]}` : line;
    })
    .join("\n");
}

/**
 * Cheap checks that run before calling the renderer. They catch obvious mistakes
 * (missing markers, a sequence diagram with no messages) without a network round trip.
 * Returns an error message, or null if the code looks plausible.
 */
export function precheck(code: string, type: DiagramType): string | null {
  if (!code.startsWith("@startuml")) return "The diagram must start with @startuml.";
  if (!code.endsWith("@enduml")) return "The diagram must end with @enduml.";
  const body = code.slice("@startuml".length, -"@enduml".length).trim();
  if (body.length < 10) return "The diagram body is empty.";

  const has = (re: RegExp) => re.test(body);
  switch (type) {
    case "sequence":
      if (!has(/-+>>?|<-+/)) return "A sequence diagram needs at least one message arrow (A -> B : message).";
      break;
    case "class":
      if (!has(/\b(class|interface|enum|abstract)\b/)) return "A class diagram needs at least one class, interface or enum.";
      break;
    case "state":
      if (!has(/\[\*\]|\bstate\b/)) return "A state diagram needs states, e.g. [*] --> Idle.";
      break;
    case "usecase":
      if (!has(/\b(actor|usecase)\b|\(.+\)/)) return "A use case diagram needs actors and use cases.";
      break;
    case "activity":
    case "interaction-overview":
      if (!has(/^\s*(start|:)/m)) return "An activity diagram needs 'start' and actions like :Do something;";
      break;
    case "timing":
      if (!has(/\b(robust|concise|clock|binary)\b/)) return "A timing diagram needs lifelines declared with robust or concise.";
      break;
    case "profile":
      if (!has(/<<\s*metaclass\s*>>/i) || !has(/<<\s*stereotype\s*>>/i))
        return "A profile diagram needs at least one <<metaclass>> and one <<stereotype>> class, joined by an <<extension>> link.";
      break;
    default:
      break;
  }
  return null;
}
