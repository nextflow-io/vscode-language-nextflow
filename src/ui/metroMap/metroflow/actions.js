// Actions of the metro map controls which do not depend on the map rendering: fullscreen,
// export as SVG/PNG, and the layout file (download / reset). No dependency besides the browser.

import { storage, getLayoutKey, AESTHETICS_KEY } from './storage.js';

// What the map asks of the page it is embedded in. The defaults use the browser; a page
// where these are not available (e.g. a VS Code webview) replaces them with setHost.
const browserHost = {
    saveFile(filename, blob) {
        const url = URL.createObjectURL(blob);
        triggerDownload(url, filename);
        URL.revokeObjectURL(url);
    },
    toggleFullscreen(element) {
        if (!document.fullscreenElement) {
            element.requestFullscreen().catch(err => {
                console.error("Error attempting fullscreen:", err);
            });
        } else {
            document.exitFullscreen();
        }
    },
    notify(message) {
        alert(message);
    },
    reload() {
        location.reload();
    },
    // Opens the source of a station, a subworkflow or a condition in an editor. A browser
    // cannot open the files of the workflow, so the code is only shown in the tooltip there.
    openCode: null,
    // Resolves to the code of a station or a subworkflow, shown in the tooltip
    getCode: async () => "",
};

let host = browserHost;

// overrides: any of { saveFile(filename, blob), toggleFullscreen(element), notify(message), reload(),
//   openCode(target), getCode(target) }
export function setHost(overrides = {}) {
    host = { ...browserHost, ...overrides };
}

export function toggleFullscreen(element) {
    host.toggleFullscreen(element);
}

export function notify(message) {
    host.notify(message);
}

export function reload() {
    host.reload();
}

// Whether the page can open the source of the map in an editor (see openCode)
export function canOpenCode() {
    return typeof host.openCode === "function";
}

// target: { type: "station" | "subworkflow", id, name, part: "code" | "condition" }
//   id is the id of the station or the path of the subworkflow (for a line, the one it starts
//   from); part is what to open: its code or its condition
export function openCode(target) {
    if (canOpenCode()) host.openCode(target);
}

// target: { type, id, name }, as above
export function getCode(target) {
    return host.getCode(target);
}

function triggerDownload(url, filename) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

