import * as d3 from "d3";

import type { SavedLayout } from "@shared/pipelineGraph";
import {
  findShortcuts,
  type Layout,
  type LayoutEdge,
  type LayoutNode
} from "../layout";
import type { MetroMap } from "../metroMap";
import { getFacts } from "../facts";
import type { NamedRoute } from "../namedRoutes";
import { assignColors, findRoutes } from "../routes";
import { getLineColor, getSubworkflowColors, MAX_ROUTES } from "./colors";
import { enableDragging } from "./dragging";
import { highlightRoute } from "./highlight";
import { createLegend } from "./legend";
import { createLines } from "./lines";
import {
  getDepth,
  getShownGraph,
  type MapEdge,
  type MapNode,
  hasCollapsedAncestor,
  type Point,
  type ShownGraph
} from "./shownGraph";
import { drawStations } from "./stations";
import { drawSubworkflows } from "./subworkflows";
import { DEFAULT_THEME, type Theme } from "./theme";
import { createExportPanel, createToolbar } from "./toolbar";
import { createView } from "./view";

/** What the map remembers of its routes when it is drawn again. */
export interface RouteState {
  /** The last color of each connection. */
  colors: Map<string, number>;
  /** The color of the route that is highlighted, if any. */
  highlighted?: number;
}

export interface MetroflowOptions {
  /** Must have a size, the map fills it. */
  container: HTMLElement;
  /** Places what is shown, each time that a subworkflow is collapsed or expanded. */
  layout: (nodes: LayoutNode[], edges: LayoutEdge[]) => Layout;
  /** Space between a subworkflow box and what it contains. */
  groupMargin: number;
  /** What was last given to `host.saveLayout` for this map, if any. */
  savedLayout: SavedLayout | null;
  /** Updated by the map. */
  routes: RouteState;
  /** The routes to show instead of the longest ones, if any. */
  namedRoutes: NamedRoute[] | null;
  /** On a dark background, the backgrounds of the subworkflows are dark shades. */
  theme?: Partial<Theme>;
  /** What the map asks of the page it is embedded in. */
  host: {
    saveFile(filename: string, blob: Blob): void;
    /** Keep the layout for the next time, or forget it if it is null. */
    saveLayout(layout: SavedLayout | null): void;
    /** Show the map again after the layout was reset. */
    reload(): void;
    /**
     * Show the menu to open the definition, call or conditions of a station
     * (by id) or a subworkflow (by path).
     */
    openMenu(
      event: MouseEvent,
      id: string,
      options: { onlyConditions: boolean }
    ): void;
  };
}

/**
 * Draw a metro map. Drawing in the same container again replaces the map, and
 * keeps its zoom and pan.
 */
