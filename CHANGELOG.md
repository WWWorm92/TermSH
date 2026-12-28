# Changelog

All notable changes to Termimus (desktop app and self-hosted sync server) are
documented in this file. Full release notes, including contributor credits,
are on [GitHub Releases](https://github.com/termimus/termimus-ssh/releases).

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.10.25] - 2026-12-28

- Fix Windows release build by installing Strawberry Perl for vendored OpenSSL.
- RDP TLS transport and SSH-style connection progress improvements from 0.10.24.

## [0.10.24] - 2026-12-28

- RDP: OpenSSL TLS 1.2/1.3 transport with additional cipher suites, fresh TLS 1.2 retry, certificate verification before authentication, and TLS regression tests.
- RDP: shared SSH-style connection progress screen, connection logs and saved-login reconnect actions.

## [0.10.23] - 2026-12-28

- Improve RDP TLS 1.2 interoperability and explicit handshake completion while retaining certificate verification and NLA.

## [0.10.22] - 2026-12-26

- Android RDP and VNC: pinch-to-zoom up to 5×, two-finger panning, zoom controls and accurate remote pointer coordinates.
- Direct-touch mouse interaction: tap for left click, long press for right click, finger movement for cursor motion, explicit drag mode and local cursor feedback.
- Fullscreen remote desktops switch to sensor landscape on Android and restore the previous orientation on exit; preserve the WebView through rotation.

## [0.10.21] - 2026-12-26

- Android ARM64 signed release channel restored from the main branch; RDP runs natively in-process with bounded frame rate and resolution, VNC uses the existing binary transport.
- Touch long-press host menus, soft keyboard, pointer button selection, scrolling and special keys for remote desktops.
- VNC CopyRect reduces network transfers for window movement and scrolling. Android native installer, storage bridge and mobile navigation preserved.

## [0.10.20] - 2026-12-26

### Changed

- **Simpler host menus** — remove the options buttons from host cards and rows, and remove service status badges. Show remote desktop actions only after the RDP or VNC protocol is detected on the corresponding port; keep the other host actions available immediately.

## [0.10.19] - 2026-12-26

### Changed

- Keep host cards and list rows uncluttered: RDP and VNC actions are available from the host context menu, without extra quick-action buttons. Saved profiles, connection reuse and performance fixes are unchanged.

## [0.10.18] - 2026-12-26

### Added

- One-click RDP/VNC buttons on configured hosts; reuse existing remote tabs, reconnect using saved credentials, and improved localized remote controls.

### Fixed

- **Remote desktop performance** — binary VNC reads with backpressure, efficient fragmented packet buffering and coalesced mouse movement. Pause hidden VNC updates and RDP snapshots.
- **Terminal and SFTP reliability** — register listeners before connecting, clean up late sessions, reject stale directory responses, bound inline editor reads and improve large-directory sorting.
- **Background activity** — stop host pings and terminal shortcuts on hidden pages, cache endpoint discovery, coalesce sync notifications, debounce window resizing and reduce idle timer churn.
- **Updates** — advertise only published releases, not tags that may still be building.

## [0.10.17] - 2026-12-26

### Fixed

- **RDP responsiveness** — transfer desktop frames as binary data, limit snapshot frequency, discard outdated snapshots, and prioritize input independently of rendering. Hidden remote desktops no longer consume UI rendering time.

## [0.10.16] - 2026-12-26

### Added

- RDP keyboard, mouse, scroll wheel and Ctrl+Alt+Del input, with key release on focus loss.
- Fullscreen embedded RDP and VNC desktops (Ctrl+Alt+Enter or toolbar button).
- Automatically connect using saved remote desktop credentials; show the login form only when needed. Certificate verification is unchanged.
- Preserve the remote desktop aspect ratio and map pointer coordinates correctly when scaled.

## [0.10.15] - 2026-12-26

### Added

- **Saved remote desktop profiles** — configure separate RDP and VNC ports and credentials in collapsible host editor sections. Passwords are stored in the encrypted vault and reused when connecting to the configured endpoint.

### Fixed

- **RDP compatibility** — add graphics-channel negotiation for newer GNOME Remote Desktop servers, report the failed connection stage, and keep the RDP worker window hidden on Windows.

RDP remains experimental and view-only; live interoperability against individual servers still needs validation.

## Inherited upstream development notes

### Added

