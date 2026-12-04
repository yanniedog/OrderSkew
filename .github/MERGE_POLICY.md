# Merge policy

All PRs target the default branch and use squash auto-merge.

```sh
npm run pr:arm-and-park -- --pr <n>
```

The command verifies the default base, syncs when safe, and arms
`--auto --squash --delete-branch`. Never replace it with a hand-written merge
command because that bypasses the default-base guard.

Repository settings:

- squash merges on; merge commits and rebase merges off;
- auto-merge and automatic head-branch deletion on;
- strict, admin-enforced default-branch protection;
- deterministic repository CI plus `bot-feedback-gate` required;
- conversation resolution required;
- force-push and protected-branch deletion off;
- reviewer presence, Qwen/local-LLM, and external vendors advisory.

Apply settings with:

```sh
npm run repo-merge-settings:apply
npm run branch-protection:apply
```

## OrderSkew profile

Required checks on `main`: `calculator` (Calculator CI, runs on every pull
request) and `bot-feedback-gate`. Apply with an admin token:

```sh
npm run repo-merge-settings:apply
npm run branch-protection:apply
```

Advisory reviewers (not merge dependencies): CodeRabbit (`.coderabbit.yaml`,
single final-head review), Sourcery, the Codex GitHub connector, Copilot review
and the Gemini workflow. Keep exactly one Codex-equivalent reviewer path
enabled; do not run both the Cursor "Codex PR Review" automation and the
OpenAI connector on this repository.

The same profile applies to every repository: new repositories are created with
`npm run repo:create:standard` in `cursor-global-workflow`; existing ones are
brought to standard by copying the gate workflow and scripts and running the
two apply commands above with their own required CI check names.
