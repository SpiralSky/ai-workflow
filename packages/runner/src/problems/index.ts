/**
 * `aiw problems build` and `aiw problems check` commands.
 * Problems §5–7.
 */

import { execFile as _execFile } from "node:child_process";
import { promisify } from "node:util";
import { readdir, readFile, rm, stat, writeFile, lstat, cp, mkdir, mkdtemp, rename } from "node:fs/promises";
import { join, resolve, relative, isAbsolute, sep } from "node:path";
import { loadProblemManifests, assertKnownProblemIds } from "./manifest.ts";
import { tmpdir } from "node:os";
import { canonicalJSON } from "@aiw/telemetry";
import { inspectContainerImage, selfCheckIdentity } from "../provenance.ts";
import { buildImage, startContainer, removeContainer, containerEngine, containerRunOptions,
  isContainerInfrastructureFailure, localImageRef, type ContainerEngine } from "../container.ts";
import { gradeJob, type GradingCommand } from "../grade.ts";

const execFile = promisify(_execFile);

/** Injectable execution boundaries; production always uses the real builder and grader. */
export interface ProblemCheckDependencies {
  buildProblems: typeof buildProblems;
  buildImage: typeof buildImage;
  startContainer: typeof startContainer;
  removeContainer: typeof removeContainer;
  inspectContainerImage: typeof inspectContainerImage;
  gradeJob: typeof gradeJob;
  execFile: GradingCommand;
}

/** Reject links along an existing path so copy/delete cannot traverse outside the workspace. */
async function rejectSymlinkPath(root: string, path: string): Promise<void> {
  const parts = relative(root, path).split(sep).filter(Boolean);
  let current = root;
  for (const part of ["", ...parts]) {
    if (part) current = join(current, part);
    try {
      if ((await lstat(current)).isSymbolicLink()) {
        throw new Error(`overlay path traverses a symbolic link: ${current}`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
  }
}

/**
 * Apply overlay files, then consume (never copy) its root .delete control file.
 * Reject unsafe deletion paths and symlink traversal before modifying the workspace.
 * Missing overlays/control files are allowed; malformed files and I/O failures propagate.
 */
export async function applyProblemOverlay(overlayDir: string, workspaceDir: string): Promise<void> {
  const root = resolve(workspaceDir);
  try {
    if (!(await lstat(overlayDir)).isDirectory()) throw new Error("overlay must be a directory, not a symlink");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  await rejectSymlinkPath(root, root);
  const controlFile = join(overlayDir, ".delete");
  let deleteList = "";
  try {
    if (!(await lstat(controlFile)).isFile()) throw new Error("overlay .delete must be a regular file");
    deleteList = await readFile(controlFile, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const targets = deleteList.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
    const target = resolve(root, line);
    const rel = relative(root, target);
    if (isAbsolute(line) || line.includes("\0") || line.split(/[\\/]/).includes("..") ||
        !rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new Error(`unsafe overlay .delete path: ${line}`);
    }
    return target;
  });
  for (const target of targets) await rejectSymlinkPath(root, target);

  /** Preflight copy destinations too: an existing link must not redirect overlay writes. */
  async function validateCopy(dir: string, prefix = ""): Promise<void> {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (!prefix && entry.name === ".delete") continue;
      const rel = join(prefix, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`overlay symbolic links are unsupported: ${rel}`);
      await rejectSymlinkPath(root, join(root, rel));
      if (entry.isDirectory()) await validateCopy(join(dir, entry.name), rel);
    }
  }
  await validateCopy(overlayDir);
  await cp(overlayDir, root, {
    recursive: true,
    filter: (source) => resolve(source) !== resolve(controlFile),
  });
  for (const target of targets) await rm(target, { recursive: true, force: true });
}

/** Verify the clean base in a container; infrastructure failures are distinct from fixture failures. */
async function verifyCodebase(codebaseDir: string, engine: ContainerEngine, run: GradingCommand): Promise<void> {
  const podman = engine === "podman";
  const runOptions = podman ? containerRunOptions(engine) : ["--pull=never"];
  const baseImage = localImageRef(engine, "aiw-base:latest");
  const mount = `${resolve(codebaseDir)}:/work:ro${podman ? ",z" : ""}`;
  let output: string;
  try {
    const result = await run(engine, [
      "run", "--rm", ...runOptions, "-v", mount,
      "-w", "/work", "-e", "PYTHONDONTWRITEBYTECODE=1", baseImage,
      "python", "-m", "unittest", "discover", "-s", "tests",
    ], { maxBuffer: 10 * 1024 * 1024 });
    // unittest normally writes its summary to stderr, not stdout.
    output = `${result.stdout}\n${result.stderr}`;
  } catch (cause) {
    const error = cause as Error & { code?: string | number; stdout?: string; stderr?: string };
    const detail = `${error.stdout ?? ""}\n${error.stderr ?? ""}\n${error.message}`;
    const engineName = engine === "podman" ? "Podman" : "Docker";
    throw new Error(isContainerInfrastructureFailure(cause)
      ? `${engineName} unavailable while verifying codebase ${codebaseDir}: ${detail.trim()}`
      : `Clean codebase tests failed for ${codebaseDir}: ${detail.trim()}`, { cause });
  }
  const summaries = [...output.matchAll(/^Ran (\d+) tests? in .+$/gm)];
  if (!summaries.length || summaries.some((match) => Number(match[1]) < 1)) {
    throw new Error(`Clean codebase verification for ${codebaseDir}: expected at least 1 test; ` +
      `zero tests ran or unittest summary missing.\n${output.trim()}`);
  }
}

/** Remove repository metadata and Python caches without following symbolic links. */
async function stripWorkspaceArtifacts(dir: string): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.name === ".git" || entry.name === "__pycache__") {
      await rm(path, { recursive: true, force: true });
    } else if (entry.isDirectory()) {
      await stripWorkspaceArtifacts(path);
    }
  }
}

