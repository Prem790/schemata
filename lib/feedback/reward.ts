/**
 * Rewards for reinforcement learning, in [-1, 1].
 *
 * Every diagram gets an automatic reward from signals we already measure (did it render, how many repairs,
 * missing design elements, UML rule issues), so there is training signal even before anyone clicks 👍/👎.
 * When users rate a diagram, their rating dominates: people catch problems the checks can't see.
 */

const clamp = (x: number) => Math.max(-1, Math.min(1, x));
const round = (x: number) => Math.round(x * 1000) / 1000;

export type Measured = {
  status: "ok" | "repaired" | "failed";
  repairs: number;
  missing: string[];
  issues: string[];
  /** Problems still open in the design itself (code checks + architect review): a clean drawing of a wrong design is not a good diagram. */
  designIssues?: number;
};

/** 1.0 = rendered first time, complete and clean, from a design with no open problems; −1.0 = never produced a valid diagram. */
export function automaticReward(d: Measured): number {
  if (d.status === "failed") return -1;
  const penalty =
    0.15 * Math.min(d.repairs, 3) +
    0.1 * Math.min(d.missing.length, 4) +
    0.05 * Math.min(d.issues.length, 5) +
    0.1 * Math.min(d.designIssues ?? 0, 4);
  return round(clamp(1 - penalty));
}

/** The reward of one attempt on its own: a syntax failure is −1; a rendered draft loses points for gaps. */
export function attemptReward(a: { error: string | null; missing?: string[]; issues?: string[] }): number {
  if (a.error) return -1;
  return round(clamp(1 - 0.1 * Math.min(a.missing?.length ?? 0, 4) - 0.05 * Math.min(a.issues?.length ?? 0, 5)));
}

/** Average of user ratings (+1 / −1), or null when nobody rated it. */
export function humanScore(ratings: number[]): number | null {
  return ratings.length ? round(ratings.reduce((a, b) => a + b, 0) / ratings.length) : null;
}

export const HUMAN_WEIGHT = 0.7;

/** reward = 0.7 × human + 0.3 × automatic when rated, otherwise the automatic reward alone. */
export function combinedReward(automatic: number, human: number | null): number {
  return human === null ? automatic : round(HUMAN_WEIGHT * human + (1 - HUMAN_WEIGHT) * automatic);
}
