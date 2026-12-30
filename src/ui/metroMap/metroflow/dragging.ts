import * as d3 from "d3";
import type { Lines } from "./lines";
import type { MapNode, Point, ShownGraph, Subworkflow } from "./shownGraph";
import type { Stations } from "./stations";
import type { SubworkflowBoxes } from "./subworkflows";
import { CLICK_DISTANCE, type View } from "./view";

/**
 * Distance (in screen pixels) within which a dragged station aligns with a
 * station it is connected to, so that the line between them is straight.
 */
const SNAP_DISTANCE = 8;

/**
 * Let the user drag stations, and subworkflows by their grip.
 *
 * The dragged nodes follow the mouse, and are moved once per frame. Only their
 * lines are redrawn.
 */
export function enableDragging(
  view: View,
  graph: ShownGraph,
  drawn: { stations: Stations; lines: Lines; subworkflows: SubworkflowBoxes },
  on: { move(node: MapNode): void; end(): void }
): void {
  const { nodes, nodesById, edges } = graph;
  const { stations, lines, subworkflows } = drawn;
  const svg = d3.select(view.svg);

  const neighbours = new Map<string, MapNode[]>(nodes.map((n) => [n.id, []]));
  for (const { A, B } of edges) {
    neighbours.get(A)!.push(nodesById.get(B)!);
    neighbours.get(B)!.push(nodesById.get(A)!);
  }

  /** Align a position with the closest connected node, when close enough. */
  function alignWithNeighbours(node: MapNode, target: Point): Point {
    let { x, y } = target;
    let bestX = SNAP_DISTANCE / view.transform().k;
    let bestY = bestX;
    for (const other of neighbours.get(node.id)!) {
      if (Math.abs(other.x - target.x) < bestX) {
        bestX = Math.abs(other.x - target.x);
        x = other.x;
      }
      if (Math.abs(other.y - target.y) < bestY) {
        bestY = Math.abs(other.y - target.y);
        y = other.y;
      }
    }
    return { x, y };
  }

  /** Move nodes to where the mouse puts them, keeping their arrangement. */
  function moveNodes(targets: Map<MapNode, Point>) {
    const [[reference, position]] = targets;
    const target =
      targets.size === 1 ? alignWithNeighbours(reference, position) : position;
    const dx = target.x - reference.x;
    const dy = target.y - reference.y;
    if (dx === 0 && dy === 0) return;
    for (const node of targets.keys()) {
      node.x += dx;
      node.y += dy;
      stations.move(node);
      on.move(node);
    }
    lines.update(new Set([...targets.keys()].map((n) => n.id)));
    subworkflows.update();
  }

  let pending: Map<MapNode, Point> | null = null;
  let frame: number | null = null;

  function applyMove() {
    frame = null;
    if (pending) moveNodes(pending);
    pending = null;
  }

  /**
   * Create a drag of some nodes. The dragged element is brought to the front
   * once it really moves: doing it on mousedown would cancel the click.
   */
  function createDrag<E extends SVGGElement, D>(options: {
    nodes(d: D): MapNode[];
    raise(element: E): void;
    /** Show whether an element is being dragged. */
    highlight(element: E, dragging: boolean): void;
  }) {
    let from = new Map<MapNode, Point>();
    let moved: Point = { x: 0, y: 0 };
    let raised = false;
    return d3
      .drag<E, D>()
      .clickDistance(CLICK_DISTANCE)
      .on("start", function (_event, d) {
        from = new Map(options.nodes(d).map((n) => [n, { x: n.x, y: n.y }]));
        moved = { x: 0, y: 0 };
        raised = false;
        svg.classed("dragging", true);
        options.highlight(this, true);
      })
      .on("drag", function (event) {
        if (!raised) {
          raised = true;
          options.raise(this);
        }
        moved.x += event.dx;
        moved.y += event.dy;
        pending = new Map(
          [...from].map(([n, { x, y }]) => [
            n,
            { x: x + moved.x, y: y + moved.y }
          ])
        );
        frame ??= requestAnimationFrame(applyMove);
      })
      .on("end", function () {
        // apply the last move right away
        if (frame !== null) {
          cancelAnimationFrame(frame);
          applyMove();
        }
        svg.classed("dragging", false);
        options.highlight(this, false);
        on.end();
      });
  }

  stations.elements.call(
    createDrag<SVGGElement, MapNode>({
      nodes: (node) => [node],
      raise: (element) => d3.select(element).raise(),
      highlight: (element, dragging) =>
        d3
          .select(element)
          .select("circle")
          .attr("stroke-width", dragging ? 5 : 4)
    })
  );

  const boxOf = (grip: SVGGElement) => grip.parentNode as SVGGElement;
  subworkflows.elements.select<SVGGElement>(".subworkflow-grip").call(
    createDrag<SVGGElement, Subworkflow>({
      nodes: ({ id }) => nodes.filter((n) => n.groups.includes(id)),
      raise: (grip) => subworkflows.raise(boxOf(grip)),
      highlight: (grip, dragging) =>
        d3
          .select(boxOf(grip))
          .select("rect")
          .attr("stroke-width", dragging ? 3 : 4)
    })
  );
}
