import type { TrainingRow } from "@/lib/db/store";
import { attemptReward, automaticReward, combinedReward, humanScore } from "./reward";

/**
 * Turns stored generations + feedback into ART training data (OpenPipe ART, `art.Trajectory` / `art.TrajectoryGroup`).
 *
 * - One trajectory = one diagram's episode as a conversation: system prompt → request → model's PlantUML, and for each
 *   repair: the renderer/checker feedback → the model's next attempt. That is an agent rollout where the PlantUML
 *   renderer is the environment.
 * - One group = the same kind of task (same chat design line + diagram type). GRPO learns by comparing trajectories
 *   in a group, so groups with 2+ different rewards are the ones that teach something.
 * Field names follow ART's Trajectory: messages_and_choices, reward, metrics, metadata.
 */

export type ArtMessage = { role: "system" | "user" | "assistant"; content: string };
export type ArtTrajectory = {
  messages_and_choices: ArtMessage[];
  reward: number;
  metrics: Record<string, number>;
  metadata: Record<string, string | number | boolean | null | string[]>;
};
export type ArtGroup = { group_key: string; metadata: Record<string, string | number>; trajectories: ArtTrajectory[] };

export function toTrajectory(row: TrainingRow): ArtTrajectory | null {
  const calls = row.attempts.filter((a) => a.request?.output !== undefined);
  if (!calls.length) return null; // generated before prompts were recorded: nothing to train on

  const messages: ArtMessage[] = [{ role: "system", content: calls[0].request!.system }];
  for (const a of calls) {
    messages.push({ role: "user", content: a.request!.user });
    messages.push({ role: "assistant", content: JSON.stringify({ plantuml: a.request!.output }) });
  }

  const automatic = automaticReward(row);
  const human = humanScore(row.ratings);
  return {
    messages_and_choices: messages,
    reward: combinedReward(automatic, human),
    metrics: {
      automatic_reward: automatic,
      ...(human !== null ? { human_rating: human } : {}),
      rendered_first_try: row.status !== "failed" && row.repairs === 0 ? 1 : 0,
      repairs: row.repairs,
      missing_elements: row.missing.length,
      rule_issues: row.issues.length,
      design_issues: row.designIssues ?? 0,
      attempts: calls.length,
      first_attempt_reward: attemptReward(row.attempts[0] ?? { error: "none" }),
      latency_ms: row.latencyMs ?? 0,
    },
    metadata: {
      diagram_id: row.diagramId,
      diagram_type: row.type,
      mode: row.mode,
      status: row.status,
      model: row.model,
      prompt_version: row.promptVersion,
      version_no: row.versionNo,
      tags: row.tags,
      comments: row.comments,
      rated: human !== null,
    },
  };
}

export function buildGroups(rows: TrainingRow[]): { groups: ArtGroup[]; skipped: number } {
  const groups = new Map<string, ArtGroup>();
  let skipped = 0;
  for (const row of rows) {
    const t = toTrajectory(row);
    if (!t) {
      skipped++;
      continue;
    }
    const key = `${row.conversationId}:${row.lineNo ?? 1}:${row.type}`;
    if (!groups.has(key)) {
      groups.set(key, { group_key: key, metadata: { diagram_type: row.type, conversation_id: row.conversationId, line_no: row.lineNo ?? 1 }, trajectories: [] });
    }
    groups.get(key)!.trajectories.push(t);
  }
  return { groups: [...groups.values()], skipped };
}

/** JSON Lines: one ART trajectory group per line. */
export function toJsonl(groups: ArtGroup[]): string {
  return groups.map((g) => JSON.stringify(g)).join("\n") + (groups.length ? "\n" : "");
}
