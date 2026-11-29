"""
UML Chat → OpenPipe ART: turn the app's feedback export into ART training data, inspect it, and (on a GPU) train.

  # inspect a downloaded export (no GPU, no keys)
  python train_art.py --input export.jsonl --dry-run

  # pull straight from the app
  python train_art.py --url http://localhost:3000 --token "$EXPORT_TOKEN" --dry-run

  # train an open model on a GPU machine (pip install "openpipe-art[backend]")
  python train_art.py --input export.jsonl --mode sft  --base-model Qwen/Qwen2.5-7B-Instruct
  python train_art.py --input export.jsonl --mode grpo --base-model Qwen/Qwen2.5-7B-Instruct

Input format: JSON Lines from GET /api/feedback/export, one trajectory group per line:
  {"group_key": ..., "metadata": {...}, "trajectories": [{"messages_and_choices": [...], "reward": float,
                                                          "metrics": {...}, "metadata": {...}}]}
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import sys
import urllib.error
import urllib.request
from collections import Counter, defaultdict

import art


# ---------- loading ----------


def clean(value: str) -> str:
    """Drop whitespace and invisible characters that sneak in when pasting (e.g. zero-width spaces)."""
    return "".join(ch for ch in value.strip() if ch.isprintable() and ch not in "\u200b\u200c\u200d\ufeff")


def read_export(args: argparse.Namespace) -> list[dict]:
    if args.input:
        with open(args.input, encoding="utf-8") as f:
            text = f.read()
    else:
        url = clean(args.url).rstrip("/") + "/api/feedback/export"
        req = urllib.request.Request(url, headers={"Authorization": f"Bearer {clean(args.token)}"})
        try:
            with urllib.request.urlopen(req, timeout=60) as res:  # noqa: S310 (URL given by the operator)
                text = res.read().decode("utf-8")
        except urllib.error.HTTPError as err:
            hints = {
                401: "Export token rejected. Use the same EXPORT_TOKEN as in the app's .env (it is case-sensitive).",
                404: "Export is disabled or not found. Set EXPORT_TOKEN in the app's .env and restart it.",
            }
            sys.exit(f"Export failed ({err.code}): {hints.get(err.code, err.reason)}")
        except urllib.error.URLError as err:
            sys.exit(f"Could not reach {url}: {err.reason}. Is the app running?")
    return [json.loads(line) for line in text.splitlines() if line.strip()]


def to_art_groups(raw_groups: list[dict]) -> list[art.TrajectoryGroup]:
    """Build real ART objects; this also validates every field against ART's own schema."""
    groups = []
    for g in raw_groups:
        trajectories = [
            art.Trajectory(
                messages_and_choices=t["messages_and_choices"],
                reward=float(t["reward"]),
                metrics={k: v for k, v in t.get("metrics", {}).items() if isinstance(v, (int, float, bool))},
                metadata={**t.get("metadata", {}), "group_key": g["group_key"]},
            )
            for t in g["trajectories"]
        ]
        groups.append(art.TrajectoryGroup(trajectories))
    return groups


def trainable(group: art.TrajectoryGroup) -> bool:
    """GRPO learns by comparing trajectories in a group: it needs 2+ with different rewards."""
    return len(group.trajectories) >= 2 and len({round(t.reward, 6) for t in group.trajectories}) > 1


# ---------- reporting ----------


def report(groups: list[art.TrajectoryGroup]) -> None:
    trajectories = [t for g in groups for t in g.trajectories]
    if not trajectories:
        print("No trajectories in the export yet. Generate some diagrams (and rate a few) first.")
        return
    by_type: dict[str, list[float]] = defaultdict(list)
    tags: Counter[str] = Counter()
    rated = 0
    for t in trajectories:
        by_type[str(t.metadata.get("diagram_type"))].append(t.reward)
        tags.update(t.metadata.get("tags") or [])
        rated += bool(t.metadata.get("rated"))

    rewards = [t.reward for t in trajectories]
    print(f"Trajectory groups:      {len(groups)}")
    print(f"Trajectories:           {len(trajectories)}  (rated by users: {rated})")
    print(f"Usable for GRPO:        {sum(trainable(g) for g in groups)} groups (2+ trajectories with different rewards)")
    print(f"Reward:                 mean {statistics.mean(rewards):.3f}, min {min(rewards):.3f}, max {max(rewards):.3f}")
    print(f"Good examples for SFT:  {sum(r >= 0.8 for r in rewards)} (reward ≥ 0.8)")
    print("\nMean reward by diagram type (worst first):")
    for name, rs in sorted(by_type.items(), key=lambda kv: statistics.mean(kv[1])):
        print(f"  {name:<22} {statistics.mean(rs):6.3f}   n={len(rs)}")
    if tags:
        print("\nMost common problems users flagged:")
        for tag, n in tags.most_common(6):
            print(f"  {tag:<22} {n}")


# ---------- training (GPU) ----------


async def train(groups: list[art.TrajectoryGroup], args: argparse.Namespace) -> None:
    try:
        from art.local import LocalBackend  # needs: pip install "openpipe-art[backend]" and an NVIDIA GPU
    except Exception as err:  # noqa: BLE001
        sys.exit(f'Training needs the GPU backend: pip install "openpipe-art[backend]" ({err})')

    backend = LocalBackend()
    model = art.TrainableModel(name=args.name, project=args.project, base_model=args.base_model)
    await model.register(backend)

    if args.mode == "sft":
        # Offline data was produced by another model (e.g. Gemini), so supervised fine-tuning on the best-rated
        # episodes is the honest way to use it: teach the open model to imitate diagrams users and checks liked.
        best = [t for g in groups for t in g.trajectories if t.reward >= args.min_reward]
        print(f"SFT on {len(best)} trajectories with reward ≥ {args.min_reward}")
        await model.train_sft(best, verbose=True)
    else:
        # GRPO compares rewards within each group. It is on-policy: for real gains, regenerate the groups with the
        # model being trained (same scenarios, same reward function) and train on those. Logged groups work as a start.
        usable = [g for g in groups if trainable(g)]
        print(f"GRPO on {len(usable)} groups")
        result = await backend.train(model, usable)
        print("Done:", result)
    print("Serve the trained model behind an OpenAI-compatible endpoint and add it as a provider in the app.")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = p.add_mutually_exclusive_group(required=True)
    src.add_argument("--input", help="Path to a JSONL export")
    src.add_argument("--url", help="App base URL, e.g. http://localhost:3000")
    p.add_argument("--token", help="EXPORT_TOKEN, with --url")
    p.add_argument("--dry-run", action="store_true", help="Validate and report only (no GPU)")
    p.add_argument("--mode", choices=["sft", "grpo"], default="sft")
    p.add_argument("--base-model", default="Qwen/Qwen2.5-7B-Instruct")
    p.add_argument("--name", default="uml-diagrams")
    p.add_argument("--project", default="uml-chat")
    p.add_argument("--min-reward", type=float, default=0.8, help="SFT keeps trajectories at or above this reward")
    args = p.parse_args()
    if args.url and not args.token:
        p.error("--url needs --token")

    groups = to_art_groups(read_export(args))
    print(f"Loaded and validated {len(groups)} groups as art.TrajectoryGroup objects (openpipe-art).\n")
    report(groups)
    if args.dry_run:
        print("\nDry run: nothing trained.")
        return
    asyncio.run(train(groups, args))


if __name__ == "__main__":
    main()
