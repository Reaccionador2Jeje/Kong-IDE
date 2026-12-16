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
- OpenCode agent integration (planned)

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

**Important:** OpenSandbox is open-source runtime software, not a free hosted compute provider. It must be deployed on reachable cloud infrastructure. The Worker is implemented but is not deployed or connected to the desktop UI yet. See [backend setup](backend/worker/README.md) for deployment and secrets.

## Project status

Kong IDE is in early development. Version 0.2.0 adds Monaco Editor, native project-folder selection, a recursive workspace explorer, multi-file tabs, file creation, refresh, dirty-state tracking and saving with Ctrl/Cmd + S. The integrated terminal, OpenCode runtime, debugging, Git tools and extension system remain subsequent milestones.

## License

License to be selected by the project maintainers.
