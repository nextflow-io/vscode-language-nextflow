import * as d3 from 'd3';
import Prism from 'prismjs';
import 'prismjs/components/prism-groovy';

import { canOpenCode, getCode, openCode } from './actions.js';

// The tooltip stays open until the user clicks outside of it (capture phase, so that it works
// even when the click is stopped by the map, e.g. on a node)
document.addEventListener("mousedown", event => {
  const tooltip = document.getElementById("code-tooltip");
  if (tooltip && tooltip.style.display !== "none" && !tooltip.contains(event.target)) {
    hideCodeTooltip();
  }
  const menu = document.getElementById("code-menu");
  if (menu && menu.style.display !== "none" && !menu.contains(event.target)) {
    hideCodeMenu();
  }
}, true);

document.addEventListener("keydown", event => {
  if (event.key === "Escape") hideCodeTooltip();
});

// When the content of the tooltip changes from inside (tabs, links, Back), it keeps its
// position instead of moving back next to the mouse
let keepTooltipPosition = false;


document.addEventListener("fullscreenchange", () => {
  const correctParent = document.fullscreenElement || document.body;
  for (const id of ["code-tooltip", "code-menu"]) {
    const element = document.getElementById(id);
    if (element && element.parentElement !== correctParent) {
      correctParent.appendChild(element);
    }
  }
});

// Places the tooltip next to the mouse. Coordinates are relative to the tooltip's parent:
// the page normally, the fullscreen element in fullscreen mode (pageX/pageY would then
// still point to where the map is on the page). The tooltip is kept inside the visible area.
// Visible area, in the coordinates of the tooltip's parent
function visibleArea(parent) {
  const inPage = parent === document.body;
  return {
    left: inPage ? window.scrollX : parent.scrollLeft,
    top: inPage ? window.scrollY : parent.scrollTop,
    width: inPage ? document.documentElement.clientWidth : parent.clientWidth,
    height: inPage ? document.documentElement.clientHeight : parent.clientHeight,
  };
}

// Size the user gave the tooltip by resizing it, kept for the next ones (until the page reloads)
let userSize = null;

// The room the tooltip can take in the visible area, leaving a margin around it
function tooltipRoom(view) {
  const margin = 16;
  return { width: Math.max(200, view.width - 2 * margin), height: Math.max(150, view.height - 2 * margin) };
}

// The tooltip takes the size of its content (longest line, number of lines), up to about half
// of the visible area so that the map stays visible next to it (all of it in a small view).
// Its code scrolls when it is bigger than that. Once the user resized it, it keeps that size.
function fitTooltipToView(tooltipNode) {
  const view = visibleArea(tooltipNode.parentElement);
  const room = tooltipRoom(view);
  if (userSize) {
    tooltipNode.style.width = Math.min(userSize.width, room.width) + "px";
    tooltipNode.style.height = Math.min(userSize.height, room.height) + "px";
    tooltipNode.style.maxWidth = room.width + "px";
    tooltipNode.style.maxHeight = room.height + "px";
    return;
  }
  const maxWidth = room.width < 600 ? room.width : Math.min(760, Math.max(420, 0.55 * room.width));
  const maxHeight = room.height < 450 ? room.height : Math.max(300, 0.6 * room.height);
  tooltipNode.style.width = "max-content";
  tooltipNode.style.height = "auto";
  tooltipNode.style.maxWidth = maxWidth + "px";
  tooltipNode.style.maxHeight = maxHeight + "px";
}

