# MetroFlow

A modified copy of [MetroFlow](https://gitlab.pasteur.fr/sharefair/metroflow) by George Marchment, from commit `1784e61`. It is distributed under the MIT license, see [LICENSE](LICENSE).

The files keep the style of the original (they are excluded from Prettier) so that changes can be compared and ported in both directions. The main differences are:

- What is shown is laid out again each time a subworkflow is collapsed or expanded, with the `layout` option. The original takes the position of every station as input, and puts a collapsed subworkflow at the centre of its stations.
- Shortcuts, i.e. lines that bypass a longer route, are thin.
- Lines turn before the column of the station that they reach, instead of running through the other stations of that column.
- Subworkflows are moved with a grip next to their title, and dragging anywhere else in them pans the map. Cursors show what the mouse does.
- There is an nf-core color palette, from the default theme of [nf-metro](https://github.com/seqeralabs/nf-metro). Palettes with dark colors have lighter ones on a dark background.
- The most prominent conditions have the colors of the palette, instead of the first ones, see `../conditions.ts`.
- Subworkflow boxes fit what they contain.
- Inputs and outputs of the workflow are small stations.
- Code is opened in the editor, with `host.openSource`, instead of a pop-up.
- The integration with pages that provide their own SVG and controls is removed.