- **Russian interface** — choose Русский in Settings → General to use Termimus
  in Russian. The Quick Connect dialog, update notice and lock screen are now
  translated in every language too. (#97)

- **Nested host groups** — groups can now contain subgroups, to any depth.
  Create one with New Group from inside a group or with New Subgroup from a
  group's context menu, and move a group by choosing its Parent Group in
  Edit Group. A breadcrumb shows where you are, host counts include
  subgroups, and searching inside a group also finds hosts in its subgroups.
  (#95, part of #87)

- **Changed host key prompt** — when a server presents a different host key
  than the one you trusted, Termimus now shows both fingerprints and lets you
  trust the new key right away, instead of only an error that sent you to
  Known Hosts. The connection is still refused until you choose; press Retry
  after trusting the new key. (#100)

### Changed

- **Deleting a group** now moves its hosts and subgroups up to the parent
  group instead of to Ungrouped.
- **Smarter keyword highlighting** — timestamps and code like `std::vec` are
  no longer mistaken for IP addresses, plural and past forms ("errors",
  "failed") are recognized, and Cisco-style MAC addresses (`001a.2b3c.4d5e`)
  are highlighted. Highlighting keeps up with continuous output and stays
  aligned on wrapped lines and wide characters. Text a program already
  colored is left as is, and full-screen apps like vim and htop are not
  highlighted (both configurable in Settings → Terminal & Theme). A rule that
  repeatedly takes too long is paused instead of slowing the app, and
  Settings marks it with a Resume button; Settings also says when
  highlighting cannot run at all. (#93)

### Fixed

- **macOS: connections to local network hosts** — Termimus now asks for the
  macOS Local Network permission, so SSH, SFTP and tunnels to LAN hosts no
  longer fail with "No route to host" (error 65) when the app is opened from
  Finder or the Dock. If the permission is denied, the error now explains
  where to allow it. (#80, part of #71)
- **High CPU usage while idle** — the pulsing "vault unlocked" and update
  indicators in the sidebar kept the app redrawing continuously, even with
  nothing open. They are now static. (#88)
- **Prompts with emoji** — the terminal now uses the same character widths as
  remote shells, so prompts containing emoji such as ⚡ (zsh's agnoster theme
  as root) no longer shift the cursor or garble line editing. (#90)
- **IP highlighting** — clock times like `14:41:16` are no longer highlighted
  as IPv6 addresses. (#89)
- **Quick Connect to unsaved hosts** — typing an address such as
  `user@203.0.113.10` or `[2001:db8::1]:2222` in Quick Connect now connects
  instead of failing with "Host not found". Termimus uses your SSH agent if
  one is running and otherwise asks for the password. (#99, closes #94)

### Security

- **Dependency updates** — updated the SSH library and its RSA
  implementation to fix a timing side channel that could leak RSA private
  key material (Marvin Attack), and updated a cookie library used by the app
  framework.

## [0.10.0] - 2026-11-26

### Added

- **SSH agent authentication** — hosts can authenticate with a key held by
  the local SSH agent (`SSH_AUTH_SOCK` on Unix, the OpenSSH agent pipe on
  Windows) instead of a stored password or imported private key. This makes
  Bitwarden Desktop SSH keys work without copying private keys into
  Termimus. Agent errors name the agent endpoint, so a wrong or empty agent
  is easy to spot. (#78)
- **Windows Hello unlock** — the vault can be unlocked with fingerprint,
  face, or PIN on Windows. Previously biometric unlock was macOS-only
  (Touch ID). (#79)
- **Copilot follow-up questions** — a "Follow up" action on Copilot answers
  sends the next question with that answer as context, so questions like
  "and without sudo?" work. Only the earlier prompt and answer are sent,
  never the earlier terminal output. (#83)
- **Terminal-set (OSC) titles** — the title a program sets is shown next to
  the host label in the pane header and in the tab tooltip. A new toggle in
  Settings → Terminal ("Use terminal-set title as tab name", off by default)
  shows it on the tab instead of the host name. (#69)
- **Select to copy, right-click to paste** — a new toggle in Settings →
  Terminal (off by default) copies selected text automatically and pastes
  on right-click. (#58)
- **Keychain key generation** — generate Ed25519, RSA, or ECDSA P-256 key
  pairs from the credential modal. Key cards show key type and fingerprint,
  and identity cards get a "Copy username" action. (#52)
- **Snippet tag filter** — filter snippets by tag, with per-tag counts. (#53)
- **Error boundaries** — a crash in one view now shows a recoverable error
  screen instead of blanking the whole window. (#47)

### Changed

- **Copilot history is per host** — each saved host keeps its own history,
  and a running request on one host no longer blocks others. Explain answers
  render as Markdown with selectable text and Copy / Insert / Run buttons
  per code block; Run goes through the same risk confirmation as generated
  commands. (#81)
- **Keychain, Snippets, Tunnels, and Workspaces pages** share one header,
  search, and card layout. Tunnels can be searched by name, host, or port;
  workspace cards show per-pane online status and missing hosts. (#50, #52,
  #53, #54)
- **Safer deletes** — deleting a credential or host warns when hosts or
  workspace presets still use it. (#47, #52)

### Fixed

- **Old SSH servers** — routers, switches, and Dropbear/vendor servers that
  only offer older key exchange, AES-CBC, or SHA-1 MACs no longer fail with
  "No common Kex algorithm". Modern servers negotiate exactly as before.
  (#74, closes #32)
- **Tunnels: Stop** now closes active forwarded connections, not just the
  listener. (#75, closes #60)
- **Tunnels: half-close** — a target that sends a reply and half-closes the
  connection now still receives the client's follow-up data. (#76,
  closes #61)
- **Tunnels: busy state** — starting or stopping one tunnel no longer shows
  a spinner on the wrong card; tunnels whose host was deleted can't be
  started. (#54)
- **Live sync** — bursts of sync events from the relay no longer get
  silently dropped. Older self-hosted relays keep working. (#77, closes #63)
- **Vault import and sync** — credentials from a backup or sync bundle of a
  different vault are skipped instead of imported as unreadable data. A
  device with an outdated vault stops pushing and offers to restore from the
  server copy. (#66, #73, closes #62)
- **Backup "Replace All" import** is now all-or-nothing: a failed import
  leaves existing data untouched, and a safety snapshot is always written
  first. (#65, closes #59)
- **Workspaces** — launching a preset no longer mounts one session in two
  panes, saving a split no longer substitutes the wrong host for local or
  deleted panes, and presets with unsupported layouts are skipped on import.
  (#46, #48)
- **Connection progress overlay** is usable in small split panes, and its
  Close button only closes that pane's session. (#49)

## [0.9.0] - 2026-11-12

- **AI Terminal Copilot (bring your own key)** — OpenAI-compatible,
  Anthropic, or local Ollama providers; natural language → shell command
  (`Alt+I` / `⌘I` or inline `# prompt`) and error explanations. Commands are
  never auto-executed and secrets are redacted. (#38, #43)
- **Keyboard-interactive 2FA** for terminal, SFTP, and tunnels. (#40,
  closes #39)
- **Remote (`-R`) and dynamic SOCKS5 (`-D`) port forwarding**, with a new
  tunnel setup flow. (#34, #44, closes #31)
- **Cloud-to-cloud SFTP transfers** between two saved hosts. (#36)
- **Simplified Chinese (`zh`)** UI language. (#35, closes #25)
- **Security** — russh 0.50 → 0.65 (22 advisories, including pre-auth DoS)
  and other dependency updates; terminal and SFTP sessions reject
  server-opened forwarded channels. (#41, #44)

[Full release notes](https://github.com/termimus/termimus-ssh/releases/tag/v0.9.0)

## [0.8.0] - 2026-10-31

- **Internationalization** — full English and Bahasa Indonesia UI, with a
  language switcher in Settings → General. (#28)
- **App lock screen** — lock the app from the header padlock. (#21, #26)
- **Offline Nerd Font / Powerline symbols** for p10k, starship, and similar
  prompts. (#27, #29)
- **SFTP polish** — searchable host select, duplicate-file conflict dialog,
  and byte-based transfer progress. (#22)
- **Split and duplicate for local terminal sessions**. (#30)
- **Security hardening** — SFTP download path traversal protection, TOFU
  fails closed, sync secrets in the OS keyring, strict CSP, local shells
  limited to `/etc/shells`, and the sync server requires an auth token by
  default. (#24)
- Closing a tab aborts its in-flight SSH connect and cleans up jump hosts.
  (#20)

[Full release notes](https://github.com/termimus/termimus-ssh/releases/tag/v0.8.0)

## [0.7.0] - 2026-10-09

- **SFTP multi-select and recursive bulk transfers**, inline filter, and
  virtualized lists for very large directories. (#19)
- **SSH keepalives** at TCP and protocol level, so idle sessions and tunnels
  behind NAT or firewalls no longer freeze or drop. (#18)
- **Persistent Home tab** (`Alt+H`) and distraction-free terminal layout.
- Instant tab switching — terminal tabs stay mounted in the background.

[Full release notes](https://github.com/termimus/termimus-ssh/releases/tag/v0.7.0)

## [0.6.2] - 2026-10-02

- Fixed dropdowns being clipped inside scrollable lists.
- Fixed the sync Server URL field making `http://` impossible to type.

[Full release notes](https://github.com/termimus/termimus-ssh/releases/tag/v0.6.2)

## [0.6.1] - 2026-10-02

- Fixed sync to plain-HTTP relays (e.g. LAN IPs) failing with
  `TypeError: Load failed` on Linux; relay requests now go through the Rust
  backend.
- Sync status badge shows accurate states (Ready, Syncing, Connected,
  Connection error) and checks the relay when the tab opens.

[Full release notes](https://github.com/termimus/termimus-ssh/releases/tag/v0.6.1)

## [0.6.0] - 2026-10-02

- **Local terminal (PTY)** — run local shells alongside SSH sessions, with
  split panes, broadcast, and snippets. (#13)
- **Touch ID vault unlock** on macOS. (#11)
- **Terminal themes**, font controls, and keyword highlighting; fonts are
  bundled offline. (#5)
- **Workspace presets stored in SQLite**, included in backups and sync. (#4)
- Vault usability: cancellable unlock prompt, silent manual lock, and an
  unlock prompt when connecting while locked. (#14)
- Sync: last-write-wins for folders and debounced auto-push. (#7)
- macOS fullscreen and `F11` / `Cmd+Ctrl+F` shortcuts. (#9)

[Full release notes](https://github.com/termimus/termimus-ssh/releases/tag/v0.6.0)

## Pre-releases (0.1.0 – 0.5.1)

Early development builds, summarized. See
[GitHub Releases](https://github.com/termimus/termimus-ssh/releases) for
details.

- **0.5.1** (2026-09-30) — SSH ProxyJump / bastion hosts, terminal search
  (`Ctrl+F`), redesigned tab bar with middle-click close, compact host list
  view, duplicate host, Linux distro auto-detection, throttled background
  ping.
- **0.4.7** (2026-09-30) — lower typing latency (`TCP_NODELAY`, zero-delay
  echo with burst coalescing).
- **0.4.6** (2026-09-30) — fixed splitting a new session into an existing
  split layout; workspace name shown on the tab.
- **0.4.5** (2026-09-30) — fixed pasting from other apps on Linux;
  responsive header tab row.
- **0.4.4** (2026-09-29) — fewer terminal re-renders, batched SSH output,
  fixed pane-switch flash.
- **0.4.3** (2026-09-28) — update checker, redesigned connection progress
  overlay, SSH connect reliability fixes.
- **0.4.2** (2026-09-28) — snippet sidebar and sync, terminal shortcuts,
  context menus across the app.
- **0.3.0** (2026-09-28) — self-hosted sync overhaul: restore from sync,
  deletion sync, live sync heartbeat, enforced E2EE, atomic master password
  change.
- **0.2.1** (2026-09-24) — multi-server workspaces with split layout
  presets, input broadcast, tab reordering.
- **0.1.0 / 0.1.1** (2026-09-23) — initial release: SSH terminal, SFTP,
  encrypted keychain, port forwarding, snippets, optional self-hosted sync.

[Unreleased]: https://github.com/WWWorm92/TermSH/compare/v0.10.20...HEAD
[0.10.20]: https://github.com/WWWorm92/TermSH/compare/v0.10.19...v0.10.20
[0.10.19]: https://github.com/WWWorm92/TermSH/compare/v0.10.18...v0.10.19
[0.10.18]: https://github.com/WWWorm92/TermSH/compare/v0.10.17...v0.10.18
[0.10.17]: https://github.com/WWWorm92/TermSH/compare/v0.10.16...v0.10.17
[0.10.16]: https://github.com/WWWorm92/TermSH/compare/v0.10.15...v0.10.16
[0.10.15]: https://github.com/WWWorm92/TermSH/compare/v0.10.14...v0.10.15
[0.10.0]: https://github.com/termimus/termimus-ssh/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/termimus/termimus-ssh/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/termimus/termimus-ssh/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/termimus/termimus-ssh/compare/v0.6.2...v0.7.0
[0.6.2]: https://github.com/termimus/termimus-ssh/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/termimus/termimus-ssh/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/termimus/termimus-ssh/compare/v0.5.1...v0.6.0