// Places the tooltip beside the mouse, on the first side where it fits (right, left, below,
// above), so that it does not hide what was clicked. If it fits nowhere, it goes on the side
// with the most room, kept inside the visible area.
function placeTooltipBeside(tooltipNode, event) {
  const offset = 16;
  const edge = 8;
  const parent = tooltipNode.parentElement;
  const inPage = parent === document.body;
  const rect = inPage ? null : parent.getBoundingClientRect();
  const view = visibleArea(parent);
  const viewLeft = view.left + edge;
  const viewTop = view.top + edge;
  const viewRight = view.left + view.width - edge;
  const viewBottom = view.top + view.height - edge;
  const mouseX = inPage ? event.pageX : event.clientX - rect.left + parent.scrollLeft;
  const mouseY = inPage ? event.pageY : event.clientY - rect.top + parent.scrollTop;
  const width = tooltipNode.offsetWidth;
  const height = tooltipNode.offsetHeight;
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  // Beside the mouse, its top a little above it; below or above, centered on it
  const besideTop = clamp(mouseY - Math.min(60, height / 4), viewTop, viewBottom - height);
  const centerLeft = clamp(mouseX - width / 2, viewLeft, viewRight - width);

  const sides = [
    { room: viewRight - mouseX - offset, size: width, left: mouseX + offset, top: besideTop },
    { room: mouseX - offset - viewLeft, size: width, left: mouseX - offset - width, top: besideTop },
    { room: viewBottom - mouseY - offset, size: height, left: centerLeft, top: mouseY + offset },
    { room: mouseY - offset - viewTop, size: height, left: centerLeft, top: mouseY - offset - height },
  ];
  const side = sides.find(s => s.room >= s.size)
    || sides.reduce((best, s) => (s.room / s.size > best.room / best.size ? s : best));
  tooltipNode.style.left = clamp(side.left, viewLeft, Math.max(viewLeft, viewRight - width)) + "px";
  tooltipNode.style.top = clamp(side.top, viewTop, Math.max(viewTop, viewBottom - height)) + "px";
}

// Converts the position of the mouse to the coordinates of the tooltip's parent
function mouseInParent(parent, event) {
  if (parent === document.body) return { x: event.pageX, y: event.pageY };
  const rect = parent.getBoundingClientRect();
  return { x: event.clientX - rect.left + parent.scrollLeft, y: event.clientY - rect.top + parent.scrollTop };
}

// The tooltip can be moved by its header, and resized from its bottom right corner (the
// size is then kept for the next tooltips)
function makeTooltipMovable(tooltipNode) {
  if (tooltipNode.dataset.movable) return;
  tooltipNode.dataset.movable = "true";

  tooltipNode.addEventListener("mousedown", event => {
    if (event.button !== 0) return;
    const box = tooltipNode.getBoundingClientRect();
    const parent = tooltipNode.parentElement;

    // Resize handle: let the browser resize it, up to the whole visible area
    if (event.clientX > box.right - 18 && event.clientY > box.bottom - 18) {
      const room = tooltipRoom(visibleArea(parent));
      tooltipNode.style.width = tooltipNode.offsetWidth + "px";
      tooltipNode.style.height = tooltipNode.offsetHeight + "px";
      tooltipNode.style.maxWidth = room.width + "px";
      tooltipNode.style.maxHeight = room.height + "px";
      const before = { width: tooltipNode.offsetWidth, height: tooltipNode.offsetHeight };
      document.addEventListener("mouseup", () => {
        if (tooltipNode.offsetWidth !== before.width || tooltipNode.offsetHeight !== before.height) {
          userSize = { width: tooltipNode.offsetWidth, height: tooltipNode.offsetHeight };
        }
        keepTooltipInView(tooltipNode);
      }, { once: true });
      return;
    }

    // Move it by its header, but not from its buttons
    if (!event.target.closest(".tooltip-header") || event.target.closest("button")) return;
    event.preventDefault();
    const start = mouseInParent(parent, event);
    const origin = { left: parseFloat(tooltipNode.style.left) || 0, top: parseFloat(tooltipNode.style.top) || 0 };
    const move = moveEvent => {
      const mouse = mouseInParent(parent, moveEvent);
      tooltipNode.style.left = origin.left + mouse.x - start.x + "px";
      tooltipNode.style.top = origin.top + mouse.y - start.y + "px";
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", () => {
      document.removeEventListener("mousemove", move);
      keepTooltipInView(tooltipNode);
    }, { once: true });
  });
}

// Keeps the tooltip where it is, only moving it if it goes out of the visible area
function keepTooltipInView(tooltipNode) {
  const edge = 8;
  const view = visibleArea(tooltipNode.parentElement);
  const left = Math.min(parseFloat(tooltipNode.style.left) || 0, view.left + view.width - edge - tooltipNode.offsetWidth);
  const top = Math.min(parseFloat(tooltipNode.style.top) || 0, view.top + view.height - edge - tooltipNode.offsetHeight);
  tooltipNode.style.left = Math.max(view.left + edge, left) + "px";
  tooltipNode.style.top = Math.max(view.top + edge, top) + "px";
}

