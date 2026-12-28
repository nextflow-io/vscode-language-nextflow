import * as path from "path";
import * as vscode from "vscode";

import type {
  Location,
  MetroMapEvent,
  MetroMapRequest,
  PipelineGraph
} from "../../shared/pipelineGraph";
import { buildMetroMapPreview } from "./buildMetroMapPreview";

/** The language server command that returns the graph of a pipeline. */
export const PREVIEW_PIPELINE = "nextflow.server.previewPipeline";

/** How long to wait after a script is saved before updating the map. */
const UPDATE_DELAY = 400;

/**
 * Show the metro map of the entry workflow of a script, or of a named
 * workflow, with every subworkflow that it calls.
 */
export async function previewMetroMap(
  context: vscode.ExtensionContext,
  uri: string,
  name?: string
) {
  let graph: PipelineGraph;
  try {
    graph = await fetchPipelineGraph(uri, name);
  } catch (e) {
    vscode.window.showErrorMessage(errorMessage(e));
    return;
  }
  if (graph.nodes.length === 0) {
    vscode.window.showInformationMessage(
      `${name ? `Workflow ${name}` : "The entry workflow"} doesn't call any processes.`
    );
    return;
  }
  warnAboutErrors(graph);

  const { extensionUri } = context;
  const panel = vscode.window.createWebviewPanel(
    "metro-map-preview",
    name ? `${name} metro map` : "Metro map",
    vscode.ViewColumn.Beside,
    {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(extensionUri, "media"),
        vscode.Uri.joinPath(extensionUri, "images")
      ],
      // the panel keeps its pan and zoom while it is hidden
      retainContextWhenHidden: true
    }
  );
  const post = (message: MetroMapEvent) => panel.webview.postMessage(message);
  const storage = new MetroMapStorage(context, uri, name);

  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  const update = async () => {
    const current = ++generation;
    try {
      const updated = await fetchPipelineGraph(uri, name);
      // a newer update may have finished first
      if (disposed || current !== generation) {
        return;
      }
      if (scriptsWithErrors(updated).join() !== scriptsWithErrors(graph).join())
        warnAboutErrors(updated);
      graph = updated;
      post({ type: "update", graph });
    } catch (e) {
      vscode.window.setStatusBarMessage(
        `$(warning) Metro map not updated: ${errorMessage(e)}`,
        8000
      );
    }
  };
  const onSave = vscode.workspace.onDidSaveTextDocument(({ uri }) => {
    if (graph.scripts.some((s) => sameUri(s.uri, uri))) {
      clearTimeout(timer);
      timer = setTimeout(update, UPDATE_DELAY);
    }
  });

  panel.onDidDispose(() => {
    disposed = true;
    clearTimeout(timer);
    onSave.dispose();
  });
  panel.webview.onDidReceiveMessage(async (message: MetroMapRequest) => {
    switch (message.type) {
      case "open":
        await openLocation(message.location);
        return;
      case "getCode":
        post({
          type: "code",
          requestId: message.requestId,
          code: await readLocation(message.location)
        });
        return;
      case "storage":
        await storage.set(message.key, message.value);
        return;
      case "saveFile":
        await saveFile(path.dirname(vscode.Uri.parse(uri).fsPath), message);
        return;
      case "toggleFullscreen":
        // the webview has focus, so this maximizes its editor group
        await vscode.commands.executeCommand(
          "workbench.action.toggleMaximizeEditorGroup"
        );
        return;
      case "notify":
        vscode.window.showInformationMessage(message.message);
        return;
    }
  });
  panel.webview.html = buildMetroMapPreview(
    graph,
    panel.webview,
    extensionUri,
    storage.all()
  );
}

async function fetchPipelineGraph(
  uri: string,
  name?: string
): Promise<PipelineGraph> {
  const res: { result?: PipelineGraph; error?: string } | null =
    await vscode.commands.executeCommand(PREVIEW_PIPELINE, uri, name ?? null);
  if (!res?.result) {
    throw new Error(res?.error ?? "Failed to render the metro map.");
  }
  return res.result;
}

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : `${e}`);

const sameUri = (a: string, b: vscode.Uri) =>
  vscode.Uri.parse(a).toString() === b.toString();

const scriptsWithErrors = (graph: PipelineGraph) =>
  graph.scripts
    .filter((s) => s.errors)
    .map((s) => vscode.workspace.asRelativePath(vscode.Uri.parse(s.uri)));

function warnAboutErrors(graph: PipelineGraph) {
  const scripts = scriptsWithErrors(graph);
  if (scripts.length > 0) {
    vscode.window.showWarningMessage(
      `The metro map may be incomplete because some scripts have errors: ${scripts.join(", ")}`
    );
  }
}

const toRange = ({ range: { start, end } }: Location) =>
  new vscode.Range(start.line, start.character, end.line, end.character);

/** Open a location, in the editor group where the file is already shown. */
async function openLocation(location: Location) {
  const uri = vscode.Uri.parse(location.uri);
  const range = toRange(location);
  const visible = vscode.window.visibleTextEditors.find(
    (e) => e.document.uri.toString() === uri.toString()
  );
  const editor = await vscode.window.showTextDocument(uri, {
    viewColumn: visible?.viewColumn ?? vscode.ViewColumn.One,
    // don't select a whole definition
    selection: range.isSingleLine
      ? range
      : new vscode.Range(range.start, range.start)
  });
  editor.revealRange(
    range,
    vscode.TextEditorRevealType.InCenterIfOutsideViewport
  );
}

/** Get the text of a location, or an empty string if it can't be read. */
async function readLocation(location: Location): Promise<string> {
  try {
    const document = await vscode.workspace.openTextDocument(
      vscode.Uri.parse(location.uri)
    );
    return document.getText(toRange(location));
  } catch {
    return "";
  }
}

async function saveFile(
  dir: string,
  { filename, data }: { filename: string; data: string }
) {
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file(path.join(dir, filename))
  });
  if (target) {
    await vscode.workspace.fs.writeFile(target, Buffer.from(data, "base64"));
  }
}

/** The key under which MetroFlow saves the appearance. */
const APPEARANCE_KEY = "metro-aesthetics";

/**
 * What MetroFlow saves: the layout of each map in the workspace, and the
 * appearance of all maps for all workspaces.
 */
class MetroMapStorage {
  private static readonly APPEARANCE = "nextflow.metroMap.appearance";

  private readonly layoutKey: string;

  constructor(
    private readonly context: vscode.ExtensionContext,
    uri: string,
    name?: string
  ) {
    this.layoutKey = `nextflow.metroMap.layout:${vscode.Uri.parse(uri)}#${name ?? ""}`;
  }

  private layout(): Record<string, string> {
    return this.context.workspaceState.get(this.layoutKey, {});
  }

  all(): Record<string, string> {
    const appearance = this.context.globalState.get<string>(
      MetroMapStorage.APPEARANCE
    );
    return {
      ...this.layout(),
      ...(appearance !== undefined && { [APPEARANCE_KEY]: appearance })
    };
  }

  /** Save a value, or remove it if it is null. */
  async set(key: string, value: string | null) {
    if (key === APPEARANCE_KEY) {
      await this.context.globalState.update(
        MetroMapStorage.APPEARANCE,
        value ?? undefined
      );
      return;
    }
    const { [key]: _, ...rest } = this.layout();
    await this.context.workspaceState.update(
      this.layoutKey,
      value !== null ? { ...rest, [key]: value } : rest
    );
  }
}
