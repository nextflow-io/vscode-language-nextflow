/** Colors and font of the map, which a page can change to match its own. */
export interface Theme {
  /** Behind the map. */
  background: string;
  /** Station labels. */
  text: string;
  fontFamily: string;
  stationFill: string;
  stationStroke: string;
  /** Inputs and outputs of the workflow. */
  terminusFill: string;
}

export const DEFAULT_THEME: Theme = {
  background: "#fff",
  text: "#000",
  fontFamily: "sans-serif",
  stationFill: "white",
  stationStroke: "#525252ff",
  terminusFill: "#7B7B7B"
};

/** The font size of station labels. */
export const LABEL_SIZE = 12;

/** The font size of subworkflow titles. */
export const TITLE_SIZE = LABEL_SIZE + 2;