function positionTooltip(tooltipNode, event) {
  const offset = 16;
  const parent = tooltipNode.parentElement;
  const inPage = parent === document.body;
  const rect = inPage ? null : parent.getBoundingClientRect();

  // Visible area, minus a small margin so that the tooltip never touches its edges
  const edge = 8;
  const view = visibleArea(parent);
  const viewLeft = view.left + edge;
  const viewTop = view.top + edge;
  const viewWidth = view.width - 2 * edge;
  const viewHeight = view.height - 2 * edge;

  const mouseX = inPage ? event.pageX : event.clientX - rect.left + parent.scrollLeft;
  const mouseY = inPage ? event.pageY : event.clientY - rect.top + parent.scrollTop;

  const width = tooltipNode.offsetWidth;
  const height = tooltipNode.offsetHeight;

  let left = mouseX + offset;
  let top = mouseY + offset;
  // Not enough room on the right/bottom: show it on the other side of the mouse,
  // or against the edge of the visible area if it does not fit there either
  const viewRight = viewLeft + viewWidth;
  const viewBottom = viewTop + viewHeight;
  if (left + width > viewRight) {
    const before = mouseX - offset - width;
    left = before >= viewLeft ? before : viewRight - width;
  }
  if (top + height > viewBottom) {
    const above = mouseY - offset - height;
    top = above >= viewTop ? above : viewBottom - height;
  }
  left = Math.max(viewLeft, left);
  top = Math.max(viewTop, top);

  tooltipNode.style.left = left + "px";
  tooltipNode.style.top = top + "px";
}

// Returns the (single) tooltip element, created in the page or in the fullscreen element
function getTooltip() {
  const parent = document.fullscreenElement || document.body;

  let tooltip = d3.select(parent).select("#code-tooltip");
  if (tooltip.empty()) {
    tooltip = d3.select(parent).append("div").attr("id", "code-tooltip");
  }
  return tooltip
    .style("position", "absolute")
    .style("background", "#222")
    .style("color", "#fff")
    .style("padding", "12px 16px 16px 16px")
    .style("border-radius", "10px")
    .style("font-family", "monospace")
    .style("font-size", "12px")
    .style("box-shadow", "0 4px 24px 0 rgba(0,0,0,0.28)")
    .style("border", "1.5px solid #333")
    .style("z-index", 10001)  // above the map controls
    // The header and the tabs stay in place, only the content scrolls
    .style("display", "flex")
    .style("flex-direction", "column")
    .style("overflow", "hidden")
    .style("resize", "both")
    .style("min-width", "240px")
    .style("min-height", "120px")
    .style("box-sizing", "border-box");
}

