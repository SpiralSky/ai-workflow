import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { buildImage, containerEngine, startContainer, startServer, problemImageRef, type DockerImageCommand } from '../src/container.ts';

import { gradingContainerArgs } from '../src/grade.ts';

const id = `sha256:${'a'.repeat(64)}`;
const digest = `registry.example/test@sha256:${'b'.repeat(64)}`;

/** Provide inspection data while recording the real production command arguments. */
function fakeEngine(stdout: string, engine = 'docker') {
  const calls: string[][] = [];
  const run: DockerImageCommand = async (command, args) => {
    assert.equal(command, engine);
    calls.push(args);
    return { stdout: args[0] === 'image' ? stdout : '' };
  };
  return { calls, run };
}

/** Set the engine for one test, restoring the caller's environment afterward. */
function setTestEngine(t: TestContext, engine: string | undefined) {
  const previous = process.env.ENGINE;
  t.after(() => {
    if (previous === undefined) delete process.env.ENGINE;
    else process.env.ENGINE = previous;
  });
  if (engine === undefined) delete process.env.ENGINE;
  else process.env.ENGINE = engine;
}

test('local build uses immutable configuration ID when RepoDigests is empty', async () => {
  const { run, calls } = fakeEngine(JSON.stringify([{ Id: id, RepoDigests: [] }]));
  assert.equal(await buildImage('/fixture', 'smoke', run), id);
  assert.deepEqual(calls, [['build', '-t', 'aiw-problem:smoke', '/fixture'],
    ['image', 'inspect', 'aiw-problem:smoke']]);
});

test('registry-backed image uses the same configuration ID as container inspection', async () => {
  const { run } = fakeEngine(JSON.stringify([{ Id: id, RepoDigests: [digest] }]));
  assert.equal(await buildImage('/fixture', 'smoke', run), id);
});

for (const [name, value] of Object.entries({
  'missing Id': [{ RepoDigests: [] }],
  'mutable tag Id': [{ Id: 'aiw-problem:smoke', RepoDigests: [] }],
  'short hash': [{ Id: 'sha256:abc', RepoDigests: [] }],
  'missing RepoDigests': [{ Id: id }],
  'non-array RepoDigests': [{ Id: id, RepoDigests: digest }],
  'malformed manifest digest': [{ Id: id, RepoDigests: ['repo:latest'] }],
  'empty inspection': [],
  'multiple images': [{ Id: id, RepoDigests: [] }, { Id: id, RepoDigests: [] }],
  'non-object image': ['bad'],
  'non-array inspection': { Id: id, RepoDigests: [] },
})) {
  test(`rejects ${name}; never returns mutable tag fallback`, async () => {
    const { run } = fakeEngine(JSON.stringify(value));
    await assert.rejects(buildImage('/fixture', 'smoke', run));
  });
}

test('malformed inspection JSON fails closed', async () => {
  await assert.rejects(buildImage('/fixture', 'smoke', fakeEngine('{').run), SyntaxError);
});

for (const failure of ['build', 'image']) {
  test(`${failure} command failure propagates without retry or fallback`, async () => {
    const calls: string[] = [];
    const error = new Error(`${failure} failed`);
    const run: DockerImageCommand = async (_command, args) => {
      calls.push(args[0]);
      if (args[0] === failure) throw error;
      return { stdout: '' };
    };
    await assert.rejects(buildImage('/fixture', 'smoke', run), actual => actual === error);
    assert.deepEqual(calls, failure === 'build' ? ['build'] : ['build', 'image']);
  });
}

for (const task of ['01-chunk-off-by-one', 'L1-rename-sku', 'L2-split-pricing',
  'L3-import-cycle', 'L4-currency-param', 'L5-refund-double-count']) {
  test(`build, candidate run, and grading use the same case-preserving image: ${task}`, async () => {
    const ref = `aiw-problem:${task}`;
    const { run, calls } = fakeEngine(JSON.stringify([{ Id: id, RepoDigests: [] }]));
    await buildImage('/fixture', task, run);
    const ctr = await startContainer(task, '/out', '/bundle', undefined, run);
    assert.equal(problemImageRef(task), ref);
    assert.equal(calls[0][2], ref);
    assert.equal(calls[1][2], ref);
    assert.ok(calls[2].includes(ref));
    assert.equal(ctr.problem, task);
    assert.deepEqual(gradingContainerArgs(task), ['run', '-d', '--network', 'none', ref, 'sleep', 'infinity']);
  });
}

test('case-distinct task IDs cannot collide; valid maximum tag length retained', () => {
  assert.notEqual(problemImageRef('L1-rename-sku'), problemImageRef('l1-rename-sku'));
  assert.equal(problemImageRef('A'.repeat(128)), `aiw-problem:${'A'.repeat(128)}`);
});

