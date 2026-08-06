import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import test from "node:test";
import type { ChildProcessWithoutNullStreams } from "node:child_process";

import {
  CodexAppServerClient,
  CodexUsageService,
  codexSpawnSpec,
  mapRateLimitsResponse,
  resolveCodexExecutable,
  type SpawnCodex
} from "../src/app-server.js";

const response = {
  rateLimits: {
    limitId: "fallback",
    primary: { usedPercent: 90, windowDurationMins: 300, resetsAt: 1_800_000_000 }
  },
  rateLimitsByLimitId: {
    codex: {
      limitId: "codex",
      primary: { usedPercent: 33, windowDurationMins: 10_080, resetsAt: 1_786_525_420 }
    }
  },
  rateLimitResetCredits: null
};

class FakeProcess extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly sent: Array<Record<string, unknown>> = [];
  killed = false;

  constructor(private readonly readMode: "ok" | "error" | "hang" = "ok") {
    super();
    let buffered = "";
    this.stdin.setEncoding("utf8");
    this.stdin.on("data", (chunk: string) => {
      buffered += chunk;
      for (;;) {
        const newline = buffered.indexOf("\n");
        if (newline < 0) break;
        const message = JSON.parse(buffered.slice(0, newline)) as Record<string, unknown>;
        buffered = buffered.slice(newline + 1);
        this.sent.push(message);
        if (message.method === "initialize") {
          this.stdout.write(`${JSON.stringify({ id: message.id, result: {} })}\n`);
        } else if (message.method === "account/rateLimits/read" && this.readMode !== "hang") {
          const reply = this.readMode === "error"
            ? { id: message.id, error: { message: "quota unavailable" } }
            : { id: message.id, result: response };
          queueMicrotask(() => this.stdout.write(`${JSON.stringify(reply)}\n`));
        }
      }
    });
  }

  kill(): boolean {
    this.killed = true;
    this.emit("exit", 0, null);
    return true;
  }
}

function fakeSpawn(processes: FakeProcess[]): SpawnCodex {
  return (_executable, args) => {
    assert.deepEqual(args, ["app-server", "--stdio"]);
    const child = processes.shift();
    assert.ok(child, "test did not provide a fake app-server process");
    return child as unknown as ChildProcessWithoutNullStreams;
  };
}

test("maps the canonical Codex primary window to the existing view", () => {
  assert.deepEqual(mapRateLimitsResponse(response), {
    remainingPercent: 67,
    resetAt: 1_786_525_420,
    stale: false
  });
});

test("clamps app-server percentages and allows a missing reset timestamp", () => {
  assert.deepEqual(mapRateLimitsResponse({
    rateLimits: { primary: { usedPercent: 140, windowDurationMins: null, resetsAt: null } },
    rateLimitsByLimitId: null
  }), {
    remainingPercent: 0,
    resetAt: null,
    stale: false
  });
});

test("rejects responses without a finite primary usage percentage", () => {
  assert.throws(() => mapRateLimitsResponse({
    rateLimits: { primary: { usedPercent: "33", resetsAt: null } },
    rateLimitsByLimitId: null
  }), /primary\.usedPercent/);
});

test("handshakes over JSONL and coalesces simultaneous quota reads", async () => {
  const child = new FakeProcess();
  const client = new CodexAppServerClient({
    executable: "/opt/codex/bin/codex",
    requestTimeoutMs: 500,
    spawnCodex: fakeSpawn([child])
  });

  try {
    const [first, second] = await Promise.all([client.readUsage(), client.readUsage()]);
    assert.deepEqual(first, second);
    assert.deepEqual(child.sent, [
      {
        method: "initialize",
        id: 1,
        params: {
          clientInfo: {
            name: "codex_usage_stream_deck",
            title: "Codex Usage for Stream Deck",
            version: "1.0.0"
          }
        }
      },
      { method: "initialized", params: {} },
      { method: "account/rateLimits/read", id: 2 }
    ]);
  } finally {
    client.close();
  }
});

