# Kong IDE — Manual

**Code wild. Build big.** 🍌🦍

## 1. About Kong IDE

Kong IDE is a desktop development environment built with Tauri, Rust, React and TypeScript. Its visual identity takes inspiration from bananas, gorillas and tropical jungle imagery.

Kong IDE 0.2.0 introduces a real local workspace browser and Monaco-based code editor. The project remains in early development; this manual distinguishes working features from planned integrations.

## 2. Supported installers

| Operating system | Output | Build runner |
|---|---|---|
| Windows 10/11 x64 | NSIS setup executable (`.exe`) | Windows |
| Debian / Ubuntu | Debian package (`.deb`) | Ubuntu |
| Fedora-compatible Linux | RPM package (`.rpm`) | Ubuntu |
| macOS | Disk image (`.dmg`) | macOS |

The Windows setup is configured for per-user installation by default. macOS builds are unsigned unless signing and notarization credentials are configured. Gatekeeper may display a warning for unsigned builds.

## 3. Downloading CI builds

1. Open the repository's **Actions** tab.
2. Select the latest successful **Build Kong IDE** run.
3. Find the artifact for your operating system.
4. Download and extract that artifact.
5. Run the installer appropriate for your system.

Artifacts from ordinary workflow runs are temporary CI downloads. A tagged release workflow can later be extended to attach these files to a GitHub Release.

## 4. Building from source

### Requirements

- Node.js 22 or newer.
- Rust stable toolchain.
- Tauri 2 system dependencies for the host OS.
- Git.

### Development mode

```bash
npm install
npm run tauri:dev
```

### Production package

```bash
npx tauri icon src-tauri/icons/kong.svg --output src-tauri/icons
npm run tauri:build
```

Tauri places the generated packages under `src-tauri/target/release/bundle/`. Only formats supported by the current host operating system are produced.

## 5. Project structure

- `src/`: React interface and Kong visual system.
- `src-tauri/src/`: Rust desktop application and workspace commands.
- `src-tauri/tauri.conf.json`: window, security and installer configuration.
- `src-tauri/capabilities/default.json`: desktop window permissions.
- `src-tauri/icons/kong.svg`: editable source artwork for the application icon.
- `.github/workflows/build.yml`: multi-platform packaging workflow.
- `docs/MANUAL.md`: this manual.

## 6. Opening and editing a project

1. Start Kong IDE and choose **Open project** (or press Ctrl/Cmd + O).
2. Select a project folder in the native folder picker.
3. Browse the files in Explorer. Internal folders such as `.git`, `node_modules`, `target` and `dist` are omitted from the tree. Project dotfiles such as `.gitignore` and `.env.example` remain visible.
4. Select a text file to open it in Monaco Editor.
5. Edit the file and press Ctrl/Cmd + S or use the Save button. A dot in the editor tab marks unsaved changes.
6. Use the Explorer refresh button after external file changes.
7. Use **New file** to create a file using a path relative to the project root.

The current editor opens UTF-8 text files up to 2 MB. Binary files and larger files are not supported in this milestone. Workspace commands restrict reads and writes to the folder selected by the user and reject paths that attempt to leave it.

## 7. Current implementation status

### Implemented in 0.2.0

- Tauri desktop application shell.
- Kong-branded workspace interface and source SVG icon.
- Monaco Editor with a Kong dark theme and language selection by file extension.
- Native folder picker and recursive project explorer.
- Multi-file tabs and unsaved-change indicators.
- Create text files, refresh the explorer and save with Ctrl/Cmd + S.
- Workspace file reads and writes restricted to the selected project folder.
- NSIS, DEB, RPM and DMG bundle targets.
- GitHub Actions matrix for Windows, Linux and macOS.

### Not connected yet

- Real integrated terminal process.
- OpenCode CLI/runtime, sessions, model providers and permission controls.
- Debugger and language-server protocol.
- Full Git interface and extension manager.
- Auto-update and signed release distribution.

The OpenCode panel is currently an integration placeholder, not a working agent connection.

## 8. Release process

Push a version tag to start a versioned build:

```bash
git tag v0.2.0
git push origin v0.2.0
```

The workflow builds each platform independently and uploads the installers as artifacts. Release publishing and platform signing can be configured as a later release-engineering milestone.

## 9. Troubleshooting

- **Linux build fails on system libraries:** install the Tauri 2 prerequisites for your distribution and retry.
- **No installer appears:** inspect the failing platform job in GitHub Actions; the workflow treats missing installer files as an error.
- **A file does not open:** the current editor supports UTF-8 text files up to 2 MB, not binary files.
- **A save is rejected:** confirm the file is inside the currently opened project folder.
- **macOS warns about the developer:** the current unsigned build has not been notarized. Signed distribution requires Apple Developer signing credentials and notarization.
- **OpenCode panel says not connected:** this is expected until the runtime bridge is implemented.

## 10. Roadmap

1. Connect a real integrated terminal with process lifecycle controls.
2. Integrate OpenCode with explicit execution permissions.
3. Add debugging and language-server support.
4. Add Git, extensions, settings and file watching.
5. Complete the user and developer manuals.
6. Add signed releases and update support.
