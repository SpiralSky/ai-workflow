import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { buildFramework, buildRegistry } from "@aiw/core";
import { createReporter, NoopSink, type LLMClient } from "@aiw/telemetry";
import { runLoop } from "../src/loop.ts";

test("the planner can correct do validation errors without losing the job or cost completeness", async (t) => {
  const workspaceRoot = await mkdtemp(join(tmpdir(), "aiw-loop-"));
  t.after(() => rm(workspaceRoot, { recursive: true, force: true }));
  const reporter = createReporter({ sink: new NoopSink(), writer: "r" });
  const usage = { input: 1, output: 1 };
  let executorCalls = 0;
  const framework = buildFramework("orchestrate", buildRegistry([]), {
    host: { tools: async () => [], call: async () => { throw new Error("unexpected host call"); }, close: async () => {} },
    orchestrate: {
      workspaceRoot, model: "executor", rerank: "none",
      client: {
        async complete() {
          executorCalls++;
          return { response: { choices: [{ message: { content: "Done" } }] }, usage, costUsd: 0.02 };
        },
      },
    },
  });
  const client = new Client({ name: "runner", version: "1" });
  const server = new Server({ name: "framework", version: "1" }, { capabilities: { tools: {} } });
  t.after(async () => { await client.close(); await server.close(); });
  const doTool = framework.tools.find((tool) => tool.name === "do")!;
  let serverCalls = 0;
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    serverCalls++;
    assert.equal(params.name, doTool.name);
    const result = await doTool.handle(params.arguments ?? {}, { reporter });
    return { isError: result.isError, content: [{ type: "text", text: result.text }] };
  });
  const [runnerTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(runnerTransport), server.connect(serverTransport)]);

  const attempts = [
    { args: "{", feedback: /Provide a JSON object/ },
    { args: "null", feedback: /Provide a JSON object/ },
    { args: "{}", feedback: /instruction.*non-empty string/ },
    { args: '{"instruction":"read","tools":["missing"]}', feedback: /Unknown tools: missing/ },
    { args: '{"instruction":"use @property with @missing"}', feedback: /@missing:[\s\S]*Valid references:/ },
    { args: '{"instruction":"use @property and @@missing","tools":[]}', feedback: /Step: s1/ },
  ];
  let mainCalls = 0;
  let infraErrors = 0;
  const planner: LLMClient = {
    async complete(request) {
      const i = mainCalls++;
      if (i > 0) {
        const feedback = request.messages.at(-1) as { role: string; content: string };
        assert.equal(feedback.role, "tool");
        assert.match(feedback.content, attempts[i - 1]!.feedback);
        assert.equal(framework.task!.store.stepCount, i === attempts.length ? 1 : 0);
        assert.equal(executorCalls, i === attempts.length ? 1 : 0);
      }
      const attempt = attempts[i];
      const message = attempt
        ? { tool_calls: [{ id: `do-${i}`, function: { name: "do", arguments: attempt.args } }] }
        : { content: "Done" };
      return { response: { choices: [{ message }] }, usage, costUsd: 1 };
    },
  };
  const result = await runLoop({
    client: planner, reporter, session: { tools: [doTool], _client: client },
    systemPrompt: "fixture", taskText: "fixture", model: "planner", temperature: 0,
    turnLimit: attempts.length + 1, framework: "orchestrate[rerank=none]",
    onInfraError: () => { infraErrors++; },
  });
  assert.equal(result.outcome, "done");
  assert.deepEqual(result.metrics, {
    turns: attempts.length + 1, toolCalls: attempts.length, costUsd: attempts.length + 1, costIncompleteReasons: [],
  });
  assert.equal(serverCalls, attempts.length - 2);
  assert.equal(infraErrors, 0);
});
