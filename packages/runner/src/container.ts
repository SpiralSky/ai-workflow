/**
 * Container engine operations for the runner.
 * Runner architecture §4.1; server invocation §5.
 */

import { execFile as _execFile } from "node:child_process";
import { promisify } from "node:util";

const execFile = promisify(_execFile);

export type ContainerEngine = "docker" | "podman";

/** Docker is the default. Podman requires an explicit ENGINE=podman. */
export function containerEngine(value = process.env.ENGINE): ContainerEngine {
  if (value === undefined || value === "docker") return "docker";
  if (value === "podman") return "podman";
  throw new Error(`Invalid ENGINE ${JSON.stringify(value)}; expected docker or podman`);
}

/** Qualify a locally built image for Podman's image store. */
export function localImageRef(engine: ContainerEngine, ref: string): string {
  return engine === "podman" ? `localhost/${ref}` : ref;
}

/** Keep Podman runs local and map the rootless caller's UID to container UID 0. */
export function containerRunOptions(engine: ContainerEngine): string[] {
  return engine === "podman" ? ["--pull=never", "--userns=host"] : [];
}

/** Canonicalize Podman's bare configuration ID while validating immutable engine output. */
export function normalizeImageId(engine: ContainerEngine, value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (engine === "podman" && /^[a-f0-9]{64}$/.test(value)) return `sha256:${value}`;
  return /^sha256:[a-f0-9]{64}$/.test(value) ? value : undefined;
}

/** Identify engine failures even when the client reports the same exit code as a check. */
export function isContainerInfrastructureFailure(error: unknown): boolean {
  const e = error as { code?: string | number; stdout?: string; stderr?: string; message?: string } | null;
  if (["ENOENT", "EACCES", "EPERM", 125].includes(e?.code ?? "")) return true;
  const detail = `${e?.stdout ?? ""}\n${e?.stderr ?? ""}\n${e?.message ?? ""}`;
  return /Cannot connect to the Docker daemon|Is the docker daemon running|error during connect|permission denied.*(?:docker\.sock|Docker daemon)|Error response from daemon/i.test(detail) ||
    /(?:cannot|unable to|failed to) connect to Podman|(?:dial|connect) unix .*podman\.sock|Failed to obtain podman configuration|cannot clone: Operation not permitted|cannot re-exec process/i.test(detail) ||
    /No such (?:container|image)|Unable to find image|container .* is not running|no container with (?:name|ID)|image (?:.* )?not known|short-name .*did not resolve/i.test(detail) ||
    /OCI runtime|\b(?:crun|runc):|(?:setting up|creating|unable to (?:apply|set)) [^\n]*cgroup/i.test(detail) ||
    /(?:initializ\w+|error opening|failed to open) [^\n]*storage|database (?:configuration mismatch|storage graph driver)/i.test(detail);
}

/** Opaque handle returned by startContainer. */
export interface Container {
  id: string;
  problem: string;
  jobDir: string;
  networkId?: string;
}

/**
 * Map a canonical case-sensitive task ID injectively to a local image reference.
 * Repository names are lowercase, but tags permit ASCII letters in either case.
 * Reject path/options/overlong IDs instead of normalizing them into collisions.
 */
export function problemImageRef(problem: string, engine = containerEngine()): string {
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(problem)) {
    throw new Error("Invalid problem ID for container image tag");
  }
  return localImageRef(engine, `aiw-problem:${problem}`);
}

/** Injectable container command boundary; production uses execFile without a shell. */
export type DockerImageCommand = (
  command: string, args: string[], options: { maxBuffer: number },
) => Promise<{ stdout: string }>;

/**
 * Builds a problem image and returns a validated immutable identity, never its mutable tag.
 * Registry RepoDigests identify a repository manifest; a locally built image's .Id instead
 * identifies its image configuration. These are distinct image identities, not equivalent hashes.
 * @param problemDir - path to the problem directory containing a Dockerfile
 * @param problem - problem id (used as the image tag)
 * @param run - injectable command boundary for offline tests
 * @throws if build/inspection fails or the engine returns a missing or malformed identity
 */
export async function buildImage(
  problemDir: string,
  problem: string,
  run: DockerImageCommand = (command, args, options) => execFile(command, args, options),
): Promise<string> {
  const engine = containerEngine();
  const tag = problemImageRef(problem, engine);
  const options = { maxBuffer: 10 * 1024 * 1024 };
  // Podman resolves the fixture Dockerfile's short FROM name in local storage.
  const pullArgs = engine === "podman" ? ["--pull=never"] : [];
  await run(engine, ["build", ...pullArgs, "-t", tag, problemDir], options);
  const { stdout } = await run(engine, ["image", "inspect", tag], options);
  const images: unknown = JSON.parse(stdout);
  if (!Array.isArray(images) || images.length !== 1 ||
      !images[0] || typeof images[0] !== "object") {
    throw new Error(`${engine} inspection must return exactly one image`);
  }
  const { Id, RepoDigests } = images[0] as Record<string, unknown>;
  const id = normalizeImageId(engine, Id);
  const repoDigests = engine === "podman" ? RepoDigests ?? [] : RepoDigests;
  if (!id || !Array.isArray(repoDigests) || repoDigests.some(digest =>
    typeof digest !== "string" || !/^[^\s@]+@sha256:[a-f0-9]{64}$/.test(digest))) {
    throw new Error(`${engine} inspection returned a missing or malformed immutable image identity`);
  }
  return id;
}

