import * as d3 from "d3";
import { contrasted } from "./colors";
import {
  getDepth,
  type Box,
  type ShownGraph,
  type Subworkflow
} from "./shownGraph";
import { TITLE_SIZE, type Theme } from "./theme";
import type { Layer } from "./view";

const TITLE_HEIGHT = TITLE_SIZE + 8;
/** Space between the left side of a box and its grip. */
const TITLE_INDENT = 14;
/** Space taken by the grip, before the title. */
const GRIP_WIDTH = TITLE_SIZE * 0.9;

export interface SubworkflowBoxes {
  elements: d3.Selection<SVGGElement, Subworkflow, SVGGElement, unknown>;
  /** The box of a subworkflow, if it is expanded. */
  get(path: string): Box | undefined;
  /** Fit the boxes to what they contain. */
  update(): void;
  /** Bring a box to the front of those of the same depth. */
  raise(element: SVGGElement): void;
}

/** Draw the boxes of the expanded subworkflows. */
export function drawSubworkflows(
  layer: Layer,
  graph: ShownGraph,
  nodeBoxes: Map<string, Box>,
  groupMargin: number,
  theme: Theme,
  collapse: (path: string) => void
): SubworkflowBoxes {
  const elements = layer
    .selectAll<SVGGElement, Subworkflow>(".subworkflow")
    .data(graph.subworkflows)
    .enter()
    .append("g")
    .attr("class", (d) => `subworkflow ${d.id.replace(/\./g, "-")}`);

  const titleWidths = new Map<string, number>();
  elements.each(function (d) {
    const group = d3.select<SVGGElement, Subworkflow>(this);
    const titleColor = contrasted(d.color, 2, theme.background);
    group
      .append("rect")
      .attr("class", "subworkflow-rect")
      .attr("rx", 16)
      .attr("ry", 16)
      .attr("fill", d.color)
      .attr("opacity", 0.6)
      .attr("stroke", contrasted(d.color, 0.5, theme.background))
      .attr("stroke-width", 4)
      .on("dblclick", (event) => {
        collapse(d.id);
        event.stopPropagation();
      });
    const title = group
      .append("text")
      .attr("font-weight", "700")
      .style("font-family", theme.fontFamily)
      .style("font-size", `${TITLE_SIZE}px`)
      .attr("fill", titleColor)
      .attr("dx", GRIP_WIDTH)
      .text(d.label);
    titleWidths.set(d.id, title.node()!.getBBox().width);
    drawGrip(group, d.label, titleColor);
  });

  let boxes = new Map<string, Box>();
  return {
    elements,
    get: (path) => boxes.get(path),
    update() {
      boxes = getBoxes(graph, nodeBoxes, titleWidths, groupMargin);
      elements.each(function (d) {
        const { left, right, top, bottom } = boxes.get(d.id)!;
        const group = d3.select(this);
        group
          .select(".subworkflow-rect")
          .attr("x", left)
          .attr("y", top)
          .attr("width", right - left)
          .attr("height", bottom - top);
        const x = left + TITLE_INDENT;
        const y = top + TITLE_HEIGHT;
        group.select("text").attr("x", x).attr("y", y);
        group
          .select(".subworkflow-grip")
          .attr("transform", `translate(${x}, ${y - TITLE_SIZE * 0.35})`);
      });
    },
    raise(element) {
      d3.select(element).raise();
      // selected again, since the order of the document matters
      layer
        .selectAll<SVGGElement, Subworkflow>(".subworkflow")
        .sort((a, b) => getDepth(a.id) - getDepth(b.id));
    }
  };
}

/**
 * Only the grip next to the title moves a subworkflow: a drag anywhere else in
 * it pans the map.
 */
function drawGrip(
  group: d3.Selection<SVGGElement, Subworkflow, null, undefined>,
  label: string,
  color: string
) {
  const grip = group.append("g").attr("class", "subworkflow-grip");
  grip.append("title").text(`Drag to move ${label}`);
  grip
    .append("rect")
    .attr("x", -GRIP_WIDTH * 0.4)
    .attr("y", -TITLE_SIZE)
    .attr("width", GRIP_WIDTH * 1.3)
    .attr("height", TITLE_SIZE * 2)
    .attr("fill", "transparent");
  const dotGap = TITLE_SIZE * 0.32;
  for (const x of [0, 1]) {
    for (const y of [-1, 0, 1]) {
      grip
        .append("circle")
        .attr("cx", TITLE_SIZE * 0.1 + x * dotGap)
        .attr("cy", y * dotGap)
        .attr("r", TITLE_SIZE * 0.1)
        .attr("fill", color);
    }
  }
}

/** The box of each subworkflow, around the nodes and boxes that it contains. */
function getBoxes(
  { nodes, subworkflows }: ShownGraph,
  nodeBoxes: Map<string, Box>,
  titleWidths: Map<string, number>,
  groupMargin: number
): Map<string, Box> {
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
  const parentOf = new Map<string, string | undefined>();
  for (const { id, x, y, groups } of nodes) {
    groups.forEach((group, i) => parentOf.set(group, groups[i - 1]));
    if (groups.length > 0) {
      const { left, right, top, bottom } = nodeBoxes.get(id)!;
      extend(groups[groups.length - 1], {
        left: x + left,
        right: x + right,
        top: y + top,
        bottom: y + bottom
      });
    }
  }
  const margin = groupMargin - 4;
  // the innermost ones first
  for (const { id } of [...subworkflows].reverse()) {
    const { left, right, top, bottom } = boxes.get(id)!;
    const titleWidth = GRIP_WIDTH + titleWidths.get(id)! + 2 * TITLE_INDENT;
    const box = {
      left: left - margin,
      right: Math.max(right + margin, left - margin + titleWidth),
      top: top - margin - TITLE_HEIGHT / 2,
      bottom: bottom + margin / 2
    };
    boxes.set(id, box);
    const parent = parentOf.get(id);
    if (parent !== undefined) extend(parent, box);
  }
  return boxes;
}