// Tooltip with a header (name, file, Copy button) and tabs.
//   tabs: [{ id, label, html, copyElementId, openTarget }] — copyElementId: element whose text
//   the Copy button copies when the tab is active (no Copy button on tabs without one);
//   openTarget: what the "Open in editor" button opens when the tab is active (see openCode in
//   actions.js), only shown when the page can open code
//   onRendered(tooltip): called once the content is in the tooltip (to attach listeners)
//   initialTab: id of the tab shown first (default: the first one)
//   A Back button is shown when there is a previous view (see navigateTo)
function showTabbedTooltip(event, { name, file, subtitle, tabs, initialTab, onRendered }) {
  const tooltip = getTooltip();
  let activeTab = tabs.some(tab => tab.id === initialTab) ? initialTab : tabs[0].id;
  const canGoBack = viewHistory.length > 0;

  tooltip.html(`
    <div class="tooltip-header" title="Drag to move" style="flex:none; cursor:move;">
    ${subtitle ? `<div style="color:#aaa; font-size:11px; margin-bottom:4px;">${escapeHtml(subtitle)}</div>` : ""}
    <div style='display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:8px;'>
      <span style='display:flex; align-items:center; gap:8px; min-width:0;'>
        ${canGoBack ? `<button id="tooltip-back" title="Back" style="background:rgba(255,255,255,0.08); color:#fff; border:none; border-radius:5px; padding:3px 8px; font-size:12px; cursor:pointer;">&larr; Back</button>` : ""}
        <span style='min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;' title="${escapeHtml(`${name} ${file || ""}`.trim())}"><span style='font-weight:bold;'>${escapeHtml(name)}</span> <i style='color:#aaa;'>${escapeHtml(file || "")}</i></span>
      </span>
      <span style='display:flex; flex:none; gap:6px;'>
      <button id="open-tooltip-code" title="Open in the editor" style="background:rgba(255,255,255,0.08); color:#fff; border:none; border-radius:5px; padding:3px 10px; font-size:12px; cursor:pointer;">Open in editor</button>
      <button id="copy-tooltip-code" style="background:rgba(255,255,255,0.08); color:#fff; border:none; border-radius:5px; padding:3px 10px; font-size:12px; cursor:pointer; transition:background 0.2s;">Copy</button>
      </span>
    </div>
    ${tabs.length > 1 ? `<div id="tooltip-tabs" style="display:flex; gap:4px; margin-bottom:8px; border-bottom:1px solid #444;">
      ${tabs.map(tab => `<button class="tooltip-tab" data-tab="${tab.id}" style="${tabStyle(tab.id === activeTab)}">${tab.label}${tab.lines > 1 ? ` <span style="color:#888;">${tab.lines} lines</span>` : ""}</button>`).join("")}
    </div>` : ""}
    </div>
    <div class="tooltip-body" style="flex:1 1 auto; min-height:0; overflow:auto;">
    ${tabs.map(tab => `<div class="tooltip-pane" data-tab="${tab.id}" style="display:${tab.id === activeTab ? "block" : "none"};">${tab.html}</div>`).join("")}
    </div>
  `);
  makeTooltipMovable(tooltip.node());
  Prism.highlightAllUnder(tooltip.node());

  const copyBtn = tooltip.select("#copy-tooltip-code").node();
  const currentTab = () => tabs.find(tab => tab.id === activeTab);
  const openBtn = tooltip.select("#open-tooltip-code").node();
  const updateCopyButton = () => {
    copyBtn.style.visibility = currentTab().copyElementId ? "visible" : "hidden";
    openBtn.style.display = canOpenCode() && currentTab().openTarget ? "inline-block" : "none";
  };
  openBtn.onclick = function (clickEvent) {
    clickEvent.stopPropagation();
    const target = currentTab().openTarget;
    if (target) openCode(target);
  };
  updateCopyButton();

  tooltip.selectAll(".tooltip-tab").on("click", function (clickEvent) {
    clickEvent.stopPropagation();
    activeTab = this.dataset.tab;
    tooltip.selectAll(".tooltip-tab").each(function () {
      this.setAttribute("style", tabStyle(this.dataset.tab === activeTab));
    });
    tooltip.selectAll(".tooltip-pane").style("display", function () {
      return this.dataset.tab === activeTab ? "block" : "none";
    });
    tooltip.select(".tooltip-body").node().scrollTop = 0;
    updateCopyButton();
    // The content changed: keep the tooltip where it is, in view
    keepTooltipInView(tooltip.node());
  });

  tooltip.select("#tooltip-back").on("click", function (clickEvent) {
    clickEvent.stopPropagation();
    goBack();
  });

  copyBtn.onclick = function () {
    const codeElem = document.getElementById(currentTab().copyElementId);
    if (!codeElem) return;
    navigator.clipboard.writeText(codeElem.innerText).then(() => {
      const originalText = copyBtn.textContent;
      copyBtn.innerHTML = "Copied! &#10003;";
      copyBtn.disabled = true;
      setTimeout(() => {
        copyBtn.textContent = originalText;
        copyBtn.disabled = false;
      }, 3000);
    });
  };

  if (onRendered) onRendered(tooltip);
  // Sized and positioned once its content is rendered: next to the mouse when opened,
  // where it already is when its content changes from inside (links, Back)
  fitTooltipToView(tooltip.node());
  if (keepTooltipPosition) {
    keepTooltipInView(tooltip.node());
  } else {
    placeTooltipBeside(tooltip.node(), event);
  }
}

function codeBlockHTML(id, code, language) {
  return `<pre style='margin:0; background:transparent; overflow:visible;'><code id="${id}" class="language-${language}" style="font-size:13px; line-height:1.45;">${escapeHtml(String(code))}</code></pre>`;
}

// Code (and condition, if any) of a process, a subworkflow...
//   target: { type, id, name } of what is shown, to open it in the editor (optional)
function codeTabs(code, condition, target) {
  const tabs = [];
  const openTarget = part => target ? { ...target, part } : undefined;
  if (code && String(code).trim()) {
    tabs.push({ id: "code", label: "Code", lines: String(code).trim().split("\n").length, html: codeBlockHTML("tooltip-code-block", code, "groovy"), copyElementId: "tooltip-code-block", openTarget: openTarget("code") });
  }
  if (condition && String(condition).trim()) {
    tabs.push({ id: "condition", label: "Condition", html: codeBlockHTML("tooltip-condition-block", condition, "groovy"), copyElementId: "tooltip-condition-block", openTarget: openTarget("condition") });
  }
  return tabs;
}

