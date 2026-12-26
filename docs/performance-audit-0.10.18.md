# TermSH 0.10.18 — performance and usability audit

Scope: source review of the desktop frontend and Rust backend at `6aa0b2bff1019785920bf7fa250b91ee775601e9`. This is a static audit, not a measured benchmark or a live test of the user's machines.

| Area | Finding | Change |
| --- | --- | --- |
| RDP | Hidden sessions still copied and emitted full screen snapshots; 8 ms socket wakeups | Pause snapshot output and use slower idle polling while hidden, resume with fresh snapshot |
| VNC | JSON byte-array IPC, repeated reallocations on fragmented raw rectangles, unrestricted pointer commands and hidden framebuffer requests | Binary pull transport, bounded input queue, amortized buffer, coalesced moves, pause incremental requests |
| Hosts | Discovery repeated on menu opens; pings continued on hidden pages | 30 s cache, deduplication, explicit refresh, visibility-aware pings |
| Remote UI | Saved RDP/VNC hidden behind context menu; duplicate connections; raw English controls | Direct actions, reuse tabs, localized controls and saved reconnect |
| SSH / PTY | Listener registration raced shell startup, late connections could outlive closed tabs | Wait for registrations, dispose late listeners/sessions, disable inactive shortcut actions |
| SFTP | Out-of-order directory and server responses, potentially oversized text reads, repeated locale comparator construction | Per-pane request generation, stale connection cleanup, bounded editor read, reused collator |
| Sync | Multiple WebSocket notifications could start simultaneous pulls | Serialize automatic pulls and coalesce pending notifications |
| Application | Every pointer movement recreated idle timer; window resize sent repeated IPCs | Deadline-based idle timer and debounced window-state query |
| Updates | Tags could advertise not-yet-built packages | Published release only with bounded request timeout |

## Already present and retained

- SSH/PTY burst batching, pooled xterm instances, bounded scrollback, SFTP virtual rows and streaming transfers, lazy keep-alive pages, signed releases, encrypted credential vault and RDP certificate checking.
- RDP binary latest-frame IPC from 0.10.17, preserving remote graphics and input protocol compatibility.

## Verification and remaining limitations

CI checks frontend build/unit tests, Rust tests/clippy and RDP sidecar compilation/tests on Linux and Windows. New tests cover fragmented VNC packets and hidden/resumed updates. Real RDP/VNC interoperability and CPU/working-set/latency numbers require a running installed client and reachable servers. No measured improvement is claimed from source review alone.

Recommended before/after test: 60 seconds idle with each tab visible and hidden, type/scroll in an SSH session, list a directory with 10k entries, transfer a large file, move windows/scroll in RDP and VNC. Record TermSH, WebView and RDP sidecar process CPU, memory, UI lag and network throughput. Include Windows and Linux.

Future work: negotiated compressed VNC encodings, dirty rectangles or GPU-backed RDP presentation, optional remote resolution changes, SSH binary transport if throughput profiling justifies it, SFTP transfer concurrency and real-device Android profiling. These are not claimed as completed changes.
