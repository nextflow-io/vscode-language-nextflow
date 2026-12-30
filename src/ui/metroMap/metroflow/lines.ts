import * as d3 from "d3";
import { assignLanes, type Offsets } from "../lanes";
import type { Box, MapEdge, MapNode, Point, ShownGraph } from "./shownGraph";
import { shapeExtent } from "./stations";
import type { Layer } from "./view";

const CORNER_RADIUS = 14;

/** Space between the vertical part of a line and the labels of the next column. */
const ELBOW_GAP = 12;

const ARROW_SIZE = 6;
const ARROW_COLOR = "#faf7f7";

/** Space between the two arrows of a line, and between an arrow and a station. */
const ARROW_GAP = 6;

export interface Lines {
  /** Redraw the lines and their arrows, only those of the given nodes if any. */
  update(nodeIds?: Set<string>): void;
}

/** Create the lines between the stations. They are drawn by `update`. */
export function createLines(
  layers: { lines: Layer; arrows: Layer },
  { nodes, nodesById, edges }: ShownGraph,
  nodeBoxes: Map<string, Box>,
  colorOf: (route: number | undefined) => string,
  actions: {
    openMenu(event: MouseEvent, from: MapNode): void;
    /** Called for a click on a line of a route. */
    selectRoute(route: number): void;
  }
): Lines {
  layers.lines
    .selectAll("path.edge")
    .data(edges)
    .enter()
    .append("path")
    .attr("class", "edge")
    .attr("fill", "none")
    .attr("stroke", (d) => colorOf(d.route))
    .attr("stroke-width", (d) => (d.shortcut ? 1.5 : 6))
    .attr("stroke-opacity", (d) => (d.shortcut ? 0.45 : null))
    .on("contextmenu", (event, d) => {
      event.preventDefault();
      actions.openMenu(event, nodesById.get(d.A)!);
    })
    .filter((d) => d.route !== undefined)
    .classed("route", true)
    .on("click", (event, d) => {
      event.stopPropagation(); // a click elsewhere on the map selects none
      actions.selectRoute(d.route!);
    });

  /**
   * Where a line turns to reach its second node: in the gap before its column,
   * so that it does not run through the other stations of the column. Null if
   * there is no room.
   */
  function getElbow(source: MapNode, target: MapNode): number | null {
    const left = d3.min(
      nodes.filter((n) => Math.abs(n.x - target.x) < 1),
      (n) => nodeBoxes.get(n.id)!.left
    )!;
    const x = target.x + left - ELBOW_GAP;
    return x > source.x + 2 * CORNER_RADIUS ? x : null;
  }

  /** Put the routes side by side. Returns the lines that this moves. */
  function updateLanes(): Set<MapEdge> {
    const routed = edges.filter((edge) => edge.route !== undefined);
    const offsets = assignLanes(
      routed.map(({ A, B, route, elbow }) => ({
        route: route!,
        source: nodesById.get(A)!,
        target: nodesById.get(B)!,
        elbow
      }))
    );
    const moved = new Set<MapEdge>();
    routed.forEach((edge, i) => {
      const { start, turn, end } = offsets[i];
      const last = edge.offsets;
      if (start !== last.start || turn !== last.turn || end !== last.end) {
        edge.offsets = offsets[i];
        moved.add(edge);
      }
    });
    return moved;
  }

  return {
    update(nodeIds) {
      const ofNodes = (edge: MapEdge) =>
        !nodeIds || nodeIds.has(edge.A) || nodeIds.has(edge.B);
      for (const edge of edges.filter(ofNodes)) {
        edge.elbow = getElbow(nodesById.get(edge.A)!, nodesById.get(edge.B)!);
      }
      const moved = updateLanes();
      const affected = (edge: MapEdge) => ofNodes(edge) || moved.has(edge);
      const paths = layers.lines
        .selectAll<SVGPathElement, MapEdge>("path.edge")
        .filter(affected);
      paths.attr("d", (edge) => {
        const source = nodesById.get(edge.A)!;
        const target = nodesById.get(edge.B)!;
        return linePath(source, target, edge.elbow, edge.offsets);
      });

      layers.arrows
        .selectAll<SVGPolygonElement, MapEdge>("polygon")
        .filter(affected)
        .remove();
      paths
        .filter((edge) => !edge.shortcut)
        .each(function (edge) {
          const source = nodesById.get(edge.A)!;
          const target = nodesById.get(edge.B)!;
          for (const tip of arrowTips(this, source, target, edge.elbow)) {
            drawArrow(layers.arrows, this, tip, edge);
          }
        });
    }
  };
}