// Views the tooltip can go back to (Back button), the last one being the previous view.
// Each entry is a function displaying the view again.
let viewHistory = [];

// Renders a view from inside the tooltip, keeping its position
async function renderInPlace(view) {
  keepTooltipPosition = true;
  try {
    await view();
  } finally {
    keepTooltipPosition = false;
  }
}

function navigateTo(currentView, nextView) {
  viewHistory.push(currentView);
  renderInPlace(nextView);
}

function goBack() {
  const previousView = viewHistory.pop();
  if (previousView) renderInPlace(previousView);
}

// item: { name, file_ref, condition, hasCode } of what is shown, its code being that of target
function showCodeTooltip(event, item, target) {
  viewHistory = [];
  return renderCodeView(event, item, target);
}

async function renderCodeView(event, { name, file_ref: file, condition, hasCode }, target) {
  const code = hasCode ? await getCode(target) : "";
  const tabs = codeTabs(code, condition, target);
  if (tabs.length === 0) {
    tabs.push({ id: "code", label: "Code", html: codeBlockHTML("tooltip-code-block", "", "groovy"), copyElementId: "tooltip-code-block" });
  }
  showTabbedTooltip(event, { name, file, tabs });
}

// Collapsed subworkflow: its code and condition (like a process) and its content. tree is
//   { id, label, color, hasCode, condition, file_ref, steps: [{ id, name }], children: [tree, ...] }
// getStep(stepId) returns { name, hasCode, condition, file_ref } of a step, shown when the step is
// clicked in the content. Nested subworkflows can be opened from the content too, and the
// Back button returns to the previous view.
function showSubworkflowTooltip(event, tree, getStep) {
  viewHistory = [];
  return renderSubworkflowView(event, tree, getStep);
}

async function renderSubworkflowView(event, tree, getStep, initialTab) {
  const target = { type: "subworkflow", id: tree.id, name: tree.label };
  const code = tree.hasCode ? await getCode(target) : "";
  // Nested subworkflows, referenced by their index in the content
  const nestedTrees = [];

  function countSteps(t) {
    return t.steps.length + t.children.reduce((sum, child) => sum + countSteps(child), 0);
  }

  function stepsHTML(steps) {
    return steps.map(step => `
      <li class="sw-tooltip-step" data-step-id="${escapeHtml(step.id)}" title="Show the code"
          style="display:flex; align-items:center; gap:8px; padding:2px 6px; border-radius:5px; cursor:pointer;">
        <span style="flex:none; width:9px; height:9px; border-radius:50%; border:2px solid #ddd; background:#fff;"></span>
        <span>${escapeHtml(step.name)}</span>
      </li>`).join("");
  }

  function subworkflowHTML(t, isRoot) {
    const nbSteps = countSteps(t);
    let label = `<span style="font-weight:bold; vertical-align:middle;">${escapeHtml(t.label)}</span>`;
    if (!isRoot) {
      nestedTrees.push(t);
      label = `<span class="sw-tooltip-link" data-subworkflow-index="${nestedTrees.length - 1}" title="Open this subworkflow"
                 style="font-weight:bold; vertical-align:middle; cursor:pointer; text-decoration:underline dotted; text-underline-offset:3px;">${escapeHtml(t.label)}</span>`;
    }
    const title = `
      <span style="display:inline-block; vertical-align:middle; width:12px; height:12px; margin-right:6px; border-radius:3px; background:${t.color || "#ccc"}; border:1px solid #888;"></span>${label}
      <span style="color:#999; vertical-align:middle;">(${nbSteps} step${nbSteps > 1 ? "s" : ""})</span>`;
    const content = `
      <ul style="list-style:none; margin:4px 0 4px 6px; padding-left:12px; border-left:1px solid #444;">
        ${stepsHTML(t.steps)}
        ${t.children.map(child => `<li>${subworkflowHTML(child, false)}</li>`).join("")}
      </ul>`;
    if (isRoot) {
      return `<div>${title}</div>${content}`;
    }
    return `<details open>
              <summary style="cursor:pointer; padding:2px 0;">${title}</summary>
              ${content}
            </details>`;
  }

  const tabs = codeTabs(code, tree.condition, target);
  tabs.push({ id: "content", label: "Content", html: subworkflowHTML(tree, true) });

  // Coming back to this subworkflow shows its content, where the navigation started
  const thisView = () => renderSubworkflowView(event, tree, getStep, "content");

  showTabbedTooltip(event, {
    name: tree.label,
    file: tree.file_ref,
    subtitle: "Subworkflow",
    tabs,
    initialTab,
    onRendered: tooltip => {
      tooltip.selectAll(".sw-tooltip-step, .sw-tooltip-link")
        .on("mouseenter", function () { this.style.background = "rgba(255,255,255,0.1)"; })
        .on("mouseleave", function () { this.style.background = "transparent"; });

      tooltip.selectAll(".sw-tooltip-step").on("click", function (clickEvent) {
        clickEvent.stopPropagation();
        const step = getStep && getStep(this.dataset.stepId);
        if (!step) return;
        navigateTo(thisView, () => renderCodeView(event, step,
          { type: "station", id: step.id, name: step.name }));
      });

      tooltip.selectAll(".sw-tooltip-link").on("click", function (clickEvent) {
        // Open the subworkflow instead of folding/unfolding it
        clickEvent.preventDefault();
        clickEvent.stopPropagation();
        const nested = nestedTrees[Number(this.dataset.subworkflowIndex)];
        navigateTo(thisView, () => renderSubworkflowView(event, nested, getStep));
      });
    },
  });
}

