import { assert, describe, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { parsePermissionRequest } from "@t3tools/provider-acp/server/runtimeModel";
import * as ProviderEventLoggers from "@t3tools/provider-core/server/ProviderEventLoggers";
import * as AdapterHarness from "@t3tools/provider-testing/adapterHarness";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { KiroSettings } from "../settings.ts";
import { kiroApprovalPresentation } from "./acpSupport.ts";
import { KiroDriver } from "./driver.ts";
import { buildInitialKiroProviderSnapshot, kiroAuthFromWhoami } from "./status.ts";

const decodeKiroSettings = Schema.decodeEffect(KiroSettings);

describe("KiroDriver", () => {
  it.effect("reports that Kiro can generate application text", () =>
    Effect.gen(function* () {
      const settings = yield* decodeKiroSettings({ enabled: true });
      const snapshot = yield* buildInitialKiroProviderSnapshot(settings);
      assert.strictEqual(snapshot.supportsTextGeneration, true);
    }),
  );

  // Outputs recorded from `kiro-cli whoami --format json` on Kiro CLI 2.27.0.
  it("reads the sign-in state from kiro-cli whoami", () => {
    assert.deepEqual(kiroAuthFromWhoami({ code: 1, stdout: '{"account":null}\n' }, {}), {
      status: "unauthenticated",
    });
    assert.deepEqual(
      kiroAuthFromWhoami({ code: 0, stdout: '{"accountType":"ApiKey","email":null}\n' }, {}),
      { status: "authenticated", type: "api_key", label: "Kiro API key" },
    );
    assert.deepEqual(
      kiroAuthFromWhoami(
        { code: 0, stdout: '{"accountType":"BuilderId","email":"dev@example.com"}\n' },
        {},
      ),
      { status: "authenticated", label: "Kiro account", email: "dev@example.com" },
    );
    assert.deepEqual(kiroAuthFromWhoami({ code: 2, stdout: "error: service error" }, {}), {
      status: "unknown",
    });
    assert.deepEqual(kiroAuthFromWhoami(undefined, {}), { status: "unknown" });
  });

  it("extracts Kiro file-change approval details from _meta.kiro.files and consent resources", () => {
    const turnReview = {
      sessionId: "sess-1",
      toolCall: {
        toolCallId: "turn_approval_1",
        status: "pending" as const,
        title: "Review changes",
      },
      options: [{ optionId: "accept", name: "Accept changes", kind: "allow_once" as const }],
      _meta: {
        kiro: {
          type: "turn_approval",
          files: [
            { path: "/repo/a.ts", toolCallId: "tool-1" },
            { path: "file:///repo/a.ts", toolCallId: "tool-1" },
            { path: "/repo/b.ts", toolCallId: "tool-2" },
          ],
        },
      },
    };
    assert.deepEqual(kiroApprovalPresentation(turnReview, parsePermissionRequest(turnReview)), {
      requestKind: "file-change",
      prompt: "/repo/a.ts\n/repo/b.ts",
    });

    const consentOnly = {
      sessionId: "sess-1",
      toolCall: { toolCallId: "tool-1", status: "pending" as const, title: "Write File" },
      options: [{ optionId: "accept", name: "Allow", kind: "allow_once" as const }],
      _meta: {
        kiro: {
          toolId: "fs_write",
          consent: { capability: "fs_write", resource: "probe.txt" },
        },
      },
    };
    assert.deepEqual(kiroApprovalPresentation(consentOnly, parsePermissionRequest(consentOnly)), {
      requestKind: "file-change",
      prompt: "probe.txt",
    });

    const kindlessWriteWithPath = {
      sessionId: "sess-1",
      toolCall: {
        toolCallId: "tool-2",
        status: "pending" as const,
        title: "Write File",
        rawInput: { path: "probe.txt" },
      },
      options: [{ optionId: "accept", name: "Allow", kind: "allow_once" as const }],
      _meta: {
        kiro: {
          toolId: "fs_write",
          consent: { capability: "fs_write", resource: "probe.txt" },
        },
      },
    };
    const parsedKindlessWrite = parsePermissionRequest(kindlessWriteWithPath);
    const kindlessPresentation = kiroApprovalPresentation(
      kindlessWriteWithPath,
      parsedKindlessWrite,
    );
    assert.deepEqual(kindlessPresentation, {
      requestKind: "file-change",
      prompt: "probe.txt",
    });
    assert.equal(kindlessPresentation?.prompt ?? parsedKindlessWrite.detail, "probe.txt");

    const kindlessReadWithWhitespace = {
      sessionId: "sess-1",
      toolCall: { toolCallId: "tool-3", status: "pending" as const, title: "Read File" },
      options: [{ optionId: "accept", name: "Allow", kind: "allow_once" as const }],
      _meta: {
        kiro: {
          toolId: "fs_read",
          consent: { capability: "fs_read", resource: " notes.md " },
        },
      },
    };
    assert.deepEqual(
      kiroApprovalPresentation(
        kindlessReadWithWhitespace,
        parsePermissionRequest(kindlessReadWithWhitespace),
      ),
      {
        requestKind: "file-read",
        prompt: "Read  notes.md ",
      },
    );

    const typedReadWithTrailingWhitespace = {
      sessionId: "sess-1",
      toolCall: {
        toolCallId: "tool-4",
        kind: "read" as const,
        status: "pending" as const,
        title: "Read File",
      },
      options: [{ optionId: "accept", name: "Allow", kind: "allow_once" as const }],
      _meta: {
        kiro: {
          toolId: "fs_read",
          consent: { capability: "fs_read", resource: "notes.md " },
        },
      },
    };
    assert.deepEqual(
      kiroApprovalPresentation(
        typedReadWithTrailingWhitespace,
        parsePermissionRequest(typedReadWithTrailingWhitespace),
      ),
      {
        prompt: "Read notes.md ",
      },
    );

    const typedReadWithMultiplePaths = {
      sessionId: "sess-1",
      toolCall: {
        toolCallId: "tool-5",
        kind: "read" as const,
        status: "pending" as const,
        title: "Read File",
        locations: [{ path: "/repo/a.ts" }, { path: "/repo/b.ts" }],
      },
      options: [{ optionId: "accept", name: "Allow", kind: "allow_once" as const }],
      _meta: {
        kiro: {
          toolId: "fs_read",
          consent: { capability: "fs_read", resource: "/repo/a.ts" },
        },
      },
    };
    const parsedMultiRead = parsePermissionRequest(typedReadWithMultiplePaths);
    const multiReadPresentation = kiroApprovalPresentation(
      typedReadWithMultiplePaths,
      parsedMultiRead,
    );
    assert.equal(
      multiReadPresentation?.prompt ?? parsedMultiRead.detail,
      "Read /repo/a.ts\nRead /repo/b.ts",
    );
    assert.isUndefined(multiReadPresentation);

    const commandSubjectWithConsent = {
      sessionId: "sess-1",
      subject: { type: "command" as const, command: "git status --short", cwd: "/repo" },
      toolCall: {
        toolCallId: "tool-6",
        status: "pending" as const,
        title: "Run command",
      },
      options: [{ optionId: "accept", name: "Allow", kind: "allow_once" as const }],
      _meta: {
        kiro: {
          toolId: "execute_bash",
          consent: { capability: "execute_bash", resource: "stale-resource" },
        },
      },
    };
    const parsedCommandSubject = parsePermissionRequest(commandSubjectWithConsent);
    const commandSubjectPresentation = kiroApprovalPresentation(
      commandSubjectWithConsent,
      parsedCommandSubject,
    );
    assert.equal(
      commandSubjectPresentation?.prompt ?? parsedCommandSubject.detail,
      "git status --short",
    );
    assert.isUndefined(commandSubjectPresentation);
  });
});

const homeBinarySettings = Schema.decodeSync(KiroSettings)({ binaryPath: "~/.local/bin/kiro-cli" });

const layerTest = AdapterHarness.testLayer({ runBackgroundWork: false }).pipe(
  Layer.provideMerge(
    Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make(() => Effect.die("Probing Kiro must not make an HTTP request")),
    ),
  ),
  Layer.provideMerge(
    Layer.succeed(
      ProviderEventLoggers.ProviderEventLoggers,
      ProviderEventLoggers.NoOpProviderEventLoggers,
    ),
  ),
);

