import "prismjs/themes/prism-tomorrow.css";
import "./styles.css";

import type {
  Location,
  MetroMapEvent,
  MetroMapRequest,
  PipelineGraph
} from "@shared/pipelineGraph";
import { createLayout, GROUP_MARGIN } from "./layout";
import {
  buildMetroMap,
  conditionText,
  defaultCollapsed,
  type Source
} from "./metroMap";
import { renderMetroflow, type CodeTarget } from "./metroflow/metro_map.js";

/** The number of stations up to which subworkflows are initially expanded. */
const MAX_INITIAL_STATIONS = 50;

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

const codeRequests = new Map<number, (code: string) => void>();
let nextRequestId = 0;

function getCode(location: Location): Promise<string> {
  return new Promise((resolve) => {
    const requestId = nextRequestId++;
    codeRequests.set(requestId, resolve);
    post({ type: "getCode", requestId, location });
  });
}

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

/** Open the code of an item, or the condition that the user chooses. */
function openCode(target: CodeTarget, source: Source) {
  if (target.part === "code") {
    if (source.definition) {
      post({ type: "open", location: source.definition });
    }
    return;
  }
  const conditions = source.conditions.filter((c) => c.location);
  if (conditions.length === 1) {
    post({ type: "open", location: conditions[0].location! });
    return;
  }
  const dialog = document.createElement("dialog");
  dialog.className = "condition-picker";
  dialog.append("Which condition do you want to open?");
  for (const condition of conditions) {
    const button = document.createElement("button");
    button.textContent = conditionText(condition);
    button.addEventListener("click", () => {
      dialog.close();
      post({ type: "open", location: condition.location! });
    });
    dialog.append(button);
  }
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });
  document.body.append(dialog);
  dialog.showModal();
}

async function main() {
  const layout = await createLayout();
  let model = buildMetroMap(readJson("metro-map-data") as PipelineGraph);

  const render = () => {
    const { map, sources } = model;
    renderMetroflow(map, {
      container: "#metroflow-container",
      layout,
      collapsed: defaultCollapsed(map, MAX_INITIAL_STATIONS),
      groupMargin: GROUP_MARGIN,
      storage,
      theme: editorTheme(),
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
        openCode: (target) => openCode(target, sources.get(target.id)!),
        async getCode(target) {
          const definition = sources.get(target.id)?.definition;
          return definition ? getCode(definition) : "";
        }
      }
    });
  };

  window.addEventListener("message", (event: MessageEvent<MetroMapEvent>) => {
    const message = event.data;
    if (message.type === "update") {
      model = buildMetroMap(message.graph);
      render();
    } else if (message.type === "code") {
      codeRequests.get(message.requestId)?.(message.code);
      codeRequests.delete(message.requestId);
    }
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
