import "./styles.css";

import type {
  Location,
  MetroMapData,
  MetroMapEvent,
  MetroMapRequest,
  SavedLayout
} from "@shared/pipelineGraph";
import { showContextMenu, type MenuItem } from "./contextMenu";
import { createLayout, GROUP_MARGIN } from "./layout";
import { buildMetroMap, conditionText, type Source } from "./metroMap";
import { findNamedRoutes } from "./namedRoutes";
import { renderMetroflow, type RouteState } from "./metroflow/renderMetroflow";

const vscode = window.acquireVsCodeApi();
const post = (message: MetroMapRequest) => vscode.postMessage(message);

const readJson = (id: string) =>
  JSON.parse(document.getElementById(id)!.textContent!);

/** The colors and font of the editor. What the theme lacks has a default. */
function editorTheme() {
  const style = getComputedStyle(document.documentElement);
  const value = (name: string) =>
    style.getPropertyValue(`--vscode-${name}`).trim() || undefined;
  const theme = {
    background: value("editor-background"),
    text: value("editor-foreground"),
    fontFamily: value("font-family")
  };
  return Object.fromEntries(
    Object.entries(theme).filter(([, value]) => value !== undefined)
  );
}

/** What can be opened from a station, subworkflow or line. */
function menuItems(
  { definition, call, conditions }: Source,
  onlyConditions: boolean
): MenuItem[] {
  const item = (label: string, location?: Location): MenuItem[] =>
    location ? [{ label, action: () => post({ type: "open", location }) }] : [];
  return [
    ...(onlyConditions
      ? []
      : [...item("Open definition", definition), ...item("Open call", call)]),
    ...conditions.flatMap((c) =>
      item(`Open condition: ${conditionText(c)}`, c.location)
    )
  ];
}

/** What is drawn. Also reports what is wrong with the routes. */
function buildModel({ graph, routes }: MetroMapData) {
  const model = buildMetroMap(graph);
  if (!routes) return { ...model, namedRoutes: null };
  const named = findNamedRoutes(routes, model.map);
  post({ type: "routeWarnings", warnings: named.warnings });
  return { ...model, namedRoutes: named.routes };
}

async function main() {
  const layout = await createLayout();
  let savedLayout: SavedLayout | null = readJson("metro-map-layout");
  let model = buildModel(readJson("metro-map-data"));

  let routes: RouteState = { colors: new Map() };

  const render = () => {
    const { map, sources, namedRoutes } = model;
    renderMetroflow(map, {
      container: document.getElementById("metroflow-container")!,
      layout,
      groupMargin: GROUP_MARGIN,
      savedLayout,
      routes,
      namedRoutes,
      theme: editorTheme(),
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
        saveLayout(layout) {
          savedLayout = layout;
          post({ type: "saveLayout", layout });
        },
        reload() {
          routes = { colors: new Map() };
          render();
        },
        openMenu(event, id, { onlyConditions }) {
          showContextMenu(event, menuItems(sources.get(id)!, onlyConditions));
        }
      }
    });
  };

  window.addEventListener("message", (event: MessageEvent<MetroMapEvent>) => {
    model = buildModel(event.data.data);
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