/**
 * Build and validate beside the destination, then promote by rename on the same filesystem.
 * Keep the previous workspace until promotion succeeds, restoring it if promotion fails.
 */
async function materializeWorkspace(codebaseDir: string, problemDir: string): Promise<void> {
  const stagingDir = await mkdtemp(join(problemDir, ".workspace-build-"));
  const stagedWorkspace = join(stagingDir, "workspace");
  const backup = join(stagingDir, "previous");
  const workspaceDir = join(problemDir, "workspace");
  let backedUp = false;
  let preserveBackup = false;
  try {
    await cp(codebaseDir, stagedWorkspace, { recursive: true });
    await applyProblemOverlay(join(problemDir, "overlay"), stagedWorkspace);
    await stripWorkspaceArtifacts(stagedWorkspace);
    await writeFile(join(problemDir, ".dockerignore"), "*\n!workspace/\n");
    try {
      await rename(workspaceDir, backup);
      backedUp = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    try {
      await rename(stagedWorkspace, workspaceDir);
    } catch (cause) {
      if (backedUp) {
        try {
          await rename(backup, workspaceDir);
        } catch (restoreError) {
          preserveBackup = true;
          throw new AggregateError([cause, restoreError], `Workspace promotion and restoration failed; previous workspace retained at ${backup}`);
        }
      }
      throw cause;
    }
  } finally {
    if (!preserveBackup) await rm(stagingDir, { recursive: true, force: true });
  }
}

/** Fail before image construction when the fixture workspace is absent or unreadable. */
async function requireWorkspace(id: string, problemDir: string): Promise<void> {
  const workspace = join(problemDir, "workspace");
  try {
    if (!(await stat(workspace)).isDirectory()) throw new Error("not a directory");
    await readdir(workspace);
  } catch (cause) {
    throw new Error(`problem ${id}: workspace directory missing or unreadable: ${workspace}`, { cause });
  }
}

/**
 * Builds problem workspaces for the given problem ids (or all if none given).
 * Creates the workspace directory from the codebase + overlay.
 * @param problemIds - problem ids to build (empty = all)
 * @param problemsDir - path to experiments/problems/
 */
export async function buildProblems(problemIds: string[], problemsDir: string, run: GradingCommand = execFile): Promise<void> {
  const manifests = loadProblemManifests(problemsDir);
  assertKnownProblemIds(problemIds, manifests);
  if (!manifests.length) throw new Error("No problems found in registry");
  const ids = problemIds.length > 0 ? problemIds : manifests.map((task) => task.id);

  const engine = containerEngine();
  const verifiedCodebases = new Set<string>();

  for (const id of ids) {
    process.stderr.write(`[problems] building ${id}...\n`);
    const task = manifests.find((task) => task.id === id)!;
    const problemDir = join(problemsDir, id);

    if (task.size === "large") {
      const cb = task.codebase;
      if (!cb) throw new Error(`problem ${id}: task.json has size=large but no codebase field`);

      const codebaseDir = join(problemsDir, "_codebases", cb);

      if (!verifiedCodebases.has(codebaseDir)) {
        await verifyCodebase(codebaseDir, engine, run);
        verifiedCodebases.add(codebaseDir);
      }
      await materializeWorkspace(codebaseDir, problemDir);
    } else {
      await requireWorkspace(id, problemDir);
      await writeFile(join(problemDir, ".dockerignore"), "*\n!workspace/\n");
    }

    process.stderr.write(`[problems] built ${id}\n`);
  }
}

/**
 * Runs the self-check for the given problem ids (or all if none given).
 * Validates that the empty-diff case fails and the reference solution passes.
 * @param problemIds - problem ids to check (empty = all)
 * @param problemsDir - path to experiments/problems/
 */
export async function checkProblems(problemIds: string[], problemsDir: string,
  overrides: Partial<ProblemCheckDependencies> = {}): Promise<void> {
  const deps: ProblemCheckDependencies = { buildProblems, buildImage, startContainer, removeContainer,
    inspectContainerImage, gradeJob, execFile, ...overrides };

  const manifests = loadProblemManifests(problemsDir);
  assertKnownProblemIds(problemIds, manifests);
  if (!manifests.length) throw new Error("No problems found in registry");
  const ids = problemIds.length > 0 ? problemIds : manifests.map((task) => task.id);
  const engine = containerEngine();
  const failures: string[] = [];

  for (const id of ids) {
    process.stderr.write(`[problems] checking ${id}...\n`);
    const problemDir = join(problemsDir, id);

    // Rechecking revokes evidence before workspace validation or any fallible build operation.
    await rm(join(problemDir, ".selfcheck.json"), { force: true });
    const checkDir = await mkdtemp(join(tmpdir(), "aiw-selfcheck-"));
    try {
      // Use separate sources for the private output label and shared read-only bundle label.
      const jobDir = join(checkDir, "out");
      const bundleDir = join(checkDir, "bundle");
      await mkdir(jobDir);
      await mkdir(bundleDir);
      // Every admission rebuilds its workspace, including clean-base verification for large tasks.
      await deps.buildProblems([id], problemsDir);
      await requireWorkspace(id, problemDir);
      const checkStart = Date.now();
      const imageId = await deps.buildImage(problemDir, id);

      let identity: ReturnType<typeof selfCheckIdentity> | undefined;
      /** Pin grading to each observed container image and reject drift during a check. */
      async function observeImage(containerId: string): Promise<string> {
        const image = await deps.inspectContainerImage(containerId);
        if (image !== imageId) throw new Error(`${id}: container differs from built image`);
        const current = selfCheckIdentity(problemDir, image);
        if (identity && canonicalJSON(identity) !== canonicalJSON(current)) throw new Error(`${id}: self-check inputs or image changed`);
        identity = current;
        return image;
      }

      // Step 2: empty diff — expect fail
      const ctr2 = await deps.startContainer(id, jobDir, bundleDir, undefined, undefined, imageId);
      try {
        const emptyResult = await deps.gradeJob(ctr2, problemDir, jobDir, await observeImage(ctr2.id));
        if (emptyResult.pass || emptyResult.reason !== "checks") {
          throw new Error(`${id}: empty diff must fail its checks (got ${emptyResult.reason ?? "pass"})`);
        }
      } finally {
        await deps.removeContainer(ctr2).catch(() => void 0);
      }

      // Step 3: apply solution.patch — expect pass
      const solutionPatch = join(problemDir, "reference", "solution.patch");
      const step3Start = Date.now();

      const ctr3 = await deps.startContainer(id, jobDir, bundleDir, undefined, undefined, imageId);
      try {
        await deps.execFile(engine, ["cp", solutionPatch, `${ctr3.id}:/tmp/solution.patch`]);
        await deps.execFile(engine, [
          "exec",
          ctr3.id,
          "sh",
          "-c",
          "cd /work && git apply --binary /tmp/solution.patch",
        ]);
        const sol3Result = await deps.gradeJob(ctr3, problemDir, jobDir, await observeImage(ctr3.id));
        if (!sol3Result.pass) {
          throw new Error(`${id}: solution.patch failed to produce a passing grade`);
        }
      } finally {
        await deps.removeContainer(ctr3).catch(() => void 0);
      }

      const step3DurationMs = Date.now() - step3Start;
      if (step3DurationMs > 30_000) {
        throw new Error(`${id}: step 3 took ${step3DurationMs}ms (> 30 s)`);
      } else if (step3DurationMs > 20_000) {
        process.stderr.write(`[problems] warning: ${id} step 3 took ${step3DurationMs}ms (> 20 s)\n`);
      }

      // Step 4: stability — 4 more runs of solution.patch
      for (let i = 0; i < 4; i++) {
        const ctrN = await deps.startContainer(id, jobDir, bundleDir, undefined, undefined, imageId);
        try {
          await deps.execFile(engine, ["cp", solutionPatch, `${ctrN.id}:/tmp/solution.patch`]);
          await deps.execFile(engine, [
            "exec",
            ctrN.id,
            "sh",
            "-c",
            "cd /work && git apply --binary /tmp/solution.patch",
          ]);
          const stabResult = await deps.gradeJob(ctrN, problemDir, jobDir, await observeImage(ctrN.id));
          if (!stabResult.pass) {
            throw new Error(`${id}: stability run ${i + 2} failed`);
          }
        } finally {
          await deps.removeContainer(ctrN).catch(() => void 0);
        }
      }

      // Step 5: fixWords check
      const notesPath = join(problemDir, "reference", "notes.md");
      try {
        const notesRaw = await readFile(notesPath, "utf8");
        // Parse front-matter for fixWords: [...]
        const fmMatch = notesRaw.match(/^---\n([\s\S]*?)\n---/);
        if (fmMatch) {
          const fm = fmMatch[1];
          const fwMatch = fm.match(/fixWords:\s*\[([^\]]*)\]/);
          if (fwMatch) {
            const fixWords = fwMatch[1]
              .split(",")
              .map((w) => w.trim().replace(/^["']|["']$/g, ""))
              .filter(Boolean);
            const taskMd = await readFile(join(problemDir, "task.md"), "utf8").catch(() => "");
            for (const word of fixWords) {
              const re = new RegExp(`\\b${word}\\b`, "i");
              if (re.test(taskMd)) {
                throw new Error(`${id}: fixWord "${word}" found in task.md`);
              }
            }
          }
        }
      } catch (err: unknown) {
        const e = err as NodeJS.ErrnoException;
        if (e.code !== "ENOENT") throw err;
        // no notes.md — skip fixWords check
      }

      // Step 6: Write .selfcheck.json
      const checkDurationMs = Date.now() - checkStart;
      if (!identity || canonicalJSON(identity) !== canonicalJSON(selfCheckIdentity(problemDir, identity.imageId))) {
        throw new Error(`${id}: self-check inputs changed before recording admission`);
      }
      await writeFile(
        join(problemDir, ".selfcheck.json"),
        JSON.stringify(
          { pass: true, identity, checkedAt: new Date().toISOString(), checkDurationMs },
          null,
          2,
        ),
      );

      process.stderr.write(`[problems] ${id}: PASS (${checkDurationMs}ms)\n`);
    } catch (err: unknown) {
      await rm(join(problemDir, ".selfcheck.json"), { force: true });
      const e = err as Error;
      process.stderr.write(`[problems] ${id}: FAIL — ${e.message}\n`);
      failures.push(`${id}: ${e.message}`);
    } finally {
      await rm(checkDir, { recursive: true, force: true });
    }
  }

  if (failures.length > 0) {
    throw new Error(`checkProblems failed for: ${failures.join(", ")}`);
  }
}
