import type { MapEdge, MapNode, ShownGraph } from "./shownGraph";
import type { Layer } from "./view";

const FADED_LINE = 0.12;
const FADED_STATION = 0.3;

/**
 * Fade what is not on a route, or nothing if it is undefined. These are
 * attributes rather than styles, so that an exported image has them.
 */
export function highlightRoute(
  layers: { lines: Layer; arrows: Layer; stations: Layer; labels: Layer },
  { edges }: ShownGraph,
  route: number | undefined
): void {
  const stations = new Set(
    edges.filter((e) => e.route === route).flatMap(({ A, B }) => [A, B])
  );
  const lineOpacity = (edge: MapEdge) =>
    route === undefined || edge.route === route ? null : FADED_LINE;
  const stationOpacity = (node: MapNode) =>
    route === undefined || stations.has(node.id) ? null : FADED_STATION;

  fadeLines(layers.lines, edges, (edge) => lineOpacity(edge) !== null);
  layers.arrows
    .selectAll<SVGPolygonElement, MapEdge>("polygon")
    .attr("opacity", lineOpacity);
  layers.stations
    .selectAll<SVGGElement, MapNode>("g.station")
    .attr("opacity", stationOpacity);
  layers.labels
    .selectAll<SVGTextElement, MapNode>("text")
    .attr("opacity", stationOpacity);
}

/**
 * Fade lines as a group. If each was faded on its own, they would add up to a
 * dark line where many are on top of each other.
 */
function fadeLines(
  layer: Layer,
  edges: MapEdge[],
  isFaded: (edge: MapEdge) => boolean
) {
  const faded = layer
    .selectAll<SVGGElement, null>("g.faded")
    .data([null])
    .join((enter) => enter.insert("g", ":first-child").attr("class", "faded"))
    .attr("opacity", FADED_LINE)
    .node()!;
  const elements = new Map<MapEdge, SVGPathElement>();
  layer.selectAll<SVGPathElement, MapEdge>("path.edge").each(function (edge) {
    elements.set(edge, this);
  });
  const parentOf = (edge: MapEdge) => (isFaded(edge) ? faded : layer.node()!);
  // lines are only moved if needed, since this also runs while dragging
  if (edges.every((e) => elements.get(e)!.parentNode === parentOf(e))) return;
  for (const edge of edges) parentOf(edge).appendChild(elements.get(edge)!);
}