/** Records each spawned command and answers only `--version`. */
function recordingSpawner(launches: Array<string>) {
  return ChildProcessSpawner.make((command) => {
    const standard = ChildProcess.isStandardCommand(command);
    if (standard) launches.push(command.command);
    const version = standard && command.args.join(" ") === "--version";
    return Effect.succeed(
      ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(version ? 0 : 2)),
        exitStatus: Effect.succeed({
          _tag: "Exited",
          code: ChildProcessSpawner.ExitCode(version ? 0 : 2),
        }),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        stdin: Sink.drain,
        stdout: version ? Stream.encodeText(Stream.make("2.32.0\n")) : Stream.empty,
        stderr: Stream.empty,
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      }),
    );
  });
}

it.layer(layerTest)("KiroDriver binary path", (it) => {
  it.effect("probes a ~/ binary path from the home directory", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const launches: Array<string> = [];
      const instance = yield* KiroDriver.create({
        instanceId: ProviderInstanceId.make("kiro-home"),
        displayName: undefined,
        accentColor: undefined,
        enabled: true,
        environment: [{ name: "KIRO_HOME", value: "/test-home/.kiro", sensitive: false }],
        config: homeBinarySettings,
      }).pipe(
        Effect.provideService(HostProcess.HomeDirectory, "/test-home"),
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, recordingSpawner(launches)),
      );
      const snapshot = yield* instance.snapshot.refresh;
      assert.isNotEmpty(launches);
      assert.deepEqual(
        [...new Set(launches)],
        [path.join("/test-home", ".local", "bin", "kiro-cli")],
      );
      assert.isTrue(snapshot.installed);
    }),
  );
});
