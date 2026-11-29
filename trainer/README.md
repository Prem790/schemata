# Trainer: feedback → OpenPipe ART (the "RL container")

UML Chat collects 👍/👎 feedback on every diagram and stores each generation with the exact prompts the model saw,
its outputs, every repair, and quality metrics. This folder turns that into training data for
[OpenPipe ART](https://github.com/OpenPipe/ART) (Agent Reinforcement Trainer) and trains an open model with it.

```
User 👍/👎 (+ tags, comment) ─► feedback table ─┐
Stored generations (prompts, outputs, repairs) ─┤
                                                ▼
          GET /api/feedback/export  (Bearer EXPORT_TOKEN)  →  JSONL of ART trajectory groups
                                                ▼
          trainer/train_art.py  →  art.TrajectoryGroup objects  →  stats (--dry-run) | SFT / GRPO on a GPU
                                                ▼
          trained open model (e.g. Qwen) behind an OpenAI-compatible API → plugged into the app as a provider
```

## The data

- **Trajectory** = one diagram's episode as a conversation: system prompt → request → the model's PlantUML, and for
  each repair: the renderer/checker feedback → the next attempt. The PlantUML renderer is the environment.
- **Reward** in [-1, 1]:
  - automatic, from things we already measure: `1 − 0.15·repairs − 0.1·missing elements − 0.05·rule issues`, and −1 if
    the diagram never rendered;
  - when users rated it: `0.7 · average user rating + 0.3 · automatic`. People catch what the checks can't.
- **Group** = the same task (same chat design + diagram type): the first diagram and later updated versions.
  GRPO learns by comparing trajectories within a group, so groups with 2+ different rewards are the useful ones.
- Feedback on a diagram that was reused unchanged in a later version counts for the original diagram.

## Run it

Use **Python 3.11–3.13** (tested on 3.13). Very new versions such as 3.15 may fail to install ART's dependencies
until those libraries publish support. The Docker image uses Python 3.12.

```bash
pip install -r requirements.txt                       # ART client only, no GPU, no keys

python train_art.py --input sample_export.jsonl --dry-run                     # bundled sample
python train_art.py --url http://localhost:3000 --token "$EXPORT_TOKEN" --dry-run   # live from the app
```

The dry run loads every line into real `art.Trajectory` / `art.TrajectoryGroup` objects (ART validates them) and
prints: groups, trajectories, how many are rated, groups usable for GRPO, reward stats, worst diagram types, and the
most common problems users flagged.

### Training (needs an NVIDIA GPU)

```bash
pip install --extra-index-url https://download.pytorch.org/whl/cu128 "openpipe-art[backend]"
python train_art.py --input export.jsonl --mode sft  --base-model Qwen/Qwen2.5-7B-Instruct
python train_art.py --input export.jsonl --mode grpo --base-model Qwen/Qwen2.5-7B-Instruct
```

Or with Docker (the RL container): see the commands at the top of the `Dockerfile`.

## Honest notes

- **ART trains open-weight models, not Gemini.** The app uses Gemini today, so the trained model is an open model
  (e.g. Qwen) that the app can use through its provider interface once it is served.
- **SFT first, then GRPO.** Logged data was produced by Gemini, so the honest first use is supervised fine-tuning on the
  best-rated episodes (`--mode sft`). GRPO is on-policy: for real gains, the open model regenerates diagrams for the
  stored scenarios, the same reward function scores them, and ART trains on those groups. The export already carries
  everything needed for that loop: the exact prompts and the reward definition.
- **Why not ART's LangGraph integration?** `art.langgraph` (`init_chat_model`, `wrap_rollout`) records runs of agents
  written in Python LangGraph. This app is TypeScript and records every call itself, so it exports the same
  `Trajectory` format directly.
- **Feedback already helps today, without training:** when drawing a diagram, the app shows the model the problems
  users flagged most often for that diagram type (and the user's own recent comments).