/**
 * Starts a problem container, mounting jobDir to /out and the server bundle to /opt/aiw/bundle.
 * @param problem - problem id (image tag)
 * @param jobDir - absolute path to the job output directory
 * @param serverBundle - absolute path to the server bundle
 * @param network - optional Docker network name (for orchestrate)
 * @param run - injectable command boundary for offline tests
 * @param imageId - immutable admitted or freshly built image ID to execute
 * @returns container handle
 */
export async function startContainer(
  problem: string,
  jobDir: string,
  serverBundle: string,
  network?: string,
  run: DockerImageCommand = (command, args, options) => execFile(command, args, options),
  imageId?: string,
): Promise<Container> {
  const engine = containerEngine();
  const tag = problemImageRef(problem, engine);
  if (imageId !== undefined && !/^sha256:[a-f0-9]{64}$/.test(imageId)) throw new Error("container requires an immutable image ID");
  const networkArg = network ?? "none";
  // bridge network needs explicit DNS; Docker's embedded DNS doesn't forward to external resolvers
  // on all host configurations (observed: bridge resolves LAN but not internet hostnames).
  const dnsArgs = network === "bridge" ? ["--dns", "8.8.8.8"] : [];
  const mounts = engine === "podman"
    ? ["-v", `${jobDir}:/out:Z`, "-v", `${serverBundle}:/opt/aiw/bundle:ro,z`]
    : ["--mount", `type=bind,src=${jobDir},dst=/out`,
      "--mount", `type=bind,src=${serverBundle},dst=/opt/aiw/bundle,readonly`];
  const { stdout } = await run(engine, [
    "run",
    "-d",
    ...containerRunOptions(engine),
    "--network",
    networkArg,
    ...dnsArgs,
    ...mounts,
    imageId ?? tag,
    "sleep",
    "infinity",
  ], { maxBuffer: 10 * 1024 * 1024 });
  const id = stdout.trim();
  return { id, problem, jobDir, networkId: network };
}

/** Minimal host container-client environment; provider credentials and endpoints never enter descriptors. */
export function dockerClientEnvironment(source: Record<string, string | undefined> = process.env): Record<string, string> {
  const allowed = ["PATH", "HOME", "USER", "LOGNAME", "TMPDIR", "TEMP", "TMP", "SYSTEMROOT", "WINDIR",
    "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG", "DOCKER_CERT_PATH", "DOCKER_TLS_VERIFY",
    "XDG_RUNTIME_DIR", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "CONTAINER_HOST"];
  return Object.fromEntries(allowed.flatMap((name) => source[name] === undefined ? [] : [[name, source[name]!]]));
}

/**
 * Returns a spawn descriptor for starting the MCP server inside the container via the selected engine's exec command.
 * The descriptor is passed to openMCPSession in mcp.ts, which spawns the process as a stdio transport.
 * @param ctr - container handle
 * @param serverArgs - extra arguments to pass to the server process
 * @param env - optional extra environment variables
 * @returns spawn descriptor with command, args, and env
 */
export async function startServer(
  ctr: Container,
  serverArgs: string[],
  env?: Record<string, string>,
): Promise<{ command: string; args: string[]; env: Record<string, string> }> {
  return {
    command: containerEngine(),
    args: [
      "exec",
      "-i",
      ctr.id,
      "/opt/aiw-node/bin/node",
      "--no-node-snapshot",
      "/opt/aiw/bundle/aiw-server.mjs",
      ...serverArgs,
    ],
    env: { ...dockerClientEnvironment(), ...dockerClientEnvironment(env ?? {}) },
  };
}

/**
 * Exports /work from the container to destDir on the host.
 * @param ctr - container handle
 * @param destDir - local destination directory
 */
export async function exportWork(ctr: Container, destDir: string): Promise<void> {
  await execFile(containerEngine(), ["cp", `${ctr.id}:/work`, destDir]);
}

/**
 * Removes the container (after job completion).
 * @param ctr - container handle
 */
export async function removeContainer(ctr: Container): Promise<void> {
  await execFile(containerEngine(), ["rm", "-f", ctr.id]);
}

/**
 * Kills the container (for budget cancellation or wall-clock timeout).
 * @param ctr - container handle
 */
export async function killContainer(ctr: Container): Promise<void> {
  await execFile(containerEngine(), ["kill", ctr.id]);
}