/**
 * The path of a line, with rounded corners: horizontal, vertical at the elbow,
 * then horizontal. Without an elbow, it arrives vertically.
 */
function linePath(
  from: Point,
  to: Point,
  elbow: number | null,
  offsets: Offsets
): string {
  const source = { x: from.x, y: from.y + offsets.start };
  const target = { x: to.x, y: to.y + offsets.end };
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  if (dx === 0 || dy === 0) {
    return `M ${source.x} ${source.y} L ${target.x} ${target.y}`;
  }
  const xSign = Math.sign(dx);
  const ySign = Math.sign(dy);
  const sweep = xSign === ySign ? 1 : 0;
  const x = elbow === null ? target.x : elbow + offsets.turn;
  const radius = Math.min(
    CORNER_RADIUS,
    Math.abs(x - source.x) / 2,
    Math.abs(dy) / 2
  );
  const start = `M ${source.x},${source.y} L ${x - radius * xSign},${source.y} A ${radius},${radius} 0 0 ${sweep} ${x},${source.y + radius * ySign}`;
  if (elbow === null) return `${start} L ${target.x},${target.y}`;
  return `${start} L ${x},${target.y - radius * ySign} A ${radius},${radius} 0 0 ${1 - sweep} ${x + radius * xSign},${target.y} L ${target.x},${target.y}`;
}

/**
 * Where the arrows of a line point to, as lengths along its path: one leaves
 * its first station and one arrives at the second, outside of the stations. A
 * line too short for two arrows gets one, in the middle of the part between
 * the stations (or of the line, if they touch).
 */
function arrowTips(
  path: SVGPathElement,
  source: MapNode,
  target: MapNode,
  elbow: number | null
): number[] {
  const total = path.getTotalLength();
  // A line leaves its first node horizontally, or vertically if they are
  // aligned, and arrives at the second one horizontally if it has an elbow
  const aligned = target.x === source.x;
  const level = target.y === source.y;
  const start = shapeExtent(source, aligned ? "vertical" : "horizontal");
  const end = shapeExtent(
    target,
    !level && elbow === null ? "vertical" : "horizontal"
  );
  const from = start + ARROW_GAP; // where the first arrow can start
  const to = total - end - ARROW_GAP; // where the last arrow can end
  const room = to - from;

  if (room >= 2 * ARROW_SIZE + ARROW_GAP) return [from + ARROW_SIZE, to];
  if (room >= ARROW_SIZE) return [from + (room + ARROW_SIZE) / 2];
  if (total >= ARROW_SIZE) return [(total + ARROW_SIZE) / 2];
  return [];
}

/**
 * Draw an arrow on a line, pointing along it. Its tip and the middle of its
 * base are both points of the path, so that it lies on the line even on a
 * rounded corner.
 */
function drawArrow(
  layer: Layer,
  path: SVGPathElement,
  tipLength: number,
  edge: MapEdge
) {
  const tip = path.getPointAtLength(tipLength);
  const base = path.getPointAtLength(Math.max(0, tipLength - ARROW_SIZE));
  const length = Math.hypot(tip.x - base.x, tip.y - base.y);
  if (length < 1) return;
  const angle = (Math.atan2(tip.y - base.y, tip.x - base.x) * 180) / Math.PI;
  const half = ARROW_SIZE / 2;
  layer
    .append("polygon")
    // so that only the arrows of moved lines are redrawn
    .datum(edge)
    .attr("points", `0,0 ${-length},${half} ${-length},${-half}`)
    .attr("fill", ARROW_COLOR)
    .attr("transform", `translate(${tip.x},${tip.y}) rotate(${angle})`);
}
