# Working on BellyAbs

Read [the product brief](docs/PRODUCT.md) before planning, implementing, or reviewing a product change. It is the shared reference for scope, tone, and expected behaviour.

- Keep brainstorming and design discussions exploratory until the user asks for implementation.
- When a product decision changes, update the brief. Keep open questions clearly labelled and keep tool-specific instructions out of it.
- Use fictional examples in docs, fixtures, and tests. Keep personal logs, photos, credentials, and API keys out of version control.
- Raise the version with every pull request: `npm version --no-git-tag-version patch`. The app shows it under its name, so people can tell which version they have.
- Verify changes against the relevant examples in the brief. For UI changes, check the mobile experience. Report what you verified and any gaps.
- If a tool needs its own instruction file, point it to this file and the brief so future edits stay in sync.
