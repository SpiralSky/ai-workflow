# Worktree inspection and proposal triage

Reviewed 2026-11-27 against HEAD `2538812` and master `9e0f082`.

## Broken worktrees

All five directories have invalid `.git` pointers into the former checkout location. Git registers only the primary worktree. Each directory contains authored blobs absent from locally reachable Git history, so all five directories are preserved. No deletion or `git worktree prune` is warranted.

Compared every authored file and symlink by Git blob hash at the same path against both revisions, then checked blob membership in `git rev-list --objects --all`. Installed `node_modules` files are counted separately; no files were discarded. A historical blob match alone does not establish that a whole directory is merged.

| Directory | Authored files | Different from both | Absent from reachable history | Dependency files |
| --- | ---: | ---: | ---: | ---: |
| `agent-a3814f6d52b51413f` | 67 | 65 | 1 | 0 |
| `agent-a692cfc2cd49b3e82` | 68 | 66 | 3 | 4358 |
| `agent-a6e293f46795738be` | 67 | 65 | 1 | 0 |
| `agent-aa363655c5cbaa2d9` | 70 | 68 | 4 | 4358 |
| `agent-af3c7e34ff323edd2` | 67 | 65 | 2 | 4358 |

Preserved paths whose blobs are absent from locally reachable history:

- `agent-a3814f6d52b51413f`: `dev/run-job`.
- `agent-a692cfc2cd49b3e82`: `eval/run.ts`, `framework/bin/build-prompt`, `framework/prompt/system-coexist.md`.
- `agent-a6e293f46795738be`: `framework/prompt/system.md`.
- `agent-aa363655c5cbaa2d9`: `eval/run.ts`, `framework/mcp.json`, `framework/settings.json`, `framework/bin/direct-tool-hook.mjs`.
- `agent-af3c7e34ff323edd2`: `framework/src/helpers.ts`, `framework/src/llm.ts`.

Machine configuration files remain local and are not included in this patch. Remote-only and unreachable history were not inspected; absence from reachable history is sufficient reason to preserve these directories, not proof of authorship. The directories remain at their original location; the scratch clone does not reproduce ignored worktrees.

## Pending proposals

- Dispatch efficiency: applied; current prompt and spec contain conditional intents and reference passing.
- Prompt wording: applied; both replacement bullets are present.
- Symbol replacement: applied; spec, catalog registration, Python implementation and tests exist.
- `llmEdit`: open-decision; no current spec/catalog implementation. The proposal recommends deferring until measured edit overhead justifies it.

The four proposal headers record evidence and disposition. Their original text is historical context. No runtime or mode changes are included.

## Verification

- Passed: `npm run typecheck` in the scratch clone (Node v22.22.2, npm 10.9.7). Existing installed dependencies were copied locally; no network install was required.
- Blocked: root `npm test` exited 1 because the sandbox denies the IPC sockets created by `tsx` (`listen EPERM`). The six TypeScript package suites could not start; the viewer's single Node test passed. This is not evidence that the blocked suites pass.
- Passed: `git diff --check` and patch application check against the original checkout.
- Not run: worktree deletion and metadata pruning, because every directory has potentially unique work and Git registers only the primary checkout.

The landing environment must rerun the package tests. This patch contains only proposal dispositions and this inspection note; packages, README, modes, and the plan are outside this step. The shared checkout was inspected read-only, with all edits isolated to the scratch clone. The patch protocol defers committing to the landing step.
