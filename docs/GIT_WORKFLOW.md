# Professional Git workflow

Use small commits that each leave the project in a working state. Push after a meaningful step is complete and tested.

## First-time setup

```bash
git switch main
git pull --ff-only
pnpm install
pnpm test
```

## Work on one feature

Create a short branch named after the outcome:

```bash
git switch -c feat/pdf-upload
```

After implementing one coherent step, inspect and test it:

```bash
git status
git diff
pnpm test
```

Stage only the files belonging to that step:

```bash
git add apps/api packages/contracts
git diff --staged
```

Commit with a Conventional Commit prefix:

```bash
git commit -m "feat(api): accept tender PDF uploads"
git push -u origin feat/pdf-upload
```

Open a pull request on GitHub, explain the new behaviour and tests, then merge it after review.

## Commit prefixes

| Prefix | Use it for | Example |
| --- | --- | --- |
| `feat` | User-visible capability | `feat(ocr): process scanned tender pages` |
| `fix` | Bug correction | `fix(qualifier): count only certified references` |
| `docs` | Documentation | `docs: explain local OCR setup` |
| `test` | Tests only | `test(contracts): cover no-go blocker rule` |
| `refactor` | Internal change with unchanged behaviour | `refactor(agents): separate extraction tools` |
| `chore` | Tooling, dependencies, or maintenance | `chore: configure ESLint` |
| `perf` | Measurable performance improvement | `perf(ocr): cache results by document hash` |

The optional scope inside parentheses identifies the affected area. Keep the subject in imperative form and below roughly 72 characters.

## Issues, hashtags, and release tags

Use GitHub issue numbers instead of decorative hashtags. Add them in the commit body or pull request:

```text
feat(qualifier): add certification eligibility check

Refs #12
```

Use `Closes #12` only when merging the work should close that issue automatically.

Use Git tags for demo-ready versions:

```bash
git switch main
git pull --ff-only
git tag -a v0.1.0 -m "TenderPilot traceable ingestion MVP"
git push origin v0.1.0
```

Suggested milestones:

- `v0.1.0` — PDF upload, extraction, OCR, and page viewer
- `v0.2.0` — requirements matrix and go/no-go qualification
- `v0.3.0` — proposal drafting and human review
- `v1.0.0` — reproducible hackathon demo

## Pull request description

Use this compact structure:

```markdown
## Problem
Explain the user-visible problem.

## Change
Describe the resulting behaviour.

## Validation
- Command or scenario used to verify the change
- Important edge case covered
```

Never commit `.env`, API keys, uploaded tenders, generated proposals, or temporary OCR files.