for (const bad of ['', '../task', '/task', 'task/path', 'task\\path', '--privileged',
  '.hidden', 'name:tag', 'name@digest', 'task space', 'task\n', 'A'.repeat(129)]) {
  test(`unsafe/invalid task ID rejected before Docker: ${JSON.stringify(bad)}`, async () => {
    const { run, calls } = fakeEngine('');
    assert.throws(() => problemImageRef(bad), /Invalid problem ID/);
    assert.throws(() => gradingContainerArgs(bad), /Invalid problem ID/);
    await assert.rejects(buildImage('/fixture', bad, run), /Invalid problem ID/);
    await assert.rejects(startContainer(bad, '/out', '/bundle', undefined, run), /Invalid problem ID/);
    assert.deepEqual(calls, []);
  });
}

test('grading prefers the observed immutable image and rejects mutable references', () => {
  assert.deepEqual(gradingContainerArgs('L1-rename-sku', id), ['run', '-d', '--network', 'none', id, 'sleep', 'infinity']);
  assert.throws(() => gradingContainerArgs('L1-rename-sku', 'aiw-problem:L1-rename-sku'), /immutable/);
});

test('Docker is both the implicit engine and an explicit selection', async (t) => {
  setTestEngine(t, undefined);
  assert.equal(containerEngine(), 'docker');
  process.env.ENGINE = 'docker';
  const { run, calls } = fakeEngine('');
  await startContainer('L3-import-cycle', '/job out', '/server bundle', undefined, run, id);
  assert.deepEqual(calls, [[
    'run', '-d', '--network', 'none',
    '--mount', 'type=bind,src=/job out,dst=/out',
    '--mount', 'type=bind,src=/server bundle,dst=/opt/aiw/bundle,readonly',
    id, 'sleep', 'infinity',
  ]]);
});

test('Podman uses local images, explicit rootless mapping, and per-mount SELinux labels', async (t) => {
  setTestEngine(t, 'podman');
  const { run, calls } = fakeEngine(JSON.stringify([{ Id: id.slice(7) }]), 'podman');
  const ref = 'localhost/aiw-problem:L3-import-cycle';
  assert.equal(await buildImage('/fixture', 'L3-import-cycle', run), id);
  assert.deepEqual(calls, [['build', '--pull=never', '-t', ref, '/fixture'], ['image', 'inspect', ref]]);
  await startContainer('L3-import-cycle', '/job out', '/server bundle', undefined, run);
  assert.deepEqual(calls.at(-1), [
    'run', '-d', '--pull=never', '--userns=host', '--network', 'none',
    '-v', '/job out:/out:Z', '-v', '/server bundle:/opt/aiw/bundle:ro,z',
    ref, 'sleep', 'infinity',
  ]);
  await startContainer('L3-import-cycle', '/job out', '/server bundle', undefined, run, id);
  assert.equal(calls.at(-1)?.at(-3), id);
  assert.deepEqual(gradingContainerArgs('L3-import-cycle'), [
    'run', '-d', '--pull=never', '--userns=host', '--network', 'none', ref, 'sleep', 'infinity',
  ]);

  for (const RepoDigests of [null, [], [digest]]) {
    const inspect = fakeEngine(JSON.stringify([{ Id: id, RepoDigests }]), 'podman');
    assert.equal(await buildImage('/fixture', 'L3-import-cycle', inspect.run), id);
  }
  for (const invalid of [{ Id: 'short' }, { Id: id, RepoDigests: 'bad' }]) {
    const inspect = fakeEngine(JSON.stringify([invalid]), 'podman');
    await assert.rejects(buildImage('/fixture', 'L3-import-cycle', inspect.run), /immutable image identity/);
  }
});

test('the Podman server descriptor keeps rootless client paths and excludes provider credentials', async (t) => {
  setTestEngine(t, 'podman');
  const clientEnv = {
    XDG_RUNTIME_DIR: '/rootless/runtime',
    XDG_CONFIG_HOME: '/rootless/config',
    XDG_DATA_HOME: '/rootless/data',
    CONTAINER_HOST: 'unix:///rootless/runtime/podman/podman.sock',
  };
  const descriptor = await startServer({ id: 'container', problem: 'p', jobDir: '/job' }, [], {
    ...clientEnv,
    OPENAI_API_KEY: 'fake-secret',
    DEEPSEEK_API_KEY: 'fake-secret',
  });
  assert.equal(descriptor.command, 'podman');
  assert.deepEqual(descriptor.args.slice(0, 3), ['exec', '-i', 'container']);
  for (const [key, value] of Object.entries(clientEnv)) assert.equal(descriptor.env[key], value);
  assert.equal(descriptor.env.OPENAI_API_KEY, undefined);
  assert.equal(descriptor.env.DEEPSEEK_API_KEY, undefined);
});

test('invalid ENGINE fails before invoking an engine or preparing server exec', async (t) => {
  setTestEngine(t, 'docker');
  const { run, calls } = fakeEngine('');
  for (const invalid of ['', 'DOCKER', 'nerdctl', 'docker --debug']) {
    process.env.ENGINE = invalid;
    await assert.rejects(buildImage('/fixture', 'p', run), /Invalid ENGINE/);
    await assert.rejects(startContainer('p', '/out', '/bundle', undefined, run), /Invalid ENGINE/);
    await assert.rejects(startServer({ id: 'container', problem: 'p', jobDir: '/job' }, []), /Invalid ENGINE/);
  }
  assert.deepEqual(calls, []);
});
