# Kong IDE 🍌🦍

**Code wild. Build big.**

Kong IDE is an ambitious desktop development environment with a distinctive visual identity inspired by bananas, gorillas and the jungle.

## Official desktop installers

| Platform | Package |
|---|---|
| Windows | NSIS `.exe` setup installer |
| Debian / Ubuntu | `.deb` |
| Fedora and compatible distributions | `.rpm` |
| macOS | `.dmg` |

GitHub Actions builds each package on its native operating-system runner and uploads the installers as workflow artifacts.

## Technology

- Tauri 2 + Rust
- React + TypeScript + Vite
- Kong Design System
- Cloudflare Workers API backend (`backend/worker`)
- OpenSandbox Linux execution runtime (open-source, self-hosted)
- OpenCode CLI integration

## Run locally

Requirements: Node.js 22+, Rust stable, and the platform dependencies required by Tauri 2.

```bash
npm install
npm run tauri:dev
```

## Build locally

Generate all platform icon formats from the source artwork, then build the current platform's installer:

```bash
npx tauri icon src-tauri/icons/kong.svg --output src-tauri/icons
npm run tauri:build
```

Tauri only creates the package types supported by the host operating system. The CI workflow handles Windows, Linux and macOS separately.

## Automated builds

Every push to `main` runs the packaging workflow. To publish a versioned build, push a tag such as `v0.1.0`. The workflow produces:

- `kong-ide-windows-setup`
- `kong-ide-linux-packages`
- `kong-ide-macos-dmg`

## Remote Linux backend

The initial Cloudflare Worker API lives in `backend/worker`. It connects Kong IDE to an OpenSandbox deployment for isolated Ubuntu 24.04 workspaces, persistent Bash sessions, streamed command output, status checks and cleanup.

**Important:** OpenSandbox is open-source runtime software, not a free hosted compute provider. It must be deployed on reachable cloud infrastructure. The desktop Remote Linux panel can connect to a privately deployed Worker. A public multi-user deployment is not configured. See [backend setup](backend/worker/README.md) for deployment and secrets.

## Kong IDE 0.4.0 — workspace and native terminal

The desktop now includes:

- **Native terminal:** portable-pty and xterm.js provide real pseudoterminal sessions, ANSI output, keyboard input, terminal resizing, bounded scrollback and multiple independent shells. Open the Terminal tab and select + Terminal. Ctrl/Cmd+J toggles the panel. Closing a tab terminates its shell; complete descendant-process cleanup is not guaranteed. The separate Processes tab still handles tasks, OpenCode and pdb.
- **Workbench:** command palette (Ctrl/Cmd+Shift+P), quick file navigation (Ctrl/Cmd+P), recent projects, save all (Ctrl/Cmd+Shift+S), collapsible file tree, approximate symbol outline and smart run for saved Python, JavaScript, shell and Cargo projects (F5).
- **File management:** create folders, move/rename files and directories without replacing existing targets, move entries to an in-project recycle folder, and restore through the command palette. Recycled contents reside under .kong-trash; exclude that directory from commits. The operations reject external paths and protected directories; do not use concurrent untrusted file-system mutations.
- **Source control:** status, diff, staged diff, history, branch list/switch/create, stage/unstage, commit, fast-forward pull, push and init. Git must be installed and authenticated separately; no credentials are stored by Kong.
- **OpenCode:** run a real installed OpenCode CLI agent with optional model and continuation of the last session. Its own provider setup and permission configuration apply. This is a CLI bridge, not a native OpenCode provider or permission UI.
- **Python debugger:** launch a saved script using Python's pdb, interact with breakpoints and inspect locals/stack, step, next, return and continue. Requires Python 3. Not a generic DAP client.
- **Task extensions:** load a declarative .kong/tasks.json manifest or paste JSON, review and explicitly launch commands. Example: `[{"name":"Test","program":"npm","args":["test"]}]`. These are task definitions, not VS Code extensions or an extension marketplace.
- **Project search:** case-insensitive search across visible text files (up to 500 hits) with navigation to matching lines; uses the explorer's file/depth limits.
- **Editor:** Monaco language workers, diagnostics, persisted font/minimap/wrap preferences, safer exclusive file creation and protection against common symlink escapes.
- **Remote Linux:** configure the HTTPS Worker endpoint and a private API token; create/status/execute/delete a sandbox and inspect streamed provider output. The token stays in memory. No provider is bundled or deployed by this release. Do not distribute a shared token; per-user auth and ownership isolation are still required for public use.

### Requirements and validation

Install Git, Python 3 and OpenCode separately to use their respective tools. Commands and agents execute with your local user privileges; open trusted projects only. Task manifests never execute automatically. Shell tasks can modify files; refresh and reopen affected editor tabs before saving stale buffers.

Run `npm run build` for TypeScript and Vite verification, and `cargo test --manifest-path src-tauri/Cargo.toml --lib` for native helper tests (generate Tauri icons first). The existing GitHub Actions workflow builds Windows, Linux and macOS installers. A tag is needed for a GitHub Release.

Remaining milestones: process-tree lifecycle, generic DAP/LSP, extension SDK/marketplace, native OpenCode provider and permission management, public multi-user remote authentication and actual infrastructure deployment.

## License

License to be selected by the project maintainers.


