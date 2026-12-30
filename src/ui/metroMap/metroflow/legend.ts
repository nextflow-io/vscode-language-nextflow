import { isolate } from "./toolbar";

export interface LegendItem {
  route: number;
  name: string;
  color: string;
}

export interface Legend {
  /** Show which routes are on the map, and which one is highlighted. */
  update(shown: Set<number>, highlighted: number | undefined): void;
}

/** Create the list of the named routes. A click on one highlights it. */
export function createLegend(
  root: HTMLElement,
  items: LegendItem[],
  selectRoute: (route: number) => void
): Legend {
  const legend = document.createElement("div");
  legend.className = "metroflow-legend";
  isolate(legend);
  const buttons = items.map(({ route, name, color }) => {
    const button = document.createElement("button");
    button.type = "button";
    const swatch = document.createElement("span");
    swatch.style.background = color;
    button.append(swatch, name);
    button.addEventListener("click", () => selectRoute(route));
    legend.appendChild(button);
    return { route, button };
  });
  root.appendChild(legend);

  return {
    update(shown, highlighted) {
      for (const { route, button } of buttons) {
        button.disabled = !shown.has(route);
        button.title = button.disabled
          ? "Expand subworkflows to show this route"
          : "";
        button.setAttribute("aria-pressed", String(route === highlighted));
      }
    }
  };
}
