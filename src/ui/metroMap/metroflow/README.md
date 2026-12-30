# MetroFlow

The drawing code of the metro map preview. It is based on [MetroFlow](https://gitlab.pasteur.fr/sharefair/metroflow) by George Marchment, from commit `1784e61`, and evolves independently of it. MetroFlow is distributed under the MIT license, see [LICENSE](LICENSE).

The main differences from the original are:

- It is written in TypeScript instead of JavaScript, and split into smaller modules. `renderMetroflow.ts` is the entry point.
- What is shown is laid out again each time a subworkflow is collapsed or expanded, with the `layout` option. The original takes the position of every station as input, and puts a collapsed subworkflow at the centre of its stations.
- Shortcuts, i.e. lines that bypass a longer route, are thin.
- Lines turn before the column of the station that they reach, instead of running through the other stations of that column.
- Subworkflows are moved with a grip next to their title, and dragging anywhere else in them pans the map. Cursors show what the mouse does.
- The only color palette is the one of nf-core, from the default theme of [nf-metro](https://github.com/seqeralabs/nf-metro), with lighter shades on a dark background.
- Each of the longest routes has a color of the palette and the other lines are grey, see `../routes.ts`. The original has a color for each condition.
- Routes are side by side where they would be on top of each other, see `../lanes.ts`.
- A click on a line highlights its route.
- A pipeline can name its routes, which are then listed in a legend, see `../namedRoutes.ts`. A line can be on several of them.
- Subworkflow boxes fit what they contain.
- Inputs and outputs of the workflow are small stations.
- The page provides the right-click menu, with `host.openMenu`, and code is opened in the editor instead of a pop-up.
- What the preview doesn't need is removed: hiding, minimizing, focusing and selecting stations while a key is held, highlighting single lines, the appearance panel, layout files, full screen, moving stations apart when they overlap, and the integration with pages that provide their own SVG and controls or rely on the browser to save files and layouts.
