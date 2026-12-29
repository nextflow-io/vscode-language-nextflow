# MetroFlow

A modified copy of [MetroFlow](https://gitlab.pasteur.fr/sharefair/metroflow) by George Marchment, from commit `1784e61`. It is distributed under the MIT license, see [LICENSE](LICENSE).

The files keep the style of the original (they are excluded from Prettier) so that changes can be compared and ported in both directions. The main differences are:

- What is shown is laid out again each time a subworkflow is collapsed or expanded, with the `layout` option. The original takes the position of every station as input, and puts a collapsed subworkflow at the centre of its stations.
- Shortcuts, i.e. lines that bypass a longer route, are thin.
- Lines turn before the column of the station that they reach, instead of running through the other stations of that column.
- Subworkflows are moved with a grip next to their title, and dragging anywhere else in them pans the map. Cursors show what the mouse does.
- Subworkflow boxes fit what they contain.
- Inputs and outputs of the workflow are small stations.
- Code is loaded when it is shown, with `host.getCode`.
- The integration with pages that provide their own SVG and controls is removed.
