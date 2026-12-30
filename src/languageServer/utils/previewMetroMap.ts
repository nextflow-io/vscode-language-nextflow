import * as path from "path";
import * as vscode from "vscode";

import type {
  Location,
  MetroMapEvent,
  MetroMapRequest,
  PipelineGraph,
  RoutesConfig,
  SavedLayout
} from "../../shared/pipelineGraph";
import { buildMetroMapPreview } from "./buildMetroMapPreview";
import { isRoutesFile, readRoutes, ROUTES_FILE } from "./routesFile";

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

  let lastWarnings = "";
  const warnAboutRoutes = (warnings: string[]) => {
    const text = warnings.join("; ");
    // don't repeat it each time that a script is saved
    if (text && text !== lastWarnings) {
      vscode.window.showWarningMessage(`${ROUTES_FILE}: ${text}`);
    }
    lastWarnings = text;
  };
  /** The routes are those of the whole pipeline, not of a named workflow. */
  const fetchRoutes = async (): Promise<RoutesConfig | null> => {
    if (name) return null;
    try {
      return await readRoutes(uri);
    } catch (e) {
      // a syntax error also shows the code, on more lines
      warnAboutRoutes([errorMessage(e).split("\n")[0]]);
      return null;
    }
  };
  const routes = await fetchRoutes();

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
  const layoutKey = `nextflow.metroMap.savedLayout:${vscode.Uri.parse(uri)}#${name ?? ""}`;

  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  const update = async () => {
    const current = ++generation;
    try {
      const [updated, routes] = await Promise.all([
        fetchPipelineGraph(uri, name),
        fetchRoutes()
      ]);
      // a newer update may have finished first
      if (disposed || current !== generation) {
        return;
      }
      if (scriptsWithErrors(updated).join() !== scriptsWithErrors(graph).join())
        warnAboutErrors(updated);
      graph = updated;
      post({ type: "update", data: { graph, routes } });
    } catch (e) {
      vscode.window.setStatusBarMessage(
        `$(warning) Metro map not updated: ${errorMessage(e)}`,
        8000
      );
    }
  };
  const onSave = vscode.workspace.onDidSaveTextDocument(({ uri }) => {
    if (
      graph.scripts.some((s) => sameUri(s.uri, uri)) ||
      (!name && isRoutesFile(uri))
    ) {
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
      case "saveLayout":
        await context.workspaceState.update(
          layoutKey,
          message.layout ?? undefined
        );
        return;
      case "saveFile":
        await saveFile(path.dirname(vscode.Uri.parse(uri).fsPath), message);
        return;
      case "routeWarnings":
        warnAboutRoutes(message.warnings);
        return;
    }
  });
  panel.webview.html = buildMetroMapPreview(
    { graph, routes },
    panel.webview,
    extensionUri,
    context.workspaceState.get<SavedLayout>(layoutKey)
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
