/** The four steps a generation goes through, as shown to the person while it runs. */
export const PROGRESS_STEPS = ["Understanding", "Designing", "Checking", "Drawing"] as const;

type StreamLike = { running: boolean; spec: unknown; stage?: string };

/**
 * Which step a generation is on: 0 Understanding (request sent, bot check), 1 Designing, 2 Checking (design checks,
 * architect review and its fixes), 3 Drawing (the design is back), 4 when it has finished.
 */
export function progressStep(s: StreamLike): number {
  if (!s.running) return PROGRESS_STEPS.length;
  if (s.spec) return 3;
  const stage = s.stage ?? "";
  if (/checking the design|architect review|fixing \d+ design problem/i.test(stage)) return 2;
  if (/designing|updating the design/i.test(stage)) return 1;
  return 0;
}
