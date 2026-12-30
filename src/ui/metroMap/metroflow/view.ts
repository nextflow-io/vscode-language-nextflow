import * as d3 from "d3";
import type { Point } from "./shownGraph";

/** A group of the map, which holds one kind of element. */
export type Layer = d3.Selection<SVGGElement, unknown, null, undefined>;

/** Distance (in screen pixels) under which a press is a click, not a drag. */
export const CLICK_DISTANCE = 4;

/** Space around the map when it is fitted to the view. */
const VIEW_MARGIN = 40;

// Cursors tell what the mouse does: pan the map, or move an item. Texts and
// arrows let the mouse through to what they are drawn on.
const STYLE = `
#MetroMapSvg { cursor: grab; }
#MetroMapSvg text, #MetroMapSvg .edge-arrows { pointer-events: none; }
#MetroMapSvg .edge.route { cursor: pointer; }
#MetroMapSvg .station, #MetroMapSvg .subworkflow-grip { cursor: move; }
#MetroMapSvg.panning, #MetroMapSvg.panning *, #MetroMapSvg.dragging, #MetroMapSvg.dragging * { cursor: grabbing !important; }
.subworkflow-grip { opacity: 0.55; }
.subworkflow-grip:hover, .dragging .subworkflow-grip { opacity: 1; }
`;

/** The SVG that the map is drawn in, with its zoom and pan. */
export interface View {
  /** The element for the controls. */
  root: HTMLElement;
  svg: SVGSVGElement;
  /** Remove what is drawn, and create the layers, the first one at the back. */
  clear<Name extends string>(layers: Record<Name, string>): Record<Name, Layer>;
  transform(): d3.ZoomTransform;
  /** Show the whole map. */
  fit(): void;
  /**
   * Show the map with the last zoom and pan, or fit it if there is none.
   * `shift` is how far it has to move, in the coordinates of the map.
   */
  restore(shift: Point): void;
}

/**
 * Create the view in a container. It replaces the previous one if there is any,
 * but keeps its zoom and pan.
 */
export function createView(container: HTMLElement, background: string): View {
  const previous = container.querySelector(":scope > .metroflow-root");
  const previousSvg = previous?.querySelector("svg");
  let last =
    previousSvg && "__zoom" in previousSvg
      ? d3.zoomTransform(previousSvg)
      : null;
  previous?.remove();
  if (getComputedStyle(container).position === "static") {
    container.style.position = "relative";
  }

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

  const selection = d3.select<SVGSVGElement, unknown>(svg);
  const zoom = d3
    .zoom<SVGSVGElement, unknown>()
    .scaleExtent([0.05, 3])
    .clickDistance(CLICK_DISTANCE)
    .on("start", (event) => {
      if (event.sourceEvent?.type === "mousedown") {
        selection.classed("panning", true);
      }
    })
    .on("end", () => selection.classed("panning", false))
    .on("zoom", (event) => {
      last = event.transform;
      selection.select(".zoom-group").attr("transform", event.transform);
    });
  selection.call(zoom);

  const view: View = {
    root,
    svg,
    clear<Name extends string>(layers: Record<Name, string>) {
      selection.selectAll("*").remove();
      const group = selection.append("g").attr("class", "zoom-group");
      return Object.fromEntries(
        Object.entries<string>(layers).map(([name, className]) => [
          name,
          group.append("g").attr("class", className)
        ])
      ) as Record<Name, Layer>;
    },
    transform: () => d3.zoomTransform(svg),
    fit() {
      const map = selection.select<SVGGElement>(".zoom-group").node()!;
      const { x, y, width, height } = map.getBBox();
      const { clientWidth, clientHeight } = svg;
      const scale = Math.min(
        clientWidth / (width + 2 * VIEW_MARGIN),
        clientHeight / (height + 2 * VIEW_MARGIN),
        1 // a small map is not enlarged
      );
      selection.call(
        zoom.transform,
        d3.zoomIdentity
          .translate(
            (clientWidth - width * scale) / 2 - x * scale,
            (clientHeight - height * scale) / 2 - y * scale
          )
          .scale(scale)
      );
    },
    restore({ x, y }) {
      if (last) {
        selection.call(zoom.transform, last.translate(x, y));
      } else {
        view.fit();
      }
    }
  };
  return view;
}
