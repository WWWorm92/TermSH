# TermSH

Version 0.10.21

Local-first SSH and SFTP desktop client for Linux and Windows.

## Installation

Download the latest signed AppImage (Linux) or EXE (Windows) from [GitHub Releases](https://github.com/WWWorm92/TermSH/releases). Signed desktop builds support in-app updates. On Linux, place the AppImage in a writable location and make it executable.

## Features

- SSH hosts and groups, saved credentials and SSH agent authentication
- Multiple terminals, split panes, per-host terminal themes
- SFTP file management, SSH tunnels and snippets
- Embedded RDP (experimental) and VNC with keyboard/mouse control, fullscreen and automatic connection using saved per-host profiles
- CSV host import and export
- Automatic OS recognition after SSH login
- Local encrypted credential storage and signed updates

## Development

Install Bun, Rust and the Tauri 2 platform prerequisites. Run `bun install --frozen-lockfile` and `bun run tauri dev`.

Official releases are built and signed on GitHub Actions for Linux and Windows. Publication is gated on successful builds and updater manifest checks.

## License and attribution

TermSH is based on [Termimus](https://github.com/termimus/termimus-ssh) by Fadilah Riczky. The original MIT copyright and license are retained in [LICENSE](LICENSE). Legacy internal storage and executable identifiers are preserved for compatibility with existing installations.
