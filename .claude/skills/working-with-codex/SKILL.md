---
name: working-with-codex
description: Use for any BellyAbs task that involves making or changing pictures, front-end design, or handing work to Codex. Says which model does what, the commands to run, and the checks before anything is committed.
---

# Working with Codex

## Who does what

| Work | Who | Settings |
| --- | --- | --- |
| Pictures, such as Bao and food | Terra | `--model gpt-6.1-terra --effort low` |
| Front-end design | Astra | `--model gpt-6.3-astra --effort high` |
| Everything else, including wiring a design into the app | Claude | None. Don't hand it over. |

Titus chose this split. If a model isn't available, say so and ask before using another one.

## Running a job

Write the brief to a file in the scratchpad, then run this from the project folder:

```bash
CODEX=$(ls -d ~/.claude/plugins/cache/openai-codex/codex/*/ | tail -1)
node "$CODEX/scripts/codex-companion.mjs" task --write --fresh \
  --model gpt-6.1-terra --effort low \
  --cwd "$(pwd)" --prompt-file /path/to/brief.md
```

To check on a job, run `node "$CODEX/scripts/codex-companion.mjs" status`. To read its answer, use `result <job-id>`.

- **Use the real project folder**, not a temporary copy. Otherwise the thread doesn't show under BellyAbs in the Codex app.
- **Run one job at a time, tightly scoped.** Name the files it needs and the files it may change. Codex usage is limited and shared with ChatGPT.
- **Protect the running app.** Say in every brief: don't write to `dist/`, don't use port 4173, don't read any `.env` file, and don't commit or push. A build has to go to another folder with `--out`.
- **Don't edit the project while a job is running.** You would both be changing the same files.

## Pictures

Put these in the brief:

- Use the built-in image tool, never a paid API key.
- Pass `public/bao.png` as the reference. Keep the same face, body, proportions and 3D style.
- Keep the lavender headband on and fully visible.
- Use a transparent background with clean edges, and no text or logos.
- Name the colour of any clothes, so they don't blend into Bao's cream skin.
- Compare the result with the original, and redo it once at most.

Then check it yourself:

1. Look at it beside `public/bao.png`.
2. Put it on `#f3e5ff` at full size and look for stray specks around the edges. Clean them with a local `sharp` script, not another job: keep the largest shape and clear pixels with an alpha below 24.
3. Show it to Titus. Use it in the app only after Titus approves it.

## Before committing

- Read everything Codex changed, and run the checks in [AGENTS.md](../../../AGENTS.md). Its own report isn't proof.
- Say in the commit message who made it, such as “Drawn by Terra”.
- This repository is public. Leave out usage figures, personal details, real meals and keys.