function serialize(svgEl) {
    let source = new XMLSerializer().serializeToString(svgEl);
    if (!source.match(/^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)) {
        source = source.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    if (!source.match(/^<svg[^>]+"http:\/\/www\.w3\.org\/1999\/xlink"/)) {
        source = source.replace(/^<svg/, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
    }
    return source;
}

// Space around the map in the exported images
const EXPORT_MARGIN = 40;

// Area taken by the map (its stations, lines, labels and subworkflows, not the grid), in the
// coordinates of the map, whatever the zoom and pan of the view
function mapBounds(group) {
    let bounds = null;
    for (const child of group.children) {
        if (child.classList.contains("metro-grid") || typeof child.getBBox !== "function") continue;
        let box;
        try {
            box = child.getBBox();
        } catch {
            continue;  // not rendered
        }
        if (box.width === 0 && box.height === 0) continue;
        // The box is in the coordinates of the child, which may be transformed
        const matrix = child.transform?.baseVal?.consolidate()?.matrix;
        const corners = [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]]
            .map(([x, y]) => matrix ? [matrix.a * x + matrix.c * y + matrix.e, matrix.b * x + matrix.d * y + matrix.f] : [x, y]);
        for (const [x, y] of corners) {
            bounds = bounds
                ? { left: Math.min(bounds.left, x), top: Math.min(bounds.top, y), right: Math.max(bounds.right, x), bottom: Math.max(bounds.bottom, y) }
                : { left: x, top: y, right: x, bottom: y };
        }
    }
    return bounds;
}

// Background of the map: the one of the SVG, or of the first element around it that has one
function backgroundOf(element) {
    for (let e = element; e && e.nodeType === 1; e = e.parentElement) {
        const color = getComputedStyle(e).backgroundColor;
        if (color && color !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(color)) return color;
    }
    return "#ffffff";
}

// The whole map as a standalone SVG, whatever part of it is shown and at which zoom: framed on
// its content with a margin, at its real size (1 unit = 1 pixel), on its background.
// Returns { source, width, height }.
function exportSvg(svgEl) {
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

    const clone = svgEl.cloneNode(true);
    clone.removeAttribute("style");
    clone.setAttribute("viewBox", `${x} ${y} ${width} ${height}`);
    clone.setAttribute("width", width);
    clone.setAttribute("height", height);
    clone.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const cloneGroup = clone.querySelector(".zoom-group");
    cloneGroup.removeAttribute("transform");  // no zoom nor pan
    // An image has no grips to move subworkflows
    cloneGroup.querySelectorAll(".subworkflow-grip").forEach(grip => grip.remove());
    cloneGroup.querySelectorAll(".subworkflow text").forEach(title => title.removeAttribute("dx"));
    // The grid is only exported when it is shown
    const grid = cloneGroup.querySelector(".metro-grid");
    const gridLine = grid?.querySelector("line");
    if (grid && (!gridLine || gridLine.getAttribute("stroke") === "transparent")) grid.remove();

    const background = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    background.setAttribute("x", x);
    background.setAttribute("y", y);
    background.setAttribute("width", width);
    background.setAttribute("height", height);
    background.setAttribute("fill", backgroundOf(svgEl));
    clone.insertBefore(background, clone.firstChild);

    return { source: serialize(clone), width, height };
}

export function downloadSVG(svgEl) {
    host.saveFile("metro-map.svg", new Blob([exportSvg(svgEl).source], { type: "image/svg+xml;charset=utf-8" }));
}

// Largest canvas that browsers can draw (width or height, and area)
const MAX_CANVAS_SIDE = 16384;
const MAX_CANVAS_AREA = 16384 * 16384 / 2;

// Draws the whole map in a canvas, scale = resolution multiplier (2 = HD, 3 = print). A map
// too big for the canvas at that scale is drawn at the largest scale that fits.
// Returns { canvas, scale } with the scale used.
async function renderToCanvas(svgEl, scale) {
    const { source, width, height } = exportSvg(svgEl);
    scale = Math.min(scale, MAX_CANVAS_SIDE / width, MAX_CANVAS_SIDE / height, Math.sqrt(MAX_CANVAS_AREA / (width * height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);

    const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
    try {
        const img = new Image();
        await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = () => reject(new Error("The map could not be drawn as an image."));
            img.src = url;
        });
        // the SVG has its background, it is drawn at the size of the canvas (it stays sharp)
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    } finally {
        URL.revokeObjectURL(url);
    }
    return { canvas, scale };
}

function toPngBlob(canvas) {
    return new Promise((resolve, reject) =>
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("The image is too big to be exported.")), "image/png"));
}

// Returns the scale used (lower than the one asked if the map is too big for it)
export async function downloadPNG(svgEl, scale = 1) {
    const rendered = await renderToCanvas(svgEl, scale);
    host.saveFile(`metro-map-${scale}x.png`, await toPngBlob(rendered.canvas));
    return rendered.scale;
}

// Returns the scale used (lower than the one asked if the map is too big for it)
export async function copyPNG(svgEl, scale = 1) {
    if (!navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem === "undefined") {
        throw new Error("Clipboard API not available on this browser.");
    }
    const rendered = await renderToCanvas(svgEl, scale);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": await toPngBlob(rendered.canvas) })]);
    return rendered.scale;
}

// Saves the layout (positions, collapsed subworkflows...) and the appearance in a JSON file
export function downloadLayout(aesthetics) {
    const layout = JSON.parse(storage.getItem(getLayoutKey()) || "null");
    aesthetics = aesthetics || JSON.parse(storage.getItem(AESTHETICS_KEY) || "null");

    if (!layout && !aesthetics) {
        host.notify("No saved layout found.");
        return;
    }

    const data = JSON.stringify({ ...(layout || {}), ...(aesthetics ? { aesthetics } : {}) }, null, 2);
    host.saveFile("metro-layout-state.json", new Blob([data], { type: "application/json" }));
}

// Forgets the layout and the appearance, and reloads to start from the original map
export function resetLayout() {
    if (!storage.getItem(getLayoutKey()) && !storage.getItem(AESTHETICS_KEY)) {
        host.notify("No layout is currently saved.");
        return;
    }
    storage.removeItem(getLayoutKey());
    storage.removeItem(AESTHETICS_KEY);
    host.reload();
}