test("returns the last successful snapshot as stale after a transient RPC failure", async () => {
  const good = new FakeProcess();
  const bad = new FakeProcess("error");
  const client = new CodexAppServerClient({
    requestTimeoutMs: 500,
    spawnCodex: fakeSpawn([good, bad])
  });

  try {
    assert.equal((await client.readUsage()).stale, false);
    good.emit("exit", 1, null);
    assert.deepEqual(await client.readUsage(), {
      remainingPercent: 67,
      resetAt: 1_786_525_420,
      stale: true
    });
  } finally {
    client.close();
  }
});

test("surfaces an app-server error when no successful snapshot exists", async () => {
  const client = new CodexAppServerClient({
    requestTimeoutMs: 500,
    spawnCodex: fakeSpawn([new FakeProcess("error")])
  });

  try {
    await assert.rejects(() => client.readUsage(), /quota unavailable/);
  } finally {
    client.close();
  }
});

test("accepts only absolute configured executable paths", () => {
  assert.equal(resolveCodexExecutable(" /opt/codex/bin/codex "), "/opt/codex/bin/codex");
  assert.throws(() => resolveCodexExecutable("bin/codex"), /absolute/);
});

test("replaces and closes the shared app-server client when the global path changes", async () => {
  const created: string[] = [];
  const closed: string[] = [];
  const service = new CodexUsageService((executable) => {
    created.push(executable);
    return {
      readUsage: async () => ({ ...mapRateLimitsResponse(response), remainingPercent: executable.length }),
      close: () => { closed.push(executable); }
    };
  }, "/first/codex");

  assert.equal((await service.readUsage()).remainingPercent, "/first/codex".length);
  service.setExecutable("/second/codex");
  assert.equal((await service.readUsage()).remainingPercent, "/second/codex".length);
  service.setExecutable(" /second/codex ");
  service.close();

  assert.deepEqual(created, ["/first/codex", "/second/codex"]);
  assert.deepEqual(closed, ["/first/codex", "/second/codex"]);
});

test("does not fall back when a present canonical Codex bucket is malformed", () => {
  assert.throws(() => mapRateLimitsResponse({
    rateLimits: response.rateLimits,
    rateLimitsByLimitId: { codex: "malformed" }
  }), /rateLimits\.primary/);
});

test("builds a safe Windows spawn command for npm shims and native executables", () => {
  assert.deepEqual(codexSpawnSpec("codex", "win32", "C:\\Windows\\System32\\cmd.exe"), {
    command: "C:\\Windows\\System32\\cmd.exe",
    args: ["/d", "/s", "/c", "\"\"codex\" app-server --stdio\""]
  });
  assert.deepEqual(codexSpawnSpec("C:\\Tools\\codex.exe", "win32"), {
    command: "C:\\Tools\\codex.exe",
    args: ["app-server", "--stdio"]
  });
  assert.throws(() => codexSpawnSpec("C:\\Bad & Path\\codex.cmd", "win32"), /unsafe/);
});

test("restarts a timed-out app-server before the next read", async () => {
  const client = new CodexAppServerClient({
    requestTimeoutMs: 20,
    spawnCodex: fakeSpawn([new FakeProcess("hang"), new FakeProcess()])
  });
  try {
    await assert.rejects(() => client.readUsage(), /timed out/);
    assert.equal((await client.readUsage()).remainingPercent, 67);
  } finally {
    client.close();
  }
});

test("recovers from app-server stdin errors", async () => {
  const first = new FakeProcess();
  const client = new CodexAppServerClient({
    requestTimeoutMs: 500,
    spawnCodex: fakeSpawn([first, new FakeProcess()])
  });
  try {
    await client.readUsage();
    assert.doesNotThrow(() => first.stdin.emit("error", new Error("EPIPE")));
    assert.equal((await client.readUsage()).stale, false);
  } finally {
    client.close();
  }
});
