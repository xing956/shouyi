# dsh-shouyi

`dsh-shouyi` is the single local plugin mounted in the desktop DSH profile. It keeps the subject identity stable across sessions and groups the brain memory adapter, atomic hand adapter, local heartbeat, archive, active memory, autonomous life, local computer/browser/video adapters, learning, connectors, budget, console, and policy in one entry point.

## Runtime behavior

- Conversation events are appended to SQLite with WAL, FTS5, hashes, array-content normalization, and duplicate event protection.
- Full archive data is stored locally and queried on demand. It is never injected wholesale into a prompt.
- Active memory stores provenance, revisions, confidence, related terms, bounded multi-term recall, confidence decay, and reversible history.
- Identity is written when first created and updated when sessions bind.
- Low, medium, high, and extreme energy levels share the same identity, memory, and goals. They change budget limits and activity depth.
- Heartbeat and idle events can trigger one bounded autonomy tick. A paused or already active state does not create another activity.
- Desktop actions use the local `agent-desktop` executable. High-impact actions require policy permission and execution evidence.
- Browser plans use the local Playwright/CDP endpoint when available. The adapter disconnects from an external browser without closing it.
- Video observation extracts real frames and audio with ffmpeg. Subtitle text is not treated as visual evidence.
- QQ and WeChat connectors are registered independently and disabled until explicitly enabled and connected.
- The loopback console reads and updates policy, feature flags, and energy level. Its server is closed when the plugin unloads.
- Context engineering combines bounded compression, budget optimization, filesystem context, optional Vexor-compatible semantic search, cached codebase recon, and progressive skill selection. These controls reduce unrelated file reads and repeated analysis without removing reasoning.
- Context strategy follows energy level. Low power uses aggressive lossy compression and short previews. Medium power balances recall and cost. High power keeps all relevant supplied material and avoids lossy folding. Extreme power uses the largest budget and most complete recon.
- Codebase recon also reads Git history when the workspace is a repository, reporting recent commits, contributors, recently changed files, and change hotspots.
- Budget accounting keeps one shared quota while splitting gross spending into `living` and `work`. Reimbursements are recorded separately, so living net cost is visible without changing the shared quota total.
- Brain memory uses the existing `active-memory.json` and `archive.sqlite` stores for salience decay, shallow renewal or promotion, reversible trash, raw archive search, JSON backups, persona history, and append-only emotion records.
- `shouyi_hand_action` accepts one bounded action at a time and returns evidence. `shouyi_heartbeat_control` is disabled and paused by default, uses local Ollama when enabled, fails closed, and never calls hand actions directly.
- System-prompt memory injection is agent-scoped and read-only. Each assembly combines paired recent user/assistant rounds with durable active memory, previews each recent message at 200 characters, compresses each durable entry to 60 characters, gives the recent block priority inside a 1400-character budget, skips overlong rounds to find later short rounds, emits `name: shouyi:memory` using `text` and `interpolate: false`, and caches unchanged active-memory files by mtime and size. Missing prompt services leave tools available.
- Brain search defaults to active memory and supports explicit archive or all scopes with time, source, limit, and trace fields.
- Emotion ledger reconciliation treats `emotion-ledger.jsonl` as the source for derived state and reports differences against the compatibility `outcomes.json` mirror.
- Heartbeat protection includes a ten-second local request timeout, signal cooldown, daily positive-decision cap, optional quiet hours, and daily counters.
- `tools/shouyi-migration.mjs` provides read-only inventory, dry-run, timestamped backup, and hash verification without importing or deleting source data.
- `tools/conscious-migration-acceptance.mjs` runs an isolated dual-source prompt check without touching the desktop profile.

## Main tools

| Group | Tools |
|---|---|
| Brain core and legacy memory | `shouyi_brain_memory`, `shouyi_archive_append`, `shouyi_archive_search`, `shouyi_memory_put`, `shouyi_memory_recall`, `shouyi_memory_decay`, `shouyi_memory_list` |
| Hand and heartbeat | `shouyi_hand_action`, `shouyi_heartbeat_control` |
| Life and learning | `shouyi_life_choose`, `shouyi_life_finish`, `shouyi_autonomy_tick`, `shouyi_learning_record`, `shouyi_life_state` |
| Computer and browser | `shouyi_check_action`, `shouyi_desktop_execute`, `shouyi_browser_execute`, `shouyi_video_observe` |
| Context engineering | `shouyi_context_build`, `shouyi_workspace_search`, `shouyi_workspace_recon`, `shouyi_skill_select`, `shouyi_context_status` |
| Controls | `shouyi_policy`, `shouyi_set_pause`, `shouyi_feature_status`, `shouyi_feature_set`, `shouyi_energy_level`, `shouyi_console_start` |
| Budget accounting | `shouyi_budget_reserve`, `shouyi_budget_settle`, `shouyi_budget_reimburse`, `shouyi_budget_summary` |
| Connectors and health | `shouyi_connector_status`, `shouyi_connector_set`, `shouyi_identity`, `shouyi_modules`, `shouyi_health` |

## Data paths

- SQLite archive `%USERPROFILE%\\.dsh\\shouyi\\archive.sqlite`
- Active memory `%USERPROFILE%\\.dsh\\shouyi\\active-memory.json`
- Identity `%USERPROFILE%\\.dsh\\shouyi\\identity.json`
- Life and learning `%USERPROFILE%\\.dsh\\shouyi\\life.json`
- Feature switches `%USERPROFILE%\\.dsh\\shouyi\\features.json`
- Policy `%USERPROFILE%\\.dsh\\shouyi\\policy.json`

The isolated acceptance profile mounts only the base/web bundles, local Ollama route, and `dsh-shouyi`. Desktop live profile composition is verified from its current patch and runtime registry before any cutover.

## Verification

The local suite currently has 117 passing tests. It covers persistence, malformed-data repair, FTS fallback, paired recent archive rounds, dual-source prompt formatting, agent-scoped prompt wiring, isolated conscious-migration acceptance, multi-term memory recall, shared living/work budget accounting, budget persistence, desktop CLI argument mapping, browser plan validation, connector switches, console updates, autonomy, energy-specific context strategies, bounded context packs, filesystem containment, codebase recon caching and Git history, and progressive skill selection.
