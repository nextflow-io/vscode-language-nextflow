import * as d3 from "d3";
import type { Box, MapNode } from "./shownGraph";
import { LABEL_SIZE, type Theme } from "./theme";
import type { Layer } from "./view";

/** Half the size of a collapsed subworkflow, and the radius of a station. */
const COLLAPSED = { halfWidth: 30, halfHeight: 15 };
const RADIUS = 10;
const TERMINUS_RADIUS = 7;

const STROKE_WIDTH = 4;
/** The part of the stroke that is outside of the shape. */
const OUTER_STROKE = STROKE_WIDTH / 2;

/** How far a label is below the centre of its station. */
const labelOffset = (node: MapNode) => (node.collapsed ? 20 : 13) + LABEL_SIZE;

export interface Stations {
  elements: d3.Selection<SVGGElement, MapNode, SVGGElement, unknown>;
  /** The area of each node with its label, relative to its position, by id. */
  boxes: Map<string, Box>;
  /** Move what is drawn for a node to its current position. */
  move(node: MapNode): void;
}

/**
 * The distance from the centre of a node to the edge of its shape, stroke
 * included: a station is a circle, a collapsed subworkflow a box.
 */
export function shapeExtent(
  node: MapNode,
  direction: "horizontal" | "vertical"
): number {
  const { halfWidth, halfHeight } = COLLAPSED;
  const extent = !node.collapsed
    ? RADIUS
    : direction === "horizontal"
      ? halfWidth
      : halfHeight;
  return extent + OUTER_STROKE;
}

/** Draw the stations, collapsed subworkflows and their labels. */
export function drawStations(
  layers: { stations: Layer; labels: Layer },
  nodes: MapNode[],
  theme: Theme,
  actions: {
    openMenu(event: MouseEvent, id: string): void;
    expand(path: string): void;
  }
): Stations {
  const elements = layers.stations
    .selectAll<SVGGElement, MapNode>("g")
    .data(nodes, (d) => d.id)
    .enter()
    .append("g")
    .attr("class", "station")
    .attr("transform", (d) => `translate(${d.x}, ${d.y})`);

  elements.each(function (d) {
    const group = d3.select(this);
    const { collapsed } = d;
    if (collapsed) {
      const { halfWidth, halfHeight } = COLLAPSED;
      group
        .append("rect")
        .attr("x", -halfWidth)
        .attr("y", -halfHeight)
        .attr("width", 2 * halfWidth)
        .attr("height", 2 * halfHeight)
        .attr("rx", halfHeight)
        .attr("ry", halfHeight)
        .attr("fill", collapsed.color)
        .attr("stroke", theme.stationStroke)
        .attr("stroke-width", STROKE_WIDTH)
        .on("contextmenu", (event) => {
          event.preventDefault();
          actions.openMenu(event, collapsed.path);
        })
        .on("dblclick", (event) => {
          actions.expand(collapsed.path);
          event.stopPropagation();
        });
    } else {
      // an input or output of the workflow is smaller, and filled
      const isTerminus = d.kind === "input" || d.kind === "output";
      group
        .append("circle")
        .attr("r", isTerminus ? TERMINUS_RADIUS : RADIUS)
        .attr("fill", isTerminus ? theme.terminusFill : theme.stationFill)
        .attr("stroke", theme.stationStroke)
        .attr("stroke-width", STROKE_WIDTH)
        .on("contextmenu", (event) => {
          event.preventDefault();
          actions.openMenu(event, d.id);
        });
    }
  });

  const labels = layers.labels
    .selectAll<SVGTextElement, MapNode>("text")
    .data(nodes, (d) => d.id)
    .enter()
    .append("text")
    .attr("text-anchor", "middle")
    .attr("x", (d) => d.x)
    .attr("y", (d) => d.y + labelOffset(d))
    .style("font-family", theme.fontFamily)
    .style("font-size", `${LABEL_SIZE}px`)
    .attr("fill", theme.text)
    .text((d) => d.label);

  // found once, since nodes are moved many times while dragging
  const stationOf = new Map<string, SVGGElement>();
  const labelOf = new Map<string, SVGTextElement>();
  const boxes = new Map<string, Box>();
  elements.each(function (d) {
    stationOf.set(d.id, this);
    const shape = this.getBBox(); // relative to the station, without the stroke
    boxes.set(d.id, {
      left: shape.x - OUTER_STROKE,
      right: shape.x + shape.width + OUTER_STROKE,
      top: shape.y - OUTER_STROKE,
      bottom: shape.y + shape.height + OUTER_STROKE
    });
  });
  labels.each(function (d) {
    labelOf.set(d.id, this);
    if (!this.textContent) return;
    const box = boxes.get(d.id)!;
    const text = this.getBBox();
    const margin = 1.5;
    box.left = Math.min(box.left, text.x - margin - d.x);
    box.right = Math.max(box.right, text.x + text.width + margin - d.x);
    box.top = Math.min(box.top, text.y - margin - d.y);
    box.bottom = Math.max(box.bottom, text.y + text.height + margin - d.y);
  });

  return {
    elements,
    boxes,
    move(node) {
      stationOf
        .get(node.id)!
        .setAttribute("transform", `translate(${node.x}, ${node.y})`);
      const label = labelOf.get(node.id)!;
      label.setAttribute("x", String(node.x));
      label.setAttribute("y", String(node.y + labelOffset(node)));
    }
  };
}
