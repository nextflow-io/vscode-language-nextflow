import type { Layout, LayoutEdge, LayoutNode } from "../layout";
import type { SavedLayout } from "@shared/pipelineGraph";
import type { MetroMap } from "../metroMap";

export interface MetroflowOptions {
  container: string | HTMLElement;
  layout: (nodes: LayoutNode[], edges: LayoutEdge[]) => Layout;
  groupMargin: number;
  /** What was last given to `host.saveLayout`. */
  savedLayout: SavedLayout | null;
  theme?: Partial<Record<"background" | "text" | "fontFamily", string>>;
  host: {
    saveFile(filename: string, blob: Blob): void;
    saveLayout(layout: SavedLayout | null): void;
    reload(): void;
    /** Show the menu to open the definition, call or conditions of an item. */
    openMenu(
      event: MouseEvent,
      id: string,
      options: { onlyConditions: boolean }
    ): void;
  };
}

export function renderMetroflow(map: MetroMap, options: MetroflowOptions): void;
