import type { Layout, LayoutEdge, LayoutNode } from "../layout";
import type { MetroMap } from "../metroMap";

export interface MetroflowOptions {
  container: string | HTMLElement;
  layout: (nodes: LayoutNode[], edges: LayoutEdge[]) => Layout;
  /** The subworkflows that are collapsed when there is no saved layout. */
  collapsed: string[];
  groupMargin: number;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  theme?: Partial<Record<"background" | "text" | "grid", string>>;
  /** Defaults, which the user can change in the appearance panel. */
  aesthetics?: { palette?: string };
  /** Keep the zoom and pan of the map that this one replaces. */
  keepView?: boolean;
  export?: { pngScales?: number[]; copy?: boolean };
  host: {
    saveFile(filename: string, blob: Blob): void;
    toggleFullscreen(): void;
    notify(message: string): void;
    reload(): void;
    /** Open the code or a condition of a station or subworkflow. */
    openSource(id: string, options: { onlyConditions: boolean }): void;
  };
}

export function renderMetroflow(map: MetroMap, options: MetroflowOptions): void;
