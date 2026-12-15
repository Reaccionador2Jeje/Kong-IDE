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

## Project status

Kong IDE is in early development. The first milestone establishes the branded desktop shell, source icon and cross-platform packaging pipeline. The editor, real terminal backend, OpenCode runtime integration, project management, debugging, Git tools, extension system and complete manual are subsequent milestones.

## License

License to be selected by the project maintainers.
