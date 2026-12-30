import "./styles.css";

import type {
  MetroMapEvent,
  MetroMapRequest,
  OpenTarget,
  PipelineGraph
} from "@shared/pipelineGraph";
import { createLayout, GROUP_MARGIN } from "./layout";
import { buildMetroMap, conditionText, type Source } from "./metroMap";
import { renderMetroflow } from "./metroflow/metro_map.js";

const vscode = window.acquireVsCodeApi();
const post = (message: MetroMapRequest) => vscode.postMessage(message);

const readJson = (id: string) =>
  JSON.parse(document.getElementById(id)!.textContent!);

/**
 * The layout of this map and the appearance, which the extension saves, since
 * all webviews share the same local storage.
 */
const stored: Record<string, string> = readJson("metro-map-storage");
const storage = {
  getItem: (key: string) => stored[key] ?? null,
  setItem(key: string, value: string) {
    if (stored[key] !== value) {
      stored[key] = value;
      post({ type: "storage", key, value });
    }
  },
  removeItem(key: string) {
    if (key in stored) {
      delete stored[key];
      post({ type: "storage", key, value: null });
    }
  }
};

/** The colors of the editor. A color that the theme lacks has a default. */
function editorTheme() {
  const style = getComputedStyle(document.documentElement);
  const color = (name: string) =>
    style.getPropertyValue(`--vscode-${name}`).trim() || undefined;
  const theme = {
    background: color("editor-background"),
    text: color("editor-foreground")
  };
  return Object.fromEntries(
    Object.entries(theme).filter(([, value]) => value !== undefined)
  );
}

/** What can be opened from a station, subworkflow or line. */
function openTargets(
  { definition, conditions }: Source,
  onlyConditions: boolean
): OpenTarget[] {
  const targets: OpenTarget[] = conditions.flatMap((condition) =>
    condition.location
      ? { label: conditionText(condition), location: condition.location }
      : []
  );
  if (definition && !onlyConditions) {
    targets.unshift({ label: "Code", location: definition });
  }
  return targets;
}

async function main() {
  const layout = await createLayout();
  let model = buildMetroMap(readJson("metro-map-data") as PipelineGraph);

  const render = () => {
    const { map, sources } = model;
    renderMetroflow(map, {
      container: "#metroflow-container",
      layout,
      collapsed: Object.keys(map.subworkflows),
      groupMargin: GROUP_MARGIN,
      storage,
      theme: editorTheme(),
      aesthetics: { palette: "nfcore" },
      keepView: true,
      export: { pngScales: [3], copy: false },
      // what a webview can't do itself
      host: {
        saveFile(filename, blob) {
          const reader = new FileReader();
          reader.onload = () => {
            const url = reader.result as string;
            const data = url.slice(url.indexOf(",") + 1);
            post({ type: "saveFile", filename, data });
          };
          reader.readAsDataURL(blob);
        },
        toggleFullscreen: () => post({ type: "toggleFullscreen" }),
        notify: (message) => post({ type: "notify", message }),
        reload: render,
        openSource(id, { onlyConditions }) {
          const targets = openTargets(sources.get(id)!, onlyConditions);
          if (targets.length > 0) {
            post({ type: "open", targets });
          }
        }
      }
    });
  };

  window.addEventListener("message", (event: MessageEvent<MetroMapEvent>) => {
    model = buildMetroMap(event.data.graph);
    render();
  });

  // VS Code sets the theme colors on the root element
  new MutationObserver(render).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["style"]
  });
  render();
}

main().catch((e) => {
  console.error(e);
  document.getElementById("metroflow-container")!.textContent =
    `Failed to draw the metro map: ${e instanceof Error ? e.message : e}`;
});
