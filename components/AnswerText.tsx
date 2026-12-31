import { Fragment, type ReactNode } from "react";

/**
 * Shows a text answer: paragraphs, "- " bullet lines as a list, and `code` as code. Also tidies answers where the
 * model ran its bullets together on one line ("…loop. - A does x. - B does y.").
 */
export function splitAnswer(text: string): { kind: "p" | "li"; text: string }[] {
  let t = text.replace(/\r/g, "").trim();
  if (!/\n\s*[-•]\s/.test(t) && (t.match(/[.:]\s+-\s+\S/g) ?? []).length >= 2) t = t.replace(/([.:])\s+-\s+/g, "$1\n- ");
  return t
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (/^[-•*]\s+/.test(l) ? { kind: "li" as const, text: l.replace(/^[-•*]\s+/, "") } : { kind: "p" as const, text: l }));
}

/** The tint is a shadow, not padding: padding would leave a gap that looks like a space before a comma or full stop. */
export const CODE = "rounded-[2px] bg-muted font-mono text-[0.85em] shadow-[0_0_0_2px_var(--muted)] box-decoration-clone";

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`)/g).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
      <code key={i} className={CODE}>
        {part.slice(1, -1)}
      </code>
    ) : (
      <Fragment key={i}>{part.replace(/\*\*(.+?)\*\*/g, "$1")}</Fragment>
    ),
  );
}

export function AnswerText({ text }: { text: string }) {
  const blocks = splitAnswer(text);
  const out: ReactNode[] = [];
  for (let i = 0; i < blocks.length; ) {
    if (blocks[i].kind === "li") {
      const items: ReactNode[] = [];
      while (i < blocks.length && blocks[i].kind === "li") {
        items.push(<li key={i}>{inline(blocks[i].text)}</li>);
        i++;
      }
      out.push(
        <ul key={`ul${i}`} className="list-disc space-y-1 pl-5">
          {items}
        </ul>,
      );
    } else {
      out.push(<p key={i}>{inline(blocks[i].text)}</p>);
      i++;
    }
  }
  return <div className="space-y-2 text-foreground">{out}</div>;
}
