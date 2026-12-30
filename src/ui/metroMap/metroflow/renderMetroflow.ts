import * as d3 from "d3";

import type { SavedLayout } from "@shared/pipelineGraph";
import type { Layout, LayoutEdge, LayoutNode } from "../layout";
import type { MapSubworkflow, MetroMap, Station } from "../metroMap";
import { chooseColors, isDark } from "./colors";
import type { Box } from "./exportMap";
import { createExportPanel, createToolbar } from "./toolbar";

// Colors and font of the map, which a page can change to match its own (options.theme)
const DEFAULT_THEME = {
  background: "#fff", // behind the map
  text: "#000", // station labels
  fontFamily: "sans-serif",
  stationFill: "white",
  stationStroke: "#525252ff",
  terminusFill: "#7B7B7B" // inputs and outputs of the workflow
};

const FONT_SIZE = 12;

// Cursors tell what the mouse does: pan the map, or move an item. Texts and arrows let the
// mouse through to what they are drawn on.
const STYLE = `
#MetroMapSvg { cursor: grab; }
#MetroMapSvg text, #MetroMapSvg .edge-arrows { pointer-events: none; }
#MetroMapSvg .station, #MetroMapSvg .subworkflow-grip { cursor: move; }
#MetroMapSvg.panning, #MetroMapSvg.panning *, #MetroMapSvg.dragging, #MetroMapSvg.dragging * { cursor: grabbing !important; }
.subworkflow-grip { opacity: 0.55; }
.subworkflow-grip:hover, .dragging .subworkflow-grip { opacity: 1; }
`;

