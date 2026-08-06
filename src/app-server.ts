import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { isAbsolute } from "node:path";

import type { UsageView } from "./usage.js";

export type SpawnCodex = (
  executable: string,
  args: readonly string[]
) => ChildProcessWithoutNullStreams;

type AppServerOptions = {
  executable?: string;
  requestTimeoutMs?: number;
  spawnCodex?: SpawnCodex;
};

type UsageClient = {
  readUsage: () => Promise<UsageView>;
  close: () => void;
};

type UsageClientFactory = (executable: string) => UsageClient;

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timeout: NodeJS.Timeout;
};

type JsonObject = Record<string, unknown>;

const CLIENT_INFO = {
  name: "codex_usage_stream_deck",
  title: "Codex Usage for Stream Deck",
  version: "1.0.0"
};

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function codexSpawnSpec(
  executable: string,
  platform: NodeJS.Platform = process.platform,
  comSpec = process.env.ComSpec ?? "cmd.exe"
): { command: string; args: string[] } {
  const args = ["app-server", "--stdio"];
  if (platform !== "win32" || executable.toLowerCase().endsWith(".exe")) {
    return { command: executable, args };
  }
  if (/["&|<>^%!]/.test(executable)) {
    throw new TypeError("The configured Codex executable path contains unsafe Windows shell characters");
  }
  return {
    command: comSpec,
    args: ["/d", "/s", "/c", `""${executable}" app-server --stdio"`]
  };
}

function defaultSpawnCodex(
  executable: string,
  _args: readonly string[]
): ChildProcessWithoutNullStreams {
  const spec = codexSpawnSpec(executable);
  return spawn(spec.command, spec.args, {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    windowsVerbatimArguments: process.platform === "win32"
  });
}

export function resolveCodexExecutable(explicit?: string): string {
  const candidate = explicit?.trim() || process.env.CODEX_PATH?.trim();
  if (!candidate) return "codex";
  if (!isAbsolute(candidate)) {
    throw new TypeError("The configured Codex executable path must be absolute");
  }
  return candidate;
}

export function mapRateLimitsResponse(value: unknown): UsageView {
  if (!isObject(value)) throw new TypeError("app-server returned an invalid rate-limit response");

  const byLimitId = value.rateLimitsByLimitId;
  const canonical = (isObject(byLimitId) ? byLimitId.codex : undefined) ?? value.rateLimits;
  if (!isObject(canonical) || !isObject(canonical.primary)) {
    throw new TypeError("app-server response is missing rateLimits.primary");
  }

  const usedPercent = canonical.primary.usedPercent;
  if (typeof usedPercent !== "number" || !Number.isFinite(usedPercent)) {
    throw new TypeError("app-server rateLimits.primary.usedPercent must be a finite number");
  }

  const rawResetsAt = canonical.primary.resetsAt;
  if (rawResetsAt !== null && (typeof rawResetsAt !== "number" || !Number.isFinite(rawResetsAt))) {
    throw new TypeError("app-server rateLimits.primary.resetsAt must be a finite number or null");
  }
  const resetsAt = rawResetsAt as number | null;

  return {
    remainingPercent: Math.max(0, Math.min(100, 100 - usedPercent)),
    resetAt: resetsAt,
    stale: false
  };
}

export class CodexAppServerClient {
  private readonly executable: string;
  private readonly requestTimeoutMs: number;
  private readonly spawnCodex: SpawnCodex;
  private child: ChildProcessWithoutNullStreams | undefined;
  private ready: Promise<void> | undefined;
  private nextRequestId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private stdoutBuffer = "";
  private readInFlight: Promise<UsageView> | undefined;
  private lastSuccessful: UsageView | undefined;
  private closed = false;

  constructor(options: AppServerOptions = {}) {
    this.executable = resolveCodexExecutable(options.executable);
    this.requestTimeoutMs = options.requestTimeoutMs ?? 8_000;
    this.spawnCodex = options.spawnCodex ?? defaultSpawnCodex;
  }

  readUsage(): Promise<UsageView> {
    if (this.readInFlight) return this.readInFlight;

    this.readInFlight = this.readCurrentUsage()
      .then((usage) => {
        this.lastSuccessful = usage;
        return usage;
      })
      .catch((error: unknown) => {
        if (this.lastSuccessful) return { ...this.lastSuccessful, stale: true };
        throw error;
      })
      .finally(() => {
        this.readInFlight = undefined;
      });
    return this.readInFlight;
  }

  close(): void {
    this.closed = true;
    const child = this.child;
    this.child = undefined;
    this.ready = undefined;
    this.rejectPending(new Error("Codex app-server client closed"));
    if (child && !child.killed) child.kill();
  }

  private async readCurrentUsage(): Promise<UsageView> {
    await this.ensureReady();
    return mapRateLimitsResponse(await this.request("account/rateLimits/read"));
  }

  private ensureReady(): Promise<void> {
    if (this.closed) return Promise.reject(new Error("Codex app-server client is closed"));
    if (this.ready) return this.ready;

    const child = this.spawnCodex(this.executable, ["app-server", "--stdio"]);
    this.child = child;
    this.stdoutBuffer = "";
    child.stdout.on("data", (chunk: Buffer | string) => this.onStdout(chunk.toString()));
    child.stderr.resume();
    child.stdin.once("error", (error) => this.onProcessFailure(child, error));
    child.once("error", (error) => this.onProcessFailure(child, error));
    child.once("exit", (code, signal) => {
      this.onProcessFailure(
        child,
        new Error(`Codex app-server exited (${signal ?? code ?? "unknown"})`)
      );
    });

    this.ready = this.request("initialize", { clientInfo: CLIENT_INFO })
      .then(() => {
        this.send({ method: "initialized", params: {} });
      })
      .catch((error: unknown) => {
        this.resetChild(child);
        throw error;
      });
    return this.ready;
  }

  private request(method: string, params?: JsonObject): Promise<unknown> {
    const id = this.nextRequestId++;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        const error = new Error(`Codex app-server request timed out: ${method}`);
        if (this.child) this.resetChild(this.child);
        this.rejectPending(error);
        reject(error);
      }, this.requestTimeoutMs);
      this.pending.set(id, { resolve, reject, timeout });
      this.send({ method, id, ...(params === undefined ? {} : { params }) });
    });
  }

  private send(message: JsonObject): void {
    if (!this.child?.stdin.writable) {
      throw new Error("Codex app-server stdin is unavailable");
    }
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private onStdout(chunk: string): void {
    this.stdoutBuffer += chunk;
    for (;;) {
      const newline = this.stdoutBuffer.indexOf("\n");
      if (newline < 0) return;
      const line = this.stdoutBuffer.slice(0, newline).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(newline + 1);
      if (!line) continue;

      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (!isObject(message) || typeof message.id !== "number") continue;
      const pending = this.pending.get(message.id);
      if (!pending) continue;
      this.pending.delete(message.id);
      clearTimeout(pending.timeout);

      if (isObject(message.error)) {
        const detail = typeof message.error.message === "string"
          ? message.error.message
          : "unknown RPC error";
        pending.reject(new Error(`Codex app-server request failed: ${detail}`));
      } else {
        pending.resolve(message.result);
      }
    }
  }

  private onProcessFailure(child: ChildProcessWithoutNullStreams, error: Error): void {
    if (this.child !== child) return;
    this.resetChild(child);
    this.rejectPending(error);
  }

  private resetChild(child: ChildProcessWithoutNullStreams): void {
    if (this.child !== child) return;
    this.child = undefined;
    this.ready = undefined;
    if (!child.killed) child.kill();
  }

  private rejectPending(error: Error): void {
    this.pending.forEach((pending) => {
      clearTimeout(pending.timeout);
      pending.reject(error);
    });
    this.pending.clear();
  }
}

export class CodexUsageService {
  private executable: string;
  private client: UsageClient;

  constructor(
    private readonly createClient: UsageClientFactory = (executable) =>
      new CodexAppServerClient({ executable }),
    initialExecutable?: string
  ) {
    this.executable = resolveCodexExecutable(initialExecutable);
    this.client = this.createClient(this.executable);
  }

  readUsage(): Promise<UsageView> {
    return this.client.readUsage();
  }

  setExecutable(value?: string): void {
    const executable = resolveCodexExecutable(value);
    if (executable === this.executable) return;

    const previous = this.client;
    this.executable = executable;
    this.client = this.createClient(executable);
    previous.close();
  }

  close(): void {
    this.client.close();
  }
}
