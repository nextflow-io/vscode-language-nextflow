import * as vscode from "vscode";
import {
  LanguageClient,
  LanguageClientOptions,
  Executable
} from "vscode-languageclient/node";

import { buildConfigPreview, ConfigPreview } from "./utils/buildConfigPreview";
import { buildDagPreview } from "./utils/buildDagPreview";
import {
  cacheDir,
  fetchLanguageServer,
  resolveLanguageVersion
} from "./utils/fetchLanguageServer";
import { findJava, checkJavaVersion } from "./utils/findExecutable";
import { pruneLocalInstalls } from "./utils/installBundle";
import { PREVIEW_PIPELINE, previewMetroMap } from "./utils/previewMetroMap";
import type { TrackEvent } from "../telemetry";

const LABEL_RELOAD_WINDOW = "Reload Window";

let languageClient: LanguageClient | null = null;

// whether the language server is run with the Java from `nextflow.java.home`
let usesJava = false;

function resolveJava(): string | null {
  const javaPath = findJava();
  if (!javaPath) {
    const settingsJavaHome = vscode.workspace
      .getConfiguration("nextflow")
      .get<string>("java.home");
    if (settingsJavaHome) {
      vscode.window.showErrorMessage(
        "The `nextflow.java.home` setting does not point to a valid Java install."
      );
    } else {
      vscode.window.showErrorMessage(
        "Could not locate Java. Use the `nextflow.java.home` setting to configure Java manually."
      );
    }
    return null;
  }
  try {
    if (!checkJavaVersion(javaPath)) {
      vscode.window.showErrorMessage(
        `Java 17 or later is required to use the Nextflow language server (using path: ${javaPath}).`
      );
      return null;
    }
  } catch (e) {
    console.warn(`Failed to check Java version: ${e}`);
  }
  return javaPath;
}

function startLanguageServer() {
  vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window },
    (progress) => {
      return new Promise<void>(async (resolve, reject) => {
        const { versionPrefix, isPreview } = resolveLanguageVersion();
        let executable: Executable;
        usesJava = false;
        const server = await fetchLanguageServer(versionPrefix, isPreview);
        if (typeof server === "string") {
          resolve();
          vscode.window.showErrorMessage(server);
          return;
        }
        if (server.kind === "bundle") {
          executable = { command: server.path };
        } else {
          usesJava = true;
          const javaPath = resolveJava();
          if (!javaPath) {
            resolve();
            return;
          }
          const args = ["-jar", server.path];
          // uncomment to allow a debugger to attach to the language server
          // args.unshift("-agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=5005,quiet=y");
          executable = {
            command: javaPath,
            args: args
          };
        }
        progress.report({
          message: "Initializing Nextflow language server..."
        });
        const clientOptions: LanguageClientOptions = {
          documentSelector: [
            { scheme: "file", language: "nextflow" },
            { scheme: "file", language: "nextflow-config" }
          ],
          synchronize: {
            configurationSection: "nextflow"
          },
          middleware: {
            async provideCodeLenses(document, token, next) {
              const lenses = await next(document, token);
              return lenses?.flatMap(withMetroMapLens);
            }
          },
          uriConverters: {
            code2Protocol: (value: vscode.Uri) => {
              if (/^win32/.test(process.platform)) {
                // drive letters on Windows are encoded with %3A instead of :
                // but Java doesn't treat them the same
                return value.toString().replace("%3A", ":");
              } else {
                return value.toString();
              }
            },
            protocol2Code: (value) => vscode.Uri.parse(value)
          }
        };
        languageClient = new LanguageClient(
          "nextflow",
          "Nextflow Language Server",
          executable,
          clientOptions
        );
        try {
          await languageClient.start();
        } catch (e) {
          resolve();
          vscode.window.showErrorMessage(
            "The Nextflow extension failed to start."
          );
          return;
        }
        resolve();
        // remove old versions, keeping the most recent one as a fallback
        pruneLocalInstalls(cacheDir(versionPrefix), server.name).catch((e) =>
          console.warn(`Failed to remove old language server versions: ${e}`)
        );
      });
    }
  );
}

/**
 * Add a "Preview metro map" lens next to each "Preview DAG" lens, if the
 * language server supports it.
 */
function withMetroMapLens(lens: vscode.CodeLens): vscode.CodeLens[] {
  const commands =
    languageClient?.initializeResult?.capabilities.executeCommandProvider
      ?.commands;
  if (
    lens.command?.command !== "nextflow.previewDag" ||
    !commands?.includes(PREVIEW_PIPELINE)
  ) {
    return [lens];
  }
  const metroMapLens = new vscode.CodeLens(lens.range, {
    title: "Preview metro map",
    command: "nextflow.previewMetroMap",
    arguments: lens.command.arguments
  });
  return [lens, metroMapLens];
}