// Creates in the container the svg and everything metroflow needs (controls, export panel).
function setupContainer(container: HTMLElement, background: string) {
  // Rendering again in the same container replaces the previous map, but keeps its zoom and pan
  const previous = container.querySelector(":scope > .metroflow-root");
  const previousSvg = previous?.querySelector("svg");
  const previousTransform =
    previousSvg && "__zoom" in previousSvg
      ? d3.zoomTransform(previousSvg)
      : null;
  previous?.remove();
  if (getComputedStyle(container).position === "static")
    container.style.position = "relative";

  const root = document.createElement("div");
  root.className = "metroflow-root";
  root.style.cssText = `position:absolute; inset:0; overflow:hidden; background:${background};`;

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("id", "MetroMapSvg");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Metro map of the workflow");
  svg.style.cssText = `position:absolute; inset:0; width:100%; height:100%; display:block; background:${background};`;

  const style = document.createElement("style");
  style.textContent = STYLE;
  root.append(style, svg);
  container.appendChild(root);
  return { svg, root, previousTransform };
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
  /** On a dark background, the backgrounds of the subworkflows are dark shades. */
  theme?: Partial<typeof DEFAULT_THEME>;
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

interface Point {
  x: number;
  y: number;
}

/** What is drawn as a station: a node of the workflow, or a collapsed subworkflow. */
interface MapNode extends Point, LayoutNode {
  kind?: Station["kind"];
  condition?: string;
  /** Set for a collapsed subworkflow. */
  collapsed?: { path: string; color: string };
}

interface MapEdge extends LayoutEdge {
  uid: string;
  condition?: string;
  color: string;
  shortcut: boolean;
  /** Where the line turns, see getElbow. */
  elbow: number | null;
}

interface Subworkflow extends MapSubworkflow {
  id: string;
  color: string;
}

interface Label extends Point {
  id: string;
  label: string;
  anchor: MapNode;
  offsetX: number;
  offsetY: number;
}

/** Draws a metro map. Drawing in the same container again replaces the map, and keeps its zoom and pan. */
export function renderMetroflow(
  workflowData: MetroMap,
  options: MetroflowOptions
): void {
  const { host } = options;

  const theme = { ...DEFAULT_THEME, ...options.theme };
  // Subworkflow borders and titles contrast with their background. Dark shades are near
  // black, so they need twice the change to stand out as much.
  const contrasted = (color: string, k: number) =>
    (isDark(theme.background)
      ? d3.color(color)!.brighter(2 * k)
      : d3.color(color)!.darker(k)
    ).toString();
  const {
    svg: svgRef,
    root: rootElement,
    previousTransform
  } = setupContainer(options.container, theme.background);

  // Collapses the deepest expanded subworkflows
  function collapseDeepest() {
    const expanded = Object.keys(workflowData.subworkflows).filter(
      (id) => !collapsedSubworkflows.has(id) && !hasCollapsedAncestor(id)
    );
    const maxDepth = d3.max(expanded, (id) => getDepth(id));
    setCollapsed(
      expanded.filter((id) => getDepth(id) === maxDepth),
      true
    );
  }

  // Expands the outermost collapsed subworkflows
  function expandOutermost() {
    const collapsed = [...collapsedSubworkflows].filter(
      (id) => workflowData.subworkflows[id] && !hasCollapsedAncestor(id)
    );
    const minDepth = d3.min(collapsed, (id) => getDepth(id));
    setCollapsed(
      collapsed.filter((id) => getDepth(id) === minDepth),
      false
    );
  }

  // Collapses or expands subworkflows, and places what is then shown. A single subworkflow
  // stays where it is in the view, so that the user does not lose it.
  function setCollapsed(ids: string[], collapsed: boolean) {
    if (ids.length === 0) return;
    const anchor = ids.length === 1 ? ids[0] : null;
    const before = anchor !== null ? centerOf(anchor) : null;
    ids.forEach((id) =>
      collapsed
        ? collapsedSubworkflows.add(id)
        : collapsedSubworkflows.delete(id)
    );
    // the positions chosen by the user are those of another map
    layoutState.positions = {};
    layout = null;
    saveLayoutState();
    renderGraph({
      anchor: anchor !== null && before ? { id: anchor, ...before } : null,
      recenter: !before
    });
  }

  // Centre of a subworkflow, collapsed or not
  function centerOf(id: string): Point | null {
    const box = currentBoxes.get(id);
    if (box)
      return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    const node = currentNodes.find((n) => n.collapsed?.path === id);
    return node ? { x: node.x, y: node.y } : null;
  }

  const colors = chooseColors(workflowData, theme.background);
  const layoutState: SavedLayout = options.savedLayout ?? {
    positions: {},
    expanded: []
  };

  // Positions and shortcuts given by options.layout, null when what is shown changed
  let layout: {
    positions: Layout["positions"];
    shortcuts: Set<string>;
  } | null = null;
  // What is currently drawn: nodes, and boxes of the expanded subworkflows
  let currentNodes: MapNode[] = [];
  let currentBoxes = new Map<string, Box>();

  // The expanded ones are saved, so that one that is added to the workflow starts collapsed
  const collapsedSubworkflows = new Set(
    Object.keys(workflowData.subworkflows).filter(
      (id) => !layoutState.expanded.includes(id)
    )
  );

  // Distance (in screen pixels) under which a press is a click rather than a drag
  const CLICK_DISTANCE = 4;

  function getDepth(swId: string) {
    return swId.split(".").length;
  }

  function hasCollapsedAncestor(swId: string) {
    const parts = swId.split(".");
    return parts.some(
      (_, i) => i > 0 && collapsedSubworkflows.has(parts.slice(0, i).join("."))
    );
  }

  function reorderSubworkflowGroups() {
    d3.selectAll<SVGGElement, Subworkflow>(".subworkflow").sort((a, b) =>
      d3.ascending(getDepth(a.id), getDepth(b.id))
    );
  }

  // Moves a displayed node
  function moveNodeBy(node: MapNode, dx: number, dy: number) {
    node.x += dx;
    node.y += dy;
    layoutState.positions[node.id] = { x: node.x, y: node.y };
  }

  const zoomBehavior = d3
    .zoom<SVGSVGElement, unknown>()
    .scaleExtent([0.05, 3])
    .clickDistance(CLICK_DISTANCE)
    .on("start", (event) => {
      if (event.sourceEvent?.type === "mousedown")
        d3.select(svgRef).classed("panning", true);
    })
    .on("end", () => d3.select(svgRef).classed("panning", false))
    .on("zoom", (event) => {
      d3.select(svgRef)
        .select(".zoom-group")
        .attr("transform", event.transform);
    });

  // Distance from the centre of a node to the edge of its shape (with its stroke), in the
  // horizontal direction ux, or vertically if it is 0: a station is a circle, a collapsed
  // subworkflow a box
  function shapeExtent(node: MapNode, ux: number) {
    const stroke = 2;
    if (node.collapsed) {
      return (ux !== 0 ? 30 : 15) + stroke;
    }
    return 10 + stroke;
  }

  // Lengths, along a line, covered by the shapes of its two nodes. A line leaves its first
  // node horizontally (vertically if they are aligned vertically) and arrives at the second
  // one horizontally if it has an elbow, see generateMetroLinePath.
  function getArrowOffsets(
    fromNode: MapNode,
    toNode: MapNode,
    elbow: number | null
  ) {
    const dx = toNode.x - fromNode.x;
    const dy = toNode.y - fromNode.y;
    const startOffset =
      dx !== 0
        ? shapeExtent(fromNode, Math.sign(dx))
        : shapeExtent(fromNode, 0);
    const endOffset =
      dy !== 0 && elbow === null
        ? shapeExtent(toNode, 0)
        : shapeExtent(toNode, -Math.sign(dx));
    return { startOffset, endOffset };
  }

  function saveLayoutState() {
    layoutState.expanded = Object.keys(workflowData.subworkflows).filter(
      (id) => !collapsedSubworkflows.has(id)
    );
    host.saveLayout(layoutState);
  }

  // Redraws the map. The current zoom/pan is kept (no jump when collapsing...),
  // except on the first render and when recenter is true, where the map is fitted to the view.
  // anchor: { id, x, y }, a subworkflow that stays where it is in the view, and its previous centre
  let hasRendered = false;
  const CORNER_RADIUS = 14;
  // Space around the map when it is fitted to the view
  const VIEW_MARGIN = 40;
  // Space between the vertical part of a line and the labels of the next column
  const ELBOW_GAP = 12;
  function renderGraph({
    recenter = false,
    anchor = null
  }: { recenter?: boolean; anchor?: (Point & { id: string }) | null } = {}) {
    const transformBefore = d3.zoomTransform(svgRef);
    // Where a line turns to reach its second node: in the gap before its column, so that it does
    // not run through the other stations of the column. Returns null if there is no room.
    function getElbow(source: MapNode, target: MapNode): number | null {
      const left = d3.min(
        nodes.filter((n) => Math.abs(n.x - target.x) < 1),
        (n) => nodeBoxes.get(n.id)!.left
      )!;
      const x = target.x + left - ELBOW_GAP;
      return x > source.x + 2 * CORNER_RADIUS ? x : null;
    }

    // Path of a line between two nodes, with rounded corners: horizontal, vertical at the
    // elbow, then horizontal. Without an elbow, it arrives vertically.
    function generateMetroLinePath(
      source: Point,
      target: Point,
      elbow: number | null
    ) {
      const dx = target.x - source.x;
      const dy = target.y - source.y;
      if (dx === 0 || dy === 0) {
        return `M ${source.x} ${source.y} L ${target.x} ${target.y}`;
      }
      const xSign = Math.sign(dx);
      const ySign = Math.sign(dy);
      const sweep = xSign === ySign ? 1 : 0;
      const x = elbow ?? target.x;
      const radius = Math.min(
        CORNER_RADIUS,
        Math.abs(x - source.x) / 2,
        Math.abs(dy) / 2
      );
      const start = `M ${source.x},${source.y} L ${x - radius * xSign},${source.y} A ${radius},${radius} 0 0 ${sweep} ${x},${source.y + radius * ySign}`;
      if (elbow === null) return `${start} L ${target.x},${target.y}`;
      return `${start} L ${x},${target.y - radius * ySign} A ${radius},${radius} 0 0 ${1 - sweep} ${x + radius * xSign},${target.y} L ${target.x},${target.y}`;
    }

    // INITIAL SETUP
    const svg = d3.select(svgRef);
    svg.selectAll("*").remove();
    svg.call(zoomBehavior);
    const zoomGroup = svg.append("g").attr("class", "zoom-group");

    // Subworkflow titles are slightly bigger than node labels
    const labelFontSize = FONT_SIZE;
    const subworkflowFontSize = FONT_SIZE + 2;

    const subworkflows = Object.entries(workflowData.subworkflows)
      .map(
        ([id, subworkflow]): Subworkflow => ({
          ...subworkflow,
          id,
          color: colors.subworkflows.get(id)!
        })
      )
      .sort((a, b) => getDepth(a.id) - getDepth(b.id));
    // the subworkflows that contain each node, outermost first
    const groupsOf = new Map<string, Subworkflow[]>(
      workflowData.nodes.map((n) => [n.id, []])
    );
    subworkflows.forEach((sw) =>
      sw.nodes.forEach((id) => groupsOf.get(id)!.push(sw))
    );

    // What is shown: each node, or the outermost collapsed subworkflow that contains it
    const nodeMap = new Map<string, MapNode>();
    const shownAs = new Map<string, string>();
    workflowData.nodes.forEach((node) => {
      const groups = groupsOf.get(node.id)!;
      const index = groups.findIndex((sw) => collapsedSubworkflows.has(sw.id));
      const sw = index >= 0 ? groups[index] : undefined;
      const id = sw ? `collapsed-${sw.id}` : node.id;
      shownAs.set(node.id, id);
      if (nodeMap.has(id)) return;
      nodeMap.set(
        id,
        sw
          ? {
              id,
              label: sw.label,
              condition: sw.condition,
              collapsed: { path: sw.id, color: sw.color },
              groups: groups.slice(0, index).map((g) => g.id),
              x: 0,
              y: 0
            }
          : {
              id,
              label: node.name,
              kind: node.kind,
              condition: node.condition,
              groups: groups.map((g) => g.id),
              x: 0,
              y: 0
            }
      );
    });
    const nodes = [...nodeMap.values()];

    // The lines between what is shown. A line has the condition, hence the color, of what
    // it starts from.
    const edgeMap = new Map<string, MapEdge>();
    workflowData.edges.forEach((e) => {
      const A = shownAs.get(e.A)!;
      const B = shownAs.get(e.B)!;
      const uid = `${A}__${B}`;
      if (A === B || edgeMap.has(uid)) return;
      const condition = nodeMap.get(A)!.condition;
      edgeMap.set(uid, {
        A,
        B,
        uid,
        condition,
        color: colors.ofCondition(condition),
        shortcut: false,
        elbow: null
      });
    });
    const mappedEdges = [...edgeMap.values()];

    // Places the nodes. The positions chosen by the user take precedence.
    let placed = layout;
    if (!placed || nodes.some((n) => !placed!.positions.has(n.id))) {
      const { positions, shortcuts } = options.layout(nodes, mappedEdges);
      placed = {
        positions,
        shortcuts: new Set(
          mappedEdges.filter((e) => shortcuts.has(e)).map((e) => e.uid)
        )
      };
      layout = placed;
    }
    const { positions, shortcuts } = placed;
    nodes.forEach((node) => {
      const { x, y } =
        layoutState.positions[node.id] ?? positions.get(node.id)!;
      node.x = x;
      node.y = y;
    });
    mappedEdges.forEach((edge) => {
      edge.shortcut = shortcuts.has(edge.uid);
    });
    // shortcuts are drawn below the other lines
    mappedEdges.sort((a, b) => Number(b.shortcut) - Number(a.shortcut));

    const subworkflowsVisual = subworkflows.filter((sw) =>
      nodes.some((n) => n.groups.includes(sw.id))
    );

    // Area of each node with its label, relative to its position, known once they are drawn
    const nodeBoxes = new Map<string, Box>();
    const titleHeight = subworkflowFontSize + 8;
    const titleWidths = new Map<string, number>();
    // Space taken by the grip, before the title
    const gripWidth = subworkflowFontSize * 0.9;

    // Box of each expanded subworkflow, around the nodes and the boxes that it contains
    function getSubworkflowBoxes() {
      const boxes = new Map<string, Box>();
      const extend = (id: string, area: Box) => {
        const box = boxes.get(id);
        boxes.set(
          id,
          box
            ? {
                left: Math.min(box.left, area.left),
                right: Math.max(box.right, area.right),
                top: Math.min(box.top, area.top),
                bottom: Math.max(box.bottom, area.bottom)
              }
            : area
        );
      };
      nodes.forEach((n) => {
        const parent = n.groups[n.groups.length - 1];
        const box = nodeBoxes.get(n.id)!;
        if (parent)
          extend(parent, {
            left: n.x + box.left,
            right: n.x + box.right,
            top: n.y + box.top,
            bottom: n.y + box.bottom
          });
      });
      const margin = options.groupMargin - 4;
      const parentOf = new Map<string, string | undefined>();
      nodes.forEach((n) =>
        n.groups.forEach((id, i) => parentOf.set(id, n.groups[i - 1]))
      );
      // the innermost ones first
      [...subworkflowsVisual].reverse().forEach(({ id }) => {
        const { left, right, top, bottom } = boxes.get(id)!;
        const titleRight =
          left - margin + titleWidths.get(id)! + gripWidth + 28;
        const box = {
          left: left - margin,
          right: Math.max(right + margin, titleRight),
          top: top - margin - titleHeight / 2,
          bottom: bottom + margin / 2
        };
        boxes.set(id, box);
        const parent = parentOf.get(id);
        if (parent) extend(parent, box);
      });
      return boxes;
    }
    currentNodes = nodes;

    // --- SUBWORKFLOW AREAS ---
    const subworkflowsGroup = zoomGroup
      .append("g")
      .attr("class", "subworkflows");
    subworkflowsGroup
      .selectAll(".subworkflow")
      .data(subworkflowsVisual)
      .enter()
      .append("g")
      .attr("class", (d) => `subworkflow ${d.id.replace(/\./g, "-")}`)
      .each(function (d) {
        const group = d3.select<SVGGElement, Subworkflow>(this);
        group
          .append("rect")
          .attr("class", "subworkflow-rect")
          .attr("rx", 16)
          .attr("ry", 16)
          .attr("fill", d.color)
          .attr("opacity", 0.6)
          .attr("stroke", contrasted(d.color, 0.5))
          .attr("stroke-width", 4)
          .on("dblclick", function (event) {
            setCollapsed([d.id], true);
            event.stopPropagation();
          });

        // Optionally, add label
        group
          .append("text")
          .attr("font-weight", "700")
          .style("font-family", theme.fontFamily)
          .style("font-size", `${subworkflowFontSize}px`)
          .attr("fill", contrasted(d.color, 2))
          .attr("dx", gripWidth)
          .text(d.label);

        // Only the grip next to the title moves the subworkflow: a drag anywhere else
        // in it pans the map
        const grip = group.append("g").attr("class", "subworkflow-grip");
        grip.append("title").text(`Drag to move ${d.label}`);
        grip
          .append("rect")
          .attr("x", -gripWidth * 0.4)
          .attr("y", -subworkflowFontSize)
          .attr("width", gripWidth * 1.3)
          .attr("height", subworkflowFontSize * 2)
          .attr("fill", "transparent");
        const dotGap = subworkflowFontSize * 0.32;
        for (const x of [0, 1]) {
          for (const y of [-1, 0, 1]) {
            grip
              .append("circle")
              .attr("cx", subworkflowFontSize * 0.1 + x * dotGap)
              .attr("cy", y * dotGap)
              .attr("r", subworkflowFontSize * 0.1)
              .attr("fill", contrasted(d.color, 2));
          }
        }

        // --- Add drag handlers for subworkflow ---
        let dragStartPositions: (Point & { id: string })[] | null = null;
        let dragStart: Point | null = null;

        let raised = false;
        grip.call(
          d3
            .drag<SVGGElement, Subworkflow>()
            .clickDistance(CLICK_DISTANCE)
            .on("start", function (event) {
              const dragNodes = nodes.filter((n) => n.groups.includes(d.id));
              dragStartPositions = dragNodes.map((n) => ({
                id: n.id,
                x: n.x,
                y: n.y
              }));
              dragStart = { x: event.x, y: event.y };
              raised = false;
              svg.classed("dragging", true);
              group.select("rect").attr("stroke-width", 3);
            })
            .on("drag", function (event) {
              if (!dragStartPositions || !dragStart) return;
              // brought to the front once it really moves, not on mousedown,
              // which would cancel the click
              if (!raised) {
                raised = true;
                group.raise();
                reorderSubworkflowGroups();
              }
              const dx = event.x - dragStart.x;
              const dy = event.y - dragStart.y;

              // The subworkflow moves as a block, once per frame
              scheduleDrag(
                new Map(
                  dragStartPositions.map((startPos) => [
                    startPos.id,
                    { x: startPos.x + dx, y: startPos.y + dy }
                  ])
                )
              );
            })
            .on("end", function () {
              flushDrag();
              svg.classed("dragging", false);
              group.select("rect").attr("stroke-width", 4);
              saveLayoutState();
              dragStartPositions = null;
            })
        );
      });

    // --- EDGES ---
    const ARROW_SIZE = 6;
    const ARROW_COLOUR = "#faf7f7";

    // --- EDGES ---
    const linesGroup = zoomGroup.append("g").attr("class", "edges");
    linesGroup
      .selectAll("path.edge")
      .data(mappedEdges)
      .enter()
      .append("path")
      .attr("class", "edge")
      .attr("fill", "none")
      .attr("stroke", (d) => d.color)
      .attr("stroke-width", (d) => (d.shortcut ? 1.5 : 6))
      .attr("stroke-opacity", (d) => (d.shortcut ? 0.45 : null))
      .on("contextmenu", function (event, d) {
        event.preventDefault();
        // The condition of a line is the one of the station it starts from
        const from = nodeMap.get(d.A)!;
        host.openMenu(event, from.collapsed?.path ?? from.id, {
          onlyConditions: true
        });
      });

    const arrowGroup = zoomGroup.append("g").attr("class", "edge-arrows");

    // Gap between the two arrows of a line, and between an arrow and a station
    const ARROW_GAP = 6;

    // Draws an arrow on a line, pointing along it, its tip at tipLen (a length along the
    // path). Its tip and the middle of its base are both points of the path, so that the
    // arrow lies on the line even on its rounded corner.
    // edge: the line of the arrow, so that only the arrows of moved lines are redrawn
    function placeArrowOnPath(
      path: SVGPathElement,
      tipLen: number,
      edge: MapEdge
    ) {
      const tip = path.getPointAtLength(tipLen);
      const base = path.getPointAtLength(Math.max(0, tipLen - ARROW_SIZE));
      const length = Math.hypot(tip.x - base.x, tip.y - base.y);
      if (length < 1) return;
      const angle =
        (Math.atan2(tip.y - base.y, tip.x - base.x) * 180) / Math.PI;

      // polygon where the tip is at (0,0) and the base is behind it
      const half = Math.max(2, Math.round(ARROW_SIZE / 2));
      arrowGroup
        .append("polygon")
        .datum(edge)
        .attr("points", `0,0 ${-length},${half} ${-length},${-half}`)
        .attr("fill", ARROW_COLOUR)
        .attr("transform", `translate(${tip.x},${tip.y}) rotate(${angle})`);
    }

    // Draws the arrows of a line: one leaving its first station and one arriving at the
    // second, outside of the stations. A line too short for two arrows gets one, in the
    // middle of the part between the stations (or of the line, if they touch).
    function placeEdgeArrows(path: SVGPathElement, edge: MapEdge) {
      if (edge.shortcut) return;
      const total = path.getTotalLength();
      if (!total || isNaN(total)) return;
      const { startOffset, endOffset } = getArrowOffsets(
        nodeMap.get(edge.A)!,
        nodeMap.get(edge.B)!,
        edge.elbow
      );
      const from = startOffset + ARROW_GAP; // where the first arrow can start
      const to = total - endOffset - ARROW_GAP; // where the last arrow can end
      const room = to - from;

      if (room >= 2 * ARROW_SIZE + ARROW_GAP) {
        placeArrowOnPath(path, from + ARROW_SIZE, edge);
        placeArrowOnPath(path, to, edge);
      } else if (room >= ARROW_SIZE) {
        placeArrowOnPath(path, from + (room + ARROW_SIZE) / 2, edge);
      } else if (total >= ARROW_SIZE) {
        placeArrowOnPath(path, (total + ARROW_SIZE) / 2, edge);
      }
    }

    // --- STATIONS ---
    const stationGroup = zoomGroup.append("g").attr("class", "stations");
    const stationElements = stationGroup
      .selectAll<SVGGElement, MapNode>("g")
      .data(nodes, (d) => d.id)
      .enter()
      .append("g")
      .attr("class", "station")
      .attr("transform", (d) => `translate(${d.x}, ${d.y})`);

    stationElements.each(function (d) {
      const group = d3.select<SVGGElement, MapNode>(this);
      const { collapsed } = d;
      if (collapsed) {
        // Draw square for collapsed node
        group
          .append("rect")
          .attr("x", -30)
          .attr("y", -15)
          .attr("width", 60)
          .attr("height", 30)
          .attr("rx", 15)
          .attr("ry", 15)
          .attr("fill", collapsed.color)
          .attr("stroke", theme.stationStroke)
          .attr("stroke-width", 4)
          .on("contextmenu", function (event) {
            event.preventDefault();
            host.openMenu(event, collapsed.path, { onlyConditions: false });
          })
          .on("dblclick", function (event) {
            setCollapsed([collapsed.path], false);
            event.stopPropagation();
          });
      } else {
        // Draw circle for normal node, filled for an input or output of the workflow
        const isTerminus = d.kind === "input" || d.kind === "output";
        group
          .append("circle")
          .attr("r", isTerminus ? 7 : 10)
          .attr("fill", isTerminus ? theme.terminusFill : theme.stationFill)
          .attr("stroke", theme.stationStroke)
          .attr("stroke-width", 4)
          .on("contextmenu", function (event) {
            event.preventDefault();
            host.openMenu(event, d.id, { onlyConditions: false });
          });
      }
    });

    // 2. SMART LABEL LAYOUT & GROUP DRAGGING LOGIC

    const LABEL_OFFSET_X = 0; // horizontal distance from node
    const LABEL_OFFSET_Y = 13 + labelFontSize; // vertical distance from node (can increase for collapsed nodes)
    const COLLAPSED_LABEL_OFFSET_Y = 20 + labelFontSize;

    const labelData = nodes.map(
      (node): Label => ({
        id: node.id,
        label: node.label,
        anchor: node,
        x: node.x + LABEL_OFFSET_X,
        y: node.collapsed
          ? node.y + COLLAPSED_LABEL_OFFSET_Y
          : node.y + LABEL_OFFSET_Y,
        offsetX: LABEL_OFFSET_X,
        offsetY: node.collapsed ? COLLAPSED_LABEL_OFFSET_Y : LABEL_OFFSET_Y
      })
    );

    // Create SVG elements
    const labelGroup = zoomGroup.append("g").attr("class", "labels");
    const labelElements = labelGroup
      .selectAll<SVGTextElement, Label>("text")
      .data(labelData, (d) => d.id)
      .enter()
      .append("text")
      .attr("text-anchor", "middle")
      .attr("x", (d) => d.x)
      .attr("y", (d) => d.y)
      .style("font-family", theme.fontFamily)
      .style("font-size", `${labelFontSize}px`)
      .attr("fill", theme.text)
      .text((d) => d.label);

    // Elements of each node, by node id (found once, nodes are moved many times while dragging)
    interface NodeGraphics {
      station?: SVGGElement;
      label?: Label;
      text?: SVGTextElement;
    }
    let nodeGraphics: Map<string, NodeGraphics> | null = null;
    function getNodeGraphics(nodeId: string): NodeGraphics {
      if (!nodeGraphics) {
        const graphics = new Map<string, NodeGraphics>();
        nodeGraphics = graphics;
        const entry = (id: string) => {
          if (!graphics.has(id)) graphics.set(id, {});
          return graphics.get(id)!;
        };
        stationGroup
          .selectAll<SVGGElement, MapNode>("g.station")
          .each(function (s) {
            entry(s.id).station = this;
          });
        labelData.forEach((l) => {
          entry(l.id).label = l;
        });
        labelElements.each(function (l) {
          entry(l.id).text = this;
        });
      }
      return nodeGraphics.get(nodeId) || {};
    }

    // Moves the graphics (station, label) of a node to its current position
    function updateNodeGraphics(node: MapNode) {
      const { station, label, text } = getNodeGraphics(node.id);
      if (station)
        station.setAttribute("transform", `translate(${node.x}, ${node.y})`);
      if (label) {
        label.x = node.x + label.offsetX;
        label.y = node.y + label.offsetY;
        if (text) {
          text.setAttribute("x", String(label.x));
          text.setAttribute("y", String(label.y));
        }
      }
    }

    stationElements.each(function (node) {
      const station = this.getBBox(); // local coordinates, without the stroke
      const stroke = 2;
      const box = {
        left: station.x - stroke,
        right: station.x + station.width + stroke,
        top: station.y - stroke,
        bottom: station.y + station.height + stroke
      };
      nodeBoxes.set(node.id, box);
    });
    labelElements.each(function (label) {
      const box = nodeBoxes.get(label.id);
      if (!box || !this.textContent) return;
      const text = this.getBBox();
      const halo = 1.5; // white stroke around the text
      box.left = Math.min(box.left, text.x - halo - label.anchor.x);
      box.right = Math.max(
        box.right,
        text.x + text.width + halo - label.anchor.x
      );
      box.top = Math.min(box.top, text.y - halo - label.anchor.y);
      box.bottom = Math.max(
        box.bottom,
        text.y + text.height + halo - label.anchor.y
      );
    });

    // --- DRAGGING ---
    // The dragged nodes follow the mouse, their moves being applied once per frame.
    // While dragging, only the lines of the moved nodes are redrawn, and the layout is saved
    // once they are dropped.

    // Distance (in screen pixels) within which a dragged station aligns with a station it is
    // connected to, so that the line between them is straight
    const SNAP_DISTANCE = 8;

    const neighbours = new Map<string, string[]>();
    mappedEdges.forEach((edge) => {
      if (!neighbours.has(edge.A)) neighbours.set(edge.A, []);
      if (!neighbours.has(edge.B)) neighbours.set(edge.B, []);
      neighbours.get(edge.A)!.push(edge.B);
      neighbours.get(edge.B)!.push(edge.A);
    });

    let pendingTargets: Map<string, Point> | null = null;
    let dragFrame: number | null = null;

    // targets: where the mouse puts the dragged nodes, by id
    function scheduleDrag(targets: Map<string, Point>) {
      pendingTargets = targets;
      if (dragFrame === null) dragFrame = requestAnimationFrame(applyDrag);
    }

    function applyDrag() {
      dragFrame = null;
      if (!pendingTargets) return;
      const targets = pendingTargets;
      pendingTargets = null;
      placeDraggedNodes(targets);
    }

    // Applies the last move right away (when the nodes are dropped)
    function flushDrag() {
      if (dragFrame !== null) {
        cancelAnimationFrame(dragFrame);
        applyDrag();
      }
    }

    // Moves the dragged nodes to their targets, together (their arrangement is kept)
    function placeDraggedNodes(targets: Map<string, Point>) {
      const draggedNodes = [...targets.keys()]
        .map((id) => nodeMap.get(id))
        .filter((node) => node !== undefined);
      if (draggedNodes.length === 0) return;
      const reference = draggedNodes[0];
      let target = targets.get(reference.id)!;
      if (draggedNodes.length === 1)
        target = alignWithNeighbours(reference, target);
      const dx = target.x - reference.x;
      const dy = target.y - reference.y;
      if (dx === 0 && dy === 0) return;
      draggedNodes.forEach((node) => {
        moveNodeBy(node, dx, dy);
        updateNodeGraphics(node);
      });
      refreshAround(draggedNodes);
    }

    // Aligns a target position with the closest connected node, when close enough
    function alignWithNeighbours(node: MapNode, target: Point): Point {
      const threshold = SNAP_DISTANCE / d3.zoomTransform(svgRef).k;
      let { x, y } = target;
      let bestX = threshold;
      let bestY = threshold;
      (neighbours.get(node.id) || []).forEach((id) => {
        const other = nodeMap.get(id);
        if (!other) return;
        if (Math.abs(other.x - target.x) < bestX) {
          bestX = Math.abs(other.x - target.x);
          x = other.x;
        }
        if (Math.abs(other.y - target.y) < bestY) {
          bestY = Math.abs(other.y - target.y);
          y = other.y;
        }
      });
      return { x, y };
    }

    function refreshAround(movedNodes: MapNode[]) {
      updateLines(new Set(movedNodes.map((n) => n.id)));
      updateAllSubworkflowAreas();
    }

    type NodeDragEvent = d3.D3DragEvent<SVGGElement, MapNode, MapNode>;
    let dragTargets: Map<string, Point> | null = null;
    let raised = false;

    function dragstarted(this: SVGGElement, _event: NodeDragEvent, d: MapNode) {
      dragTargets = new Map([[d.id, { x: d.x, y: d.y }]]);
      raised = false;

      svg.classed("dragging", true);
      d3.select(this).select("circle").attr("stroke-width", 5);
    }

    function dragged(this: SVGGElement, event: NodeDragEvent) {
      if (!dragTargets) return;
      // Brought to the front once it really moves: moving it in the document on mousedown
      // would cancel the double-click
      if (!raised) {
        raised = true;
        d3.select(this).raise();
      }
      dragTargets.forEach((target) => {
        target.x += event.dx;
        target.y += event.dy;
      });
      scheduleDrag(dragTargets);
    }

    function dragended(this: SVGGElement) {
      flushDrag();
      dragTargets = null;
      d3.select(this).select("circle").attr("stroke-width", 4);
      svg.classed("dragging", false);
      saveLayoutState();
    }

    // Attach the simple drag handlers
    // a press that moves less than CLICK_DISTANCE is still a click (no drag)
    stationElements.call(
      d3
        .drag<SVGGElement, MapNode>()
        .clickDistance(CLICK_DISTANCE)
        .on("start", dragstarted)
        .on("drag", dragged)
        .on("end", dragended)
    );

    // HELPER FUNCTIONS

    // Redraws the lines (and their arrows), only those of the given nodes if any
    function updateLines(onlyNodeIds: Set<string> | null = null) {
      const affected = (edge: MapEdge) =>
        !onlyNodeIds || onlyNodeIds.has(edge.A) || onlyNodeIds.has(edge.B);
      const paths = linesGroup
        .selectAll<SVGPathElement, MapEdge>("path.edge")
        .filter(affected);
      paths.attr("d", (edge) => {
        const fromNode = nodeMap.get(edge.A)!;
        const toNode = nodeMap.get(edge.B)!;
        edge.elbow = getElbow(fromNode, toNode);
        return generateMetroLinePath(fromNode, toNode, edge.elbow);
      });

      // remove previous arrow polygons
      arrowGroup
        .selectAll<SVGPolygonElement, MapEdge>("polygon")
        .filter(affected)
        .remove();

      paths.each(function (edge) {
        placeEdgeArrows(this, edge);
      });
    }

    function updateAllSubworkflowAreas() {
      currentBoxes = getSubworkflowBoxes();
      subworkflowsGroup
        .selectAll<SVGGElement, Subworkflow>(".subworkflow")
        .each(function (d) {
          const { left, right, top, bottom } = currentBoxes.get(d.id)!;
          const group = d3.select(this);
          group
            .select(".subworkflow-rect")
            .attr("x", left)
            .attr("y", top)
            .attr("width", right - left)
            .attr("height", bottom - top);
          group
            .select("text")
            .attr("x", left + 14)
            .attr("y", top + titleHeight);
          group
            .select(".subworkflow-grip")
            .attr(
              "transform",
              `translate(${left + 14}, ${top + titleHeight - subworkflowFontSize * 0.35})`
            );
        });
    }

    subworkflowsGroup
      .selectAll<SVGTextElement, Subworkflow>("text")
      .each(function (d) {
        titleWidths.set(d.id, this.getBBox().width);
      });
    updateAllSubworkflowAreas();
    updateLines();

    function centerGraph() {
      const svgEl = d3.select(svgRef);
      const bbox = zoomGroup.node()!.getBBox(); // bounding box of all drawn content
      const svgWidth = svgRef.clientWidth;
      const svgHeight = svgRef.clientHeight;

      const scale = Math.min(
        svgWidth / (bbox.width + 2 * VIEW_MARGIN),
        svgHeight / (bbox.height + 2 * VIEW_MARGIN),
        1 // don’t zoom in beyond 100% initially
      );

      const translateX = (svgWidth - bbox.width * scale) / 2 - bbox.x * scale;
      const translateY = (svgHeight - bbox.height * scale) / 2 - bbox.y * scale;

      const initialTransform = d3.zoomIdentity
        .translate(translateX, translateY)
        .scale(scale);

      svgEl.call(zoomBehavior.transform, initialTransform);
    }

    if (recenter || (!hasRendered && !previousTransform)) {
      centerGraph();
    } else {
      // same zoom and pan as before, or as the map that this one replaces
      let transform =
        hasRendered || !previousTransform ? transformBefore : previousTransform;
      const center = anchor && centerOf(anchor.id);
      if (anchor && center)
        transform = transform.translate(
          anchor.x - center.x,
          anchor.y - center.y
        );
      d3.select(svgRef).call(zoomBehavior.transform, transform);
    }
    hasRendered = true;
  }

  const exportPanel = createExportPanel(rootElement, svgRef, host.saveFile);
  createToolbar(rootElement, {
    export: exportPanel.toggle,
    collapse: collapseDeepest,
    expand: expandOutermost,
    resetLayout: () => {
      host.saveLayout(null);
      host.reload();
    }
  });

  renderGraph();
}
