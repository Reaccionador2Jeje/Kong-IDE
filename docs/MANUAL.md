# Kong IDE — Manual

**Code wild. Build big.** 🍌🦍

## 1. About Kong IDE

Kong IDE is a desktop development environment built with Tauri, Rust, React and TypeScript. Its visual identity takes inspiration from bananas, gorillas and tropical jungle imagery.

The project is in early development. This manual distinguishes implemented foundations from planned capabilities so that users are not led to expect unfinished integrations to work.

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
- `src-tauri/src/`: Rust desktop application entry points.
- `src-tauri/tauri.conf.json`: window, security and installer configuration.
- `src-tauri/icons/kong.svg`: editable source artwork for the application icon.
- `.github/workflows/build.yml`: multi-platform packaging workflow.
- `docs/MANUAL.md`: this manual.

## 6. Current implementation status

### Available foundation

- Tauri desktop application shell.
- Kong-branded workspace interface.
- Source SVG icon.
- NSIS, DEB, RPM and DMG bundle targets.
- GitHub Actions matrix for Windows, Linux and macOS.

### Not connected yet

- Full code editor and language services.
- Real integrated terminal process.
- OpenCode CLI/runtime, sessions and permission controls.
- Project open/save and workspace management.
- Debugger, Git interface and extension manager.
- Auto-update and signed release distribution.

The OpenCode panel in the current interface is an integration placeholder, not a working agent connection.

## 7. Release process

Push a version tag to start a versioned build:

```bash
git tag v0.1.0
git push origin v0.1.0
```

The workflow builds each platform independently and uploads the installers as artifacts. Release publishing and platform signing can be configured as a later release-engineering milestone.

## 8. Troubleshooting

- **Linux build fails on system libraries:** install the Tauri 2 prerequisites for your distribution and retry.
- **No installer appears:** inspect the failing platform job in GitHub Actions; the workflow treats missing installer files as an error.
- **macOS warns about the developer:** the current unsigned build has not been notarized. Signed distribution requires Apple Developer signing credentials and notarization.
- **OpenCode panel says not connected:** this is expected until the runtime bridge is implemented.

## 9. Roadmap

1. Stabilize the desktop shell and installer pipeline.
2. Implement project/workspace management and a real editor.
3. Connect the integrated terminal.
4. Integrate OpenCode with explicit execution permissions.
5. Add debugging, Git, extensions and settings.
6. Complete the user and developer manuals.
7. Add signed releases and update support.
