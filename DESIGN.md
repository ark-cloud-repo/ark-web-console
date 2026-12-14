# Ark Web Console — Design System (`Zero-Green Electric Violet`)

## 1. Color Tokens (Strictly Zero-Green)
Green hues (`#00ff00`, `#10b981`, `#22c55e`, `#16a34a`, `#4ade80`, Tailwind `green-*` / `emerald-*` / `teal-*` / `lime-*`) are strictly banned across all surfaces, badges, flow canvases, and SVG states.

| Role | Token | Hex / Value | Usage |
| --- | --- | --- | --- |
| Primary Background | `--bg-canvas` | `#09090b` | Root canvas, flow backdrop, input wells |
| Surface Panel | `--bg-surface` | `#18181b` | Sidebar, header (`36px`), inspector, cards |
| Elevated Surface | `--bg-elevated` | `#1f1f23` | Active nav rows, modal headers, hover rows |
| Border Subtle | `--border-subtle` | `#27272a` | 1px flat hairlines (no shadows) |
| Border Strong | `--border-strong` | `#3f3f46` | Active control edges, focus rings |
| Text Primary | `--text-primary` | `#fafafa` | Headings, primary telemetry, labels |
| Text Secondary | `--text-secondary` | `#a1a1aa` | Field labels, table column headers |
| Text Muted | `--text-muted` | `#71717a` | Placeholder copy, secondary metadata |
| Primary Brand Accent | `--accent-primary` | `#8b5cf6` | Primary CTAs, active tabs, staged mode pill, selection |
| Hover Brand Accent | `--accent-hover` | `#a78bfa` | Revision IDs, VLAN/subnet metadata, active icons |
| Healthy / Allow / Applied | `--status-running` | `#38bdf8` | `Running`, `Synced`, `ALLOW` packet trace, `Dry-Run Passed` |
| Pending / Reconciling | `--status-reconciling` | `#fbbf24` | `Reconciling`, `Provisioning`, `MODIFIED_SINCE` diff badge |
| AI / Ghost / Migrating | `--status-migrating` | `#e879f9` | `Jev` AI Ghost Blueprint dashed rings (`dashed #e879f9`) |
| Destructive / Drop / Stale | `--status-failed` | `#f43f5e` | `DROP`, `DELETED_SINCE`, `IP_CONFLICT`, `RESOURCE_STALE` |

## 2. Geometry & Typography
- **Corner Radius:** `4px` (`rounded-[4px]`) consistently across buttons, cards, badges, and flow nodes.
- **Depth Model:** Flat Obsidian (`box-shadow: none`) separated solely by `1px solid #27272a` borders.
- **Fonts:** `"Inter"` sans-serif for UI copy; `"JetBrains Mono"` (`tabular-nums` via `.mono-telemetry`) for all IPs, CIDRs, revision hashes, latencies, and resource metrics.

## 3. Phase 5 Interaction Patterns
1. **Staged Draft Cart (`P5-2`):** Global header switch between `IMMEDIATE` and `STAGED` (`TransactionMode.STAGED`). Staged mutations enqueue into `DraftCartDrawer` with topological dependency ordering (`executionOrderIds`), pre-commit dry-run validation (`TransactionService.ValidateTransaction` with `ghost_draft_id` revalidation support), and optimistic Git head locking (`expectedHeadRevisionId`).
2. **Spatial Patch-Bay & `ovn-trace` (`P5-3`):** Interactive `@xyflow/react` topology graph inside `NetworksView` backed by ConnectRPC server streaming (`NetworkService.WatchTopology`). Supports per-NIC handles (`nic:<nic_name>`) for drag-and-drop rewiring and an explicit NIC selector (`PatchBayService.RewireWorkloadNic` with optimistic `expectedResourceRevisionId` + `partialNicRewire`, staging only when `validation.valid`), plus packet hop simulation (`NetworkDiagnosticsService.TracePacket`) highlighting `ALLOW` paths in Cyan `#38bdf8` and `DROP` hops in Rose `#f43f5e`.
3. **Visual Time-Machine & Cherry-Pick Restore (`P5-4`):** Horizontal revision scrubber inside `AuditHistoryModal` (`ActivityService.GetRevisionSnapshot`). Displays `UNCHANGED` (`#38bdf8`), `MODIFIED_SINCE` (`#fbbf24`), and `DELETED_SINCE` (`#f43f5e`) cards with single-resource `Preview Restore` (`TimeMachineService.SimulateCherryPickRestore`) and `Restore Resource Only` (`TimeMachineService.ExecuteCherryPickRestore`). Raw Git/YAML terminology is strictly hidden from the UI.
4. **`Jev` `Cmd+K` Ghost Blueprint Compiler (`P5-5`):** Mode toggle inside `QuickJumperModal` invoking `IntentService.CompileIntent` (Gemini Decision Engine or EN/KO deterministic fallback). Outputs render as dashed `#e879f9` Ghost Blueprint previews with a mandatory double safety lock (`stagedOnly: true`, `autoCommit: false`, server-issued `ghostDraftId` + explicit operator confirmation checkbox inside `DraftCartDrawer`).

## 4. E2E Toolchain Version Matrix
- `e2e`: `0.25.0`
- `@e2e-dev/core`: `0.25.0`
- `@e2e-dev/web`: `0.17.0`
- Rationale: upstream `@e2e-dev/web` is published on an independent `0.17.x` semver line and `e2e@0.25.0`'s own `package.json` explicitly pairs `e2e: 0.25.0` / `@e2e-dev/core: 0.25.0` with `@e2e-dev/web: 0.17.0`; all three are pinned exact without `^`.
