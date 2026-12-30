# Nextflow extension for Visual Studio Code

VS Code extension for [Nextflow](https://www.nextflow.io/) that provides language support for Nextflow scripts and config files.

## Features

### Nextflow language server

![nextflow vscode extension](images/vscode-nextflow.png)

The extension uses the [Nextflow language server](https://github.com/nextflow-io/language-server) to provide code intelligence:

- Syntax highlighting
- Code navigation (outline, go to definition, find references)
- Code completion
- Diagnostics (errors, warnings)
- Formatting
- Hover hints
- Rename
- DAG preview for workflows
- [Metro map preview](#metro-map-preview) for workflows
- Config preview for processes

Read the [Nextflow documentation](https://nextflow.io/docs/latest/vscode.html) for more information about the Nextflow language server.

Related blog posts:

- [Modernizing the Nextflow Developer Experience (Part 1): The IDE](https://seqera.io/blog/modernizing-nextflow-developer-experience/)
- [Modernizing the Nextflow Developer Experience (Part 2): The Language Server](https://seqera.io/blog/modernizing-nextflow-developer-experience-part-2/)

### Metro map preview

Select **Preview metro map** above a workflow to see it as an interactive metro map, with every subworkflow that it calls. Each process is a station, and lines show how data flows between them. The longest routes through the workflow have the colors of nf-core metro maps, and the other lines are grey. A route follows the data flow and avoids steps that clearly exclude each other, but it is not necessarily the path of an actual run. Routes are side by side where they follow the same way. Thin lines are shortcuts, i.e. there is also a longer route between the same stations.

- Double-click a subworkflow to collapse or expand it. They are all collapsed initially. Use the buttons to expand or collapse one level at a time.
- Right-click a station, collapsed subworkflow, or line to open its definition, call, or conditions. A line has the conditions of the station that it leaves.
- Click a colored line to highlight its route. Click it again, or anywhere else on the map, to show all of them.
- Drag the map to pan, and scroll to zoom.
- Drag a station to move it, or the grip next to the title of a subworkflow to move all of it. Collapsing or expanding a subworkflow lays out the map again.
- Use the buttons to reset the layout, or export the map as SVG or PNG.

By default, the routes are found automatically. To name the routes of your pipeline instead, list them in `assets/metro_map.yml`:

```yaml
from: FASTQ_QC_TRIM_FILTER_SETSTRANDEDNESS
routes:
  - name: STAR + RSEM
    color: "#0570b0"
    through: [ALIGN_STAR, QUANTIFY_RSEM]
  - name: HISAT2
    through: [FASTQ_ALIGN_HISAT2]
```

- `through` has a few processes or subworkflows that the route passes, in order. The steps that lead to them, between them and after them are found from the data flow, except those whose conditions contradict them. A name can be shortened to its end, e.g. `ALIGN_STAR:STAR_ALIGN`, if it is not ambiguous.
- `from` is where routes start, e.g. to leave out the preparation of the genome. An input of the pipeline is named as `params.input`. A route can also have its own `from`.
- `color` is optional.

The map then has a legend. Click a route in it to highlight that route. The file only applies to the map of the entry workflow.

The map is updated when you save one of its scripts, or the file with its routes. It requires a version of the Nextflow language server that supports the `nextflow.server.previewPipeline` command.

The metro map is based on [MetroFlow](https://gitlab.pasteur.fr/sharefair/metroflow), created by George Marchment at Université Paris-Saclay.

### Project view

The extension provides a custom view for Nextflow projects. The Project view uses the language server to provide an overview of your pipeline project:

![Project Tree View](images/project_view_tree.png)

_Example taken from the [nf-core/fetchngs](https://github.com/nf-core/fetchngs) pipeline._

The Project view allows you to:

- See the structure of your pipeline
- Navigate to a process, workflow, or test by name
- Monitor test coverage across your entire pipeline
- View and/or generate [nf-tests](https://www.nf-test.com/) for a process
- Build a [Wave container](https://seqera.io/wave/) for a process

### Copilot for Nextflow

The Copilot extension for Seqera AI has been removed. Use [Seqera Co-Scientist](https://docs.seqera.io/platform-cloud/co-scientist/) instead.

## Installation

This extension is available in the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=nextflow.nextflow) and the [Open VSX Registry](https://www.open-vsx.org/extension/nextflow/nextflow).

### Requirements

On Linux (x64 and arm64) and macOS (Apple silicon), the extension downloads a standalone build of the language server that includes its own Java runtime, so Java is not required.

On other platforms, such as Windows and Intel-based Macs, the extension uses the language server jar, which requires Java 17 or later.

_Note: for custom Java installations such as conda, you might need to set the `nextflow.java.home` extension setting for the extension to find your Java installation._

### Offline usage

The extension downloads an appropriate version of the language server from GitHub based on the `nextflow.languageVersion` extension setting. To use the language server in an offline environment, you must download a language server release manually and save it in the local cache directory used by the extension. For example, the standalone build for Linux (x64):

```bash
VERSION=26.10.1
mkdir -p ~/.nextflow/lsp/v26.10
wget https://github.com/nextflow-io/language-server/releases/download/v${VERSION}/nextflow-language-server-${VERSION}-linux-x64.tar.gz
tar -xzf nextflow-language-server-${VERSION}-linux-x64.tar.gz -C ~/.nextflow/lsp/v26.10
```

Or the jar:

```bash
mkdir -p ~/.nextflow/lsp/v24.10
wget https://github.com/nextflow-io/language-server/releases/download/v24.10.0/language-server-all.jar -O ~/.nextflow/lsp/v24.10/v24.10.0.jar
```

The extension will fall back to the latest patch version from the local cache if it can't download from GitHub.

_Note: Nextflow language server patch versions have no correlation to Nextflow patch versions. Always use the latest patch version of the language server when downloading a release manually._

## Commands

Open the command palette and type `Nextflow` to see the list of available commands.

## Configuration

The following settings are available:

- `nextflow.completion.extended`: Provide auto-completions from outside the current script. If an external completion is selected, it will be automatically included into the current script.

- `nextflow.completion.maxItems`: The maximum number of auto-completions to suggest at a time.

- `nextflow.debug`: Enable debug logging and debug information in hover hints.

- `nextflow.errorReportingMode`: Set the desired level of error reporting.

- `nextflow.files.exclude`: Folders that should be excluded when scanning the workspace for Nextflow files.

- `nextflow.formatting.harshilAlignment`: Use the [Harshil Alignment™️](https://nf-co.re/docs/contributing/code_editors_and_styling/harshil_alignment) when formatting Nextflow scripts and config files.

  _Note: not all rules are supported._

- `nextflow.formatting.maheshForm`: Place process outputs at the end of the process body when formatting Nextflow scripts.

- `nextflow.formatting.sortDeclarations`: Sort script declarations when formatting Nextflow scripts.

- `nextflow.java.home`: Specify the folder path to the desired Java runtime. Equivalent to the `JAVA_HOME` environment variable, i.e. the Java binary should be located at `$JAVA_HOME/bin/java`. Use this setting if the extension cannot find Java automatically. Only used on platforms where the language server is run from the jar (e.g. Windows, Intel-based Macs).

- `nextflow.languageVersion`: Nextflow language version to be used by the language server.

- `nextflow.log.debugOpacity`: Opacity applied to `DEBUG` and `TRACE` entries in `.nextflow.log` files. Set to `1.0` to disable dimming.

- `nextflow.log.filter.enabled`: Enable filtering by log level. Logs are read-only when filtered.

- `nextflow.log.filter.hiddenLevels`: Log levels to hide in `.nextflow.log` files when filtering is enabled. The file on disk is unchanged. Can be toggled per-file in the editor title bar.

- `nextflow.log.filter.stripAnsi`: Remove ANSI escape codes (e.g. `\u001b[0;32m`) from `.nextflow.log` files when filtering is enabled. The file on disk is unchanged. Can be toggled per-file in the editor title bar.

- `nextflow.telemetry.enabled`: Enable usage data to be sent to Seqera. See [below](#telemetry-notice) for more information about what we do and do not collect.

## Telemetry notice

We (Seqera) collect limited usage data through this extension to help us understand which features are most valuable and improve your overall experience.

This telemetry is opt-in and can be enabled or disabled at any time by toggling "Nextflow > Telemetry: Enabled" in your VS Code settings.

**Information we collect**

- Commands: We track when you invoke a command provided by this extension, but not the contents of that command (e.g. user-supplied arguments).
- File events: We track when you open a Nextflow file, but not the file name or its contents.
- Environment info: We collect your operating system type, VS Code version, and the extension version to help diagnose issues and guide future development.

**Information we do not collect**

- Chat contents: We do not collect any text you enter into the chat panel.
- File contents: We do not collect any source code, file paths, or any other file contents.
- Personal info: We do not collect project names, directory paths, or any personally identifiable information.

If you have any questions or concerns, feel free to open an issue in our repository. We appreciate your trust and feedback!