// Right-click on a station, a subworkflow or a line. Where the page can open the code in an
// editor (see openCode in actions.js), asks whether to open it there or to show it in the
// tooltip; otherwise (e.g. on a website, which cannot open the files) shows the tooltip.
//   target: { type, id, name } of what was clicked
//   parts: what can be opened, among "code" and "condition"
//   showHere(): shows the tooltip
function showCodeChoice(event, target, parts, showHere) {
  hideCodeMenu();
  if (!canOpenCode() || parts.length === 0) {
    showHere();
    return;
  }
  const items = parts.map(part => ({
    label: part === "code" ? "Open code in editor" : "Open condition in editor",
    action: () => openCode({ ...target, part }),
  }));
  items.push({ label: "Show in pop-up", action: showHere });
  showCodeMenu(event, items);
}

function showCodeMenu(event, items) {
  const parent = document.fullscreenElement || document.body;
  let menu = d3.select(parent).select("#code-menu");
  if (menu.empty()) {
    menu = d3.select(parent).append("div").attr("id", "code-menu").attr("role", "menu");
  }
  menu
    .style("position", "absolute")
    .style("background", "#222")
    .style("color", "#fff")
    .style("padding", "4px")
    .style("border-radius", "8px")
    .style("font-family", "monospace")
    .style("font-size", "12px")
    .style("box-shadow", "0 4px 24px 0 rgba(0,0,0,0.28)")
    .style("border", "1.5px solid #333")
    .style("z-index", 10002)  // above the tooltip
    .style("display", "block")
    .style("width", "max-content");

  menu.html(items.map((item, i) => `
    <button class="code-menu-item" data-index="${i}" role="menuitem"
            style="display:block; width:100%; text-align:left; background:transparent; color:#fff; border:none; border-radius:5px; padding:5px 12px; font:inherit; cursor:pointer;">${escapeHtml(item.label)}</button>`).join(""));
  menu.selectAll(".code-menu-item")
    .on("mouseenter", function () { this.style.background = "rgba(255,255,255,0.1)"; })
    .on("mouseleave", function () { this.style.background = "transparent"; })
    .on("contextmenu", clickEvent => clickEvent.preventDefault())
    .on("click", function (clickEvent) {
      clickEvent.stopPropagation();
      hideCodeMenu();
      items[Number(this.dataset.index)].action();
    });
  positionTooltip(menu.node(), event);
}

function hideCodeMenu() {
  d3.select("#code-menu").style("display", "none");
}

function tabStyle(active) {
  return `background:${active ? "#444" : "transparent"}; color:${active ? "#fff" : "#aaa"}; border:none; border-radius:5px 5px 0 0; padding:4px 12px; font-size:12px; cursor:pointer; font-family:monospace;`;
}

function hideCodeTooltip() {
  d3.select("#code-tooltip").style("display", "none");
  hideCodeMenu();
}

function escapeHtml(str) {
  if (!str) return "";
  return str.replace(/[&<>"']/g, function (m) {
    return {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[m];
  });
}

export {
  showCodeTooltip,
  showSubworkflowTooltip,
  showCodeChoice,
  hideCodeTooltip,
};