async function previewDag(
  context: vscode.ExtensionContext,
  uri: string,
  name?: string
) {
  const mediaPath = vscode.Uri.joinPath(context.extensionUri, "media");
  const res: any = await vscode.commands.executeCommand(
    "nextflow.server.previewDag",
    uri,
    name
  );
  if (!res || !res.result) {
    const message = res?.error ?? "Failed to render DAG preview.";
    vscode.window.showErrorMessage(message);
    return;
  }
  const content = res.result;
  const panel = vscode.window.createWebviewPanel(
    "dag-preview",
    "DAG Preview",
    vscode.ViewColumn.Beside,
    {
      enableCommandUris: true,
      enableScripts: true,
      localResourceRoots: [mediaPath],
      // the panel keeps its pan and zoom while it is hidden
      retainContextWhenHidden: true
    }
  );
  const mermaidLibUri = panel.webview.asWebviewUri(
    vscode.Uri.joinPath(mediaPath, "mermaid.min.js")
  );
  panel.webview.html = buildDagPreview(
    content,
    name ?? "Entry",
    mermaidLibUri,
    panel.webview.cspSource
  );
}

async function fetchConfigPreview(
  uri: string,
  name: string,
  profiles: string[],
  qualifiedName: string | null
): Promise<ConfigPreview | null> {
  const res: any = await vscode.commands.executeCommand(
    "nextflow.server.previewConfig",
    uri,
    name,
    profiles,
    qualifiedName
  );
  if (!res || !res.result) {
    const message = res?.error ?? "Failed to render config preview.";
    vscode.window.showErrorMessage(message);
    return null;
  }
  return res.result as ConfigPreview;
}

async function previewConfig(
  uri: string,
  name: string,
  qualifiedName: string | null = null
) {
  const data = await fetchConfigPreview(uri, name, [], qualifiedName);
  if (!data) return;

  const panel = vscode.window.createWebviewPanel(
    "config-preview",
    `${qualifiedName ?? name} config`,
    vscode.ViewColumn.Beside,
    // the panel keeps profile, filter and scroll state while it is hidden
    { enableScripts: true, retainContextWhenHidden: true }
  );
  panel.webview.html = buildConfigPreview(data);

  // the previews are resolved concurrently, so a selection that is made while
  // an earlier one is still pending must not be overwritten by it
  let pending = 0;
  let disposed = false;
  panel.onDidDispose(() => {
    disposed = true;
  });

  panel.webview.onDidReceiveMessage(async (message) => {
    if (message.type === "open") {
      const position = new vscode.Position(Math.max(message.line - 1, 0), 0);
      await vscode.window.showTextDocument(vscode.Uri.parse(message.uri), {
        viewColumn: vscode.ViewColumn.One,
        selection: new vscode.Range(position, position)
      });
    }
    // The cascade has to be resolved again for a new profile selection: a
    // profile is merged into the base config before the process selectors
    // are applied, so the winning setting cannot be filtered client-side.
    if (message.type === "profiles") {
      const generation = ++pending;
      const updated = await fetchConfigPreview(
        uri,
        name,
        message.profiles,
        qualifiedName
      );
      if (updated && generation === pending && !disposed)
        panel.webview.postMessage({ type: "update", data: updated });
    }
  });
}

function restartLanguageServer() {
  if (!languageClient) {
    startLanguageServer();
    return;
  }
  let oldLanguageClient = languageClient;
  languageClient = null;
  oldLanguageClient.stop().then(
    () => {
      startLanguageServer();
    },
    () => {
      vscode.window
        .showWarningMessage(
          "To apply new settings for Nextflow, please reload the window.",
          LABEL_RELOAD_WINDOW
        )
        .then((action) => {
          if (action === LABEL_RELOAD_WINDOW) {
            vscode.commands.executeCommand("workbench.action.reloadWindow");
          }
        });
    }
  );
}

export function stopLanguageServer(): Thenable<void> {
  if (!languageClient) {
    return Promise.resolve();
  }
  return languageClient.stop();
}

export function activateLanguageServer(
  context: vscode.ExtensionContext,
  trackEvent: TrackEvent
) {
  vscode.workspace.onDidChangeConfiguration(
    (event: vscode.ConfigurationChangeEvent) => {
      const shouldRestart =
        (usesJava && event.affectsConfiguration("nextflow.java.home")) ||
        event.affectsConfiguration("nextflow.languageVersion");
      if (shouldRestart) {
        restartLanguageServer();
      }
    }
  );
  vscode.commands.registerCommand("nextflow.previewDag", (uri, name) => {
    previewDag(context, uri, name);
  });
  vscode.commands.registerCommand("nextflow.previewMetroMap", (uri, name) => {
    previewMetroMap(context, uri, name);
  });
  vscode.commands.registerCommand(
    "nextflow.previewConfig",
    (uri, name, qualifiedName) => {
      previewConfig(uri, name, qualifiedName ?? null);
    }
  );
  vscode.commands.registerCommand("nextflow.languageServer.restart", () => {
    restartLanguageServer();
  });
  vscode.commands.registerCommand("nextflow.languageServer.stop", () => {
    stopLanguageServer();
  });
  vscode.commands.registerCommand(
    "nextflow.openFileFromWebview",
    async (uriString: string) => {
      if (!uriString) {
        vscode.window.showErrorMessage("Missing file URI.");
        return;
      }
      trackEvent("openFileFromWebview");
      const uri = vscode.Uri.parse(uriString);
      await vscode.window.showTextDocument(uri, {
        viewColumn: vscode.ViewColumn.One
      });
    }
  );
  startLanguageServer();
}
