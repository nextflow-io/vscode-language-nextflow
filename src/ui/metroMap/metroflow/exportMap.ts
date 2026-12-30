// Export of the map as SVG or PNG. No dependency besides the browser.

/** An area of the map. */
export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function serialize(svgEl: SVGSVGElement): string {
  let source = new XMLSerializer().serializeToString(svgEl);
  if (!source.match(/^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)) {
    source = source.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!source.match(/^<svg[^>]+"http:\/\/www\.w3\.org\/1999\/xlink"/)) {
    source = source.replace(
      /^<svg/,
      '<svg xmlns:xlink="http://www.w3.org/1999/xlink"'
    );
  }
  return source;
}

// Space around the map in the exported images
const EXPORT_MARGIN = 40;

// Area taken by the map (its stations, lines, labels and subworkflows), in the
// coordinates of the map, whatever the zoom and pan of the view
function mapBounds(group: Element): Box | null {
  let bounds: Box | null = null;
  for (const child of group.children) {
    if (!(child instanceof SVGGraphicsElement)) continue;
    let box: DOMRect;
    try {
      box = child.getBBox();
    } catch {
      continue; // not rendered
    }
    if (box.width === 0 && box.height === 0) continue;
    // The box is in the coordinates of the child, which may be transformed
    const matrix = child.transform?.baseVal?.consolidate()?.matrix;
    const corners = [
      [box.x, box.y],
      [box.x + box.width, box.y],
      [box.x, box.y + box.height],
      [box.x + box.width, box.y + box.height]
    ].map(([x, y]) =>
      matrix
        ? [
            matrix.a * x + matrix.c * y + matrix.e,
            matrix.b * x + matrix.d * y + matrix.f
          ]
        : [x, y]
    );
    for (const [x, y] of corners) {
      bounds = bounds
        ? {
            left: Math.min(bounds.left, x),
            top: Math.min(bounds.top, y),
            right: Math.max(bounds.right, x),
            bottom: Math.max(bounds.bottom, y)
          }
        : { left: x, top: y, right: x, bottom: y };
    }
  }
  return bounds;
}

// Background of the map: the one of the SVG, or of the first element around it that has one
function backgroundOf(element: Element): string {
  for (let e: Element | null = element; e; e = e.parentElement) {
    const color = getComputedStyle(e).backgroundColor;
    if (color && color !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(color))
      return color;
  }
  return "#ffffff";
}

// The whole map as a standalone SVG, whatever part of it is shown and at which zoom: framed on
// its content with a margin, at its real size (1 unit = 1 pixel), on its background.
function exportSvg(svgEl: SVGSVGElement): {
  source: string;
  width: number;
  height: number;
} {
  const group = svgEl.querySelector(".zoom-group");
  const bounds = group && mapBounds(group);
  if (!bounds) {
    const { width, height } = svgEl.getBoundingClientRect();
    return { source: serialize(svgEl), width, height };
  }
  const x = Math.floor(bounds.left - EXPORT_MARGIN);
  const y = Math.floor(bounds.top - EXPORT_MARGIN);
  const width = Math.ceil(bounds.right + EXPORT_MARGIN) - x;
  const height = Math.ceil(bounds.bottom + EXPORT_MARGIN) - y;

  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.removeAttribute("style");
  clone.setAttribute("viewBox", `${x} ${y} ${width} ${height}`);
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const cloneGroup = clone.querySelector(".zoom-group")!;
  cloneGroup.removeAttribute("transform"); // no zoom nor pan
  // An image has no grips to move subworkflows
  cloneGroup
    .querySelectorAll(".subworkflow-grip")
    .forEach((grip) => grip.remove());
  cloneGroup
    .querySelectorAll(".subworkflow text")
    .forEach((title) => title.removeAttribute("dx"));

  const background = document.createElementNS(
    "http://www.w3.org/2000/svg",
    "rect"
  );
  background.setAttribute("x", String(x));
  background.setAttribute("y", String(y));
  background.setAttribute("width", String(width));
  background.setAttribute("height", String(height));
  background.setAttribute("fill", backgroundOf(svgEl));
  clone.insertBefore(background, clone.firstChild);

  return { source: serialize(clone), width, height };
}

export function toSvgBlob(svgEl: SVGSVGElement): Blob {
  return new Blob([exportSvg(svgEl).source], {
    type: "image/svg+xml;charset=utf-8"
  });
}

// Largest canvas that browsers can draw (width or height, and area)
const MAX_CANVAS_SIDE = 16384;
const MAX_CANVAS_AREA = (16384 * 16384) / 2;

// Draws the whole map in a canvas, scale = resolution multiplier (2 = HD, 3 = print). A map
// too big for the canvas at that scale is drawn at the largest scale that fits.
// Returns the scale used.
async function renderToCanvas(
  svgEl: SVGSVGElement,
  maxScale: number
): Promise<{ canvas: HTMLCanvasElement; scale: number }> {
  const { source, width, height } = exportSvg(svgEl);
  const scale = Math.min(
    maxScale,
    MAX_CANVAS_SIDE / width,
    MAX_CANVAS_SIDE / height,
    Math.sqrt(MAX_CANVAS_AREA / (width * height))
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);

  const url = URL.createObjectURL(
    new Blob([source], { type: "image/svg+xml;charset=utf-8" })
  );
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () =>
        reject(new Error("The map could not be drawn as an image."));
      img.src = url;
    });
    // the SVG has its background, it is drawn at the size of the canvas (it stays sharp)
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }
  return { canvas, scale };
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("The image is too big to be exported.")),
      "image/png"
    )
  );
}

// Also returns the scale used (lower than the one asked if the map is too big for it)
export async function toPngBlob(
  svgEl: SVGSVGElement,
  maxScale: number
): Promise<{ blob: Blob; scale: number }> {
  const { canvas, scale } = await renderToCanvas(svgEl, maxScale);
  return { blob: await canvasToBlob(canvas), scale };
}