export function renderMetroflow(
  map: MetroMap,
  options: MetroflowOptions
): void {
  const { host, namedRoutes } = options;
  const theme = { ...DEFAULT_THEME, ...options.theme };
  const view = createView(options.container, theme.background);

  const paths = Object.keys(map.subworkflows);
  const colors = getSubworkflowColors(paths, theme.background);
  const savedLayout = options.savedLayout ?? { positions: {}, expanded: [] };
  // The expanded ones are saved, so that one that is added to the workflow
  // starts collapsed
  const collapsed = new Set(
    paths.filter((path) => !savedLayout.expanded.includes(path))
  );

  // named routes without a color take those of the palette in turn
  let uncolored = 0;
  const namedColors = namedRoutes?.map(
    ({ color }) =>
      color ?? getLineColor(uncolored++ % MAX_ROUTES, theme.background)
  );
  const colorOf = (route: number | undefined) =>
    (route !== undefined && namedColors?.[route]) ||
    getLineColor(route, theme.background);

  /** Highlight a route of what is drawn, or none. */
  let highlight: (route: number | undefined) => void = () => {};
  const toggleHighlight = (route: number) =>
    highlight(route === options.routes.highlighted ? undefined : route);

  const legend =
    namedRoutes &&
    createLegend(
      view.root,
      namedRoutes.map(({ name }, route) => ({
        route,
        name,
        color: colorOf(route)
      })),
      toggleHighlight
    );

  /** The centre of a subworkflow as it is drawn, collapsed or not. */
  let centerOf: (path: string) => Point | null = () => null;

  function saveLayout() {
    savedLayout.expanded = paths.filter((path) => !collapsed.has(path));
    host.saveLayout(savedLayout);
  }

  /** Place what is shown. The positions chosen by the user take precedence. */
  function place(graph: ShownGraph) {
    const { nodes, edges } = graph;
    const { positions, shortcuts } = options.layout(nodes, edges);
    for (const node of nodes) {
      const { x, y } =
        savedLayout.positions[node.id] ?? positions.get(node.id)!;
      node.x = x;
      node.y = y;
    }
    for (const edge of edges) {
      edge.shortcut = shortcuts.has(edge);
    }
    if (namedRoutes) {
      graph.edges = splitByRoute(edges, namedRoutes);
    } else {
      colorRoutes(nodes, edges);
    }
    // shortcuts are drawn below the other lines, and the first routes on top
    const order = ({ shortcut, route }: MapEdge) =>
      shortcut ? 0 : route === undefined ? 1 : 2 + 1 / (1 + route);
    graph.edges.sort((a, b) => order(a) - order(b));
  }

  /** Replace each line that is on named routes by a line for each of them. */
  function splitByRoute(edges: MapEdge[], routes: NamedRoute[]): MapEdge[] {
    const split = new Set<MapEdge>();
    const lines = routes.flatMap(({ connections }, route) => {
      const onRoute = edges.filter((edge) =>
        edge.connections.some((id) => connections.has(id))
      );
      // what bypasses a longer way on the route itself is not drawn for it
      const shortcuts = findShortcuts(onRoute);
      return onRoute
        .filter((edge) => !shortcuts.has(edge))
        .map((edge): MapEdge => {
          split.add(edge);
          return { ...edge, route, shortcut: false };
        });
    });
    return [...edges.filter((edge) => !split.has(edge)), ...lines];
  }

  /** Find the main routes, and give a color to each. */
  function colorRoutes(nodes: MapNode[], edges: MapEdge[]) {
    const facts = new Map(nodes.map((n) => [n.id, getFacts(n.conditions)]));
    const routes = findRoutes(
      edges.filter((edge) => !edge.shortcut),
      MAX_ROUTES,
      (id) => facts.get(id)!
    );
    const colors = assignColors(routes, options.routes.colors);
    routes.forEach((route, i) =>
      route.forEach((edge) => (edge.route = colors[i]))
    );
  }

  function draw() {
    const graph = getShownGraph(map, colors, collapsed);
    place(graph);

    const layers = view.clear({
      subworkflows: "subworkflows",
      lines: "edges",
      arrows: "edge-arrows",
      stations: "stations",
      labels: "labels"
    });
    const stations = drawStations(layers, graph.nodes, theme, {
      openMenu: (event, id) =>
        host.openMenu(event, id, { onlyConditions: false }),
      expand: (path) => setCollapsed([path], false)
    });
    const subworkflows = drawSubworkflows(
      layers.subworkflows,
      graph,
      stations.boxes,
      options.groupMargin,
      theme,
      (path) => setCollapsed([path], true)
    );
    const lines = createLines(layers, graph, stations.boxes, colorOf, {
      // a line has the conditions of the station that it leaves
      openMenu: (event, from) =>
        host.openMenu(event, from.collapsed?.path ?? from.id, {
          onlyConditions: true
        }),
      selectRoute: (route) => toggleHighlight(route)
    });
    const shown = new Set(graph.edges.flatMap(({ route }) => route ?? []));
    highlight = (route) => {
      options.routes.highlighted = route;
      highlightRoute(layers, graph, route);
      legend?.update(shown, route);
    };
    subworkflows.update();
    lines.update();

    // the route may be gone since the map was last drawn
    const { highlighted } = options.routes;
    highlight(
      highlighted !== undefined && shown.has(highlighted)
        ? highlighted
        : undefined
    );
    d3.select(view.svg).on("click", () => highlight(undefined));

    enableDragging(
      view,
      graph,
      {
        stations,
        lines: {
          update(nodeIds) {
            lines.update(nodeIds);
            // the arrows are new
            highlightRoute(layers, graph, options.routes.highlighted);
          }
        },
        subworkflows
      },
      {
        move({ id, x, y }) {
          savedLayout.positions[id] = { x, y };
        },
        end: saveLayout
      }
    );

    centerOf = (path) => {
      const box = subworkflows.get(path);
      return box
        ? { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }
        : (graph.nodes.find((n) => n.collapsed?.path === path) ?? null);
    };
  }

  /**
   * Collapse or expand subworkflows, and place what is then shown. A single
   * subworkflow stays where it is in the view, so that the user does not lose
   * it.
   */
  function setCollapsed(changed: string[], collapse: boolean) {
    if (changed.length === 0) return;
    const before = changed.length === 1 ? centerOf(changed[0]) : null;
    for (const path of changed) {
      if (collapse) {
        collapsed.add(path);
      } else {
        collapsed.delete(path);
      }
    }
    // the positions chosen by the user are those of another map
    savedLayout.positions = {};
    saveLayout();
    draw();

    const after = before && centerOf(changed[0]);
    if (after) {
      view.restore({ x: before.x - after.x, y: before.y - after.y });
    } else {
      view.fit();
    }
  }

  /** Collapse the deepest expanded subworkflows. */
  function collapseDeepest() {
    const expanded = paths.filter(
      (path) => !collapsed.has(path) && !hasCollapsedAncestor(path, collapsed)
    );
    const depth = d3.max(expanded, (path) => getDepth(path));
    setCollapsed(
      expanded.filter((path) => getDepth(path) === depth),
      true
    );
  }

  /** Expand the outermost collapsed subworkflows. */
  function expandOutermost() {
    const outermost = [...collapsed].filter(
      (path) => !hasCollapsedAncestor(path, collapsed)
    );
    const depth = d3.min(outermost, (path) => getDepth(path));
    setCollapsed(
      outermost.filter((path) => getDepth(path) === depth),
      false
    );
  }

  const exportPanel = createExportPanel(view.root, view.svg, host.saveFile);
  createToolbar(view.root, {
    export: exportPanel.toggle,
    collapse: collapseDeepest,
    expand: expandOutermost,
    resetLayout() {
      host.saveLayout(null);
      host.reload();
    }
  });

  draw();
  view.restore({ x: 0, y: 0 });
}
