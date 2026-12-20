import { useEffect, useState } from "react";
import {
  type DiscoveredSourceVm,
  type MigrationJobView,
  MigrationPhase,
  MigrationProvider,
} from "@ark/proto/ark/v1/migration_pb";
import { PluginStatus } from "@ark/proto/ark/v1/plugin_pb";
import { migrationClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";

const PIPELINE_STEPS: Array<{ num: string; label: string; phase: MigrationPhase }> = [
  { num: "01", label: "Inventory", phase: MigrationPhase.INVENTORY },
  { num: "02", label: "BaseCopy", phase: MigrationPhase.BASE_COPY },
  { num: "03", label: "DeltaSync", phase: MigrationPhase.DELTA_SYNC },
  { num: "04", label: "CutoverQuiesce", phase: MigrationPhase.CUTOVER_QUIESCE },
  { num: "05", label: "VirtIOInject", phase: MigrationPhase.VIRTIO_INJECT },
  { num: "06", label: "CutoverBoot", phase: MigrationPhase.CUTOVER_BOOT },
  { num: "07", label: "Completed", phase: MigrationPhase.COMPLETED },
];

function phaseLabel(phase: MigrationPhase): string {
  switch (phase) {
    case MigrationPhase.INVENTORY:
      return "Inventory";
    case MigrationPhase.BASE_COPY:
      return "BaseCopy";
    case MigrationPhase.DELTA_SYNC:
      return "DeltaSync";
    case MigrationPhase.CUTOVER_QUIESCE:
      return "CutoverQuiesce";
    case MigrationPhase.VIRTIO_INJECT:
      return "VirtIOInject";
    case MigrationPhase.CUTOVER_BOOT:
      return "CutoverBoot";
    case MigrationPhase.COMPLETED:
      return "Completed";
    case MigrationPhase.ROLLED_BACK:
      return "RolledBack";
    case MigrationPhase.FAILED:
      return "Failed";
    default:
      return "Unknown";
  }
}

function isTerminal(phase: MigrationPhase): boolean {
  return phase === MigrationPhase.COMPLETED || phase === MigrationPhase.ROLLED_BACK;
}

export function WarmMigrationView() {
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const tenants = useClusterStore((s) => s.tenants);
  const subnets = useClusterStore((s) => s.subnets);
  const storagePools = useClusterStore((s) => s.storagePools);
  const plugins = useClusterStore((s) => s.plugins);
  const setActiveNav = useClusterStore((s) => s.setActiveNav);

  const [provider, setProvider] = useState<MigrationProvider>(MigrationProvider.PROXMOX);
  const [endpointUrl, setEndpointUrl] = useState("https://192.168.100.11:8006");
  const [nodeName, setNodeName] = useState("epyc");
  const [useStoredSecret, setUseStoredSecret] = useState(true);
  const [tokenId, setTokenId] = useState("");
  const [tokenSecret, setTokenSecret] = useState("");
  const [tlsFingerprint, setTlsFingerprint] = useState("");
  const [allowPrivateLan, setAllowPrivateLan] = useState(true);

  const [discovered, setDiscovered] = useState<DiscoveredSourceVm[]>([]);
  const [selectedDiscovered, setSelectedDiscovered] = useState<DiscoveredSourceVm | null>(null);
  const [jobs, setJobs] = useState<MigrationJobView[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const [targetVmName, setTargetVmName] = useState("");
  const [targetTenant, setTargetTenant] = useState(activeTenant);
  const [targetSubnetId, setTargetSubnetId] = useState("");
  const [staticIp, setStaticIp] = useState("");
  const [targetPool, setTargetPool] = useState("");
  const [nbdPullUri, setNbdPullUri] = useState("");
  const [directMac, setDirectMac] = useState("");
  const [skipVirtio, setSkipVirtio] = useState(true);
  const [discoveredNeedsTokenReentry, setDiscoveredNeedsTokenReentry] = useState(false);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const plugin = plugins.find((p) => p.id === "warm-migrator");
  const isActive = plugin?.status === PluginStatus.ACTIVE;
  const isDirectNbd = provider === MigrationProvider.NBD;
  const trimmedNbdUri = nbdPullUri.trim();
  const nbdIsTlsUnsupported = trimmedNbdUri.startsWith("nbds://") || trimmedNbdUri.startsWith("nbds+unix://");
  const nbdValid = trimmedNbdUri.startsWith("nbd://") && !nbdIsTlsUnsupported;
  const multiDiskUnsupported = !isDirectNbd && Boolean(selectedDiscovered && selectedDiscovered.disks.length > 1);
  const directCredsMissing =
    !isDirectNbd && !useStoredSecret && (!tokenId.trim() || !tokenSecret.trim());
  const canStart = Boolean(
    isActive &&
      !busy &&
      targetVmName.trim() &&
      nbdValid &&
      !multiDiskUnsupported &&
      (isDirectNbd || (selectedDiscovered && !directCredsMissing))
  );

  useEffect(() => {
    setTargetTenant(activeTenant);
  }, [activeTenant]);

  useEffect(() => {
    if (!targetSubnetId && subnets.length > 0) setTargetSubnetId(subnets[0].id);
  }, [subnets, targetSubnetId]);

  useEffect(() => {
    if (!targetPool && storagePools.length > 0) {
      const def = storagePools.find((p) => p.defaultPool) ?? storagePools[0];
      setTargetPool(def.name);
    }
  }, [storagePools, targetPool]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await migrationClient.listMigrations({}, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setJobs(res.jobs);
          if (res.jobs.length > 0) setSelectedJobId((cur) => cur ?? res.jobs[0].id);
        }
      } catch {
        setJobs((prev) => prev);
      }
    })();

    void (async () => {
      while (!controller.signal.aborted) {
        try {
          for await (const msg of migrationClient.watchMigrations({}, { signal: controller.signal })) {
            if (controller.signal.aborted) break;
            if (msg.job) {
              const incoming = msg.job;
              setJobs((prev) => {
                const exists = prev.some((j) => j.id === incoming.id);
                const next = exists
                  ? prev.map((j) => (j.id === incoming.id ? incoming : j))
                  : [...prev, incoming];
                next.sort((a, b) => a.id.localeCompare(b.id));
                return next;
              });
              setSelectedJobId((cur) => cur ?? incoming.id);
            }
          }
        } catch {
          if (controller.signal.aborted) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    })();
    return () => controller.abort();
  }, []);

  const activeJob = selectedJobId
    ? (jobs.find((j) => j.id === selectedJobId) ?? null)
    : null;
  const mappingLocked = Boolean(activeJob && !selectedDiscovered);

  const handleDiscover = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await migrationClient.discoverSourceVms({
        source: {
          provider,
          endpointUrl: useStoredSecret ? "" : endpointUrl.trim(),
          nodeName: nodeName.trim(),
          useStoredPluginSecret: useStoredSecret,
          tokenId: useStoredSecret ? "" : tokenId.trim(),
          tokenSecret: useStoredSecret ? "" : tokenSecret.trim(),
          tlsFingerprintSha256: useStoredSecret ? "" : tlsFingerprint.trim(),
          allowPrivateLan,
        },
      });
      setDiscovered(res.vms);
      if (res.vms.length > 0) {
        setSelectedDiscovered(res.vms[0]);
        setTargetVmName(res.vms[0].name.toLowerCase().replace(/[^a-z0-9-]+/g, "-"));
      }
      if (!useStoredSecret) {
        setTokenSecret("");
        setDiscoveredNeedsTokenReentry(true);
      } else {
        setDiscoveredNeedsTokenReentry(false);
      }
      setFeedback({ kind: "ok", text: `Discovered ${res.vms.length} VM(s)` });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Discovery failed",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async () => {
    if (!canStart) return;
    setBusy(true);
    setFeedback(null);
    try {
      const nic = isDirectNbd ? null : selectedDiscovered?.nics[0] ?? null;
      const nicMappings = isDirectNbd
        ? targetSubnetId || staticIp.trim() || directMac.trim()
          ? [
              {
                sourceInterface: "net0",
                macAddress: directMac.trim(),
                targetSubnetId,
                staticIp: staticIp.trim(),
              },
            ]
          : []
        : nic
          ? [
              {
                sourceInterface: nic.interfaceName,
                macAddress: nic.macAddress,
                targetSubnetId,
                staticIp: staticIp.trim(),
              },
            ]
          : [];
      const res = await migrationClient.startMigration({
        tenantId: targetTenant,
        targetVmName: targetVmName.trim(),
        sourceVmId: isDirectNbd ? "" : (selectedDiscovered?.sourceVmId ?? ""),
        targetStoragePool: targetPool,
        skipVirtioInject: skipVirtio,
        nbdPullUris: [trimmedNbdUri],
        source: isDirectNbd
          ? {
              provider: MigrationProvider.NBD,
              endpointUrl: "",
              nodeName: "",
              useStoredPluginSecret: false,
              tokenId: "",
              tokenSecret: "",
              tlsFingerprintSha256: "",
              allowPrivateLan,
            }
          : {
              provider,
              endpointUrl: useStoredSecret ? "" : endpointUrl.trim(),
              nodeName: nodeName.trim() || (selectedDiscovered?.nodeName ?? ""),
              useStoredPluginSecret: useStoredSecret,
              tokenId: useStoredSecret ? "" : tokenId.trim(),
              tokenSecret: useStoredSecret ? "" : tokenSecret.trim(),
              tlsFingerprintSha256: useStoredSecret ? "" : tlsFingerprint.trim(),
              allowPrivateLan,
            },
        nicMappings,
      });
      setTokenSecret("");
      setDiscoveredNeedsTokenReentry(false);
      if (res.job) {
        const started = res.job;
        setJobs((prev) => [...prev.filter((j) => j.id !== started.id), started]);
        setSelectedJobId(started.id);
        setSelectedDiscovered(null);
      }
      setFeedback({ kind: "ok", text: "Started warm migration pipeline" });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to start migration",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCutover = async () => {
    if (!activeJob) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await migrationClient.advanceMigrationCutover({ id: activeJob.id });
      if (res.job) {
        const updated = res.job;
        setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
      }
      setFeedback({ kind: "ok", text: `Cutover completed for ${activeJob.name}` });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Cutover failed",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async () => {
    if (!activeJob) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await migrationClient.rollbackMigration({
        id: activeJob.id,
        reason: "Operator rollback from console",
      });
      if (res.job) {
        const updated = res.job;
        setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
      }
      setFeedback({ kind: "ok", text: `Rolled back migration ${activeJob.id}` });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Rollback failed",
      });
    } finally {
      setBusy(false);
    }
  };

  const totalTransferred = activeJob
    ? activeJob.disks.reduce((acc, d) => acc + d.transferredBytes, 0n)
    : 0n;
  const firstChecksum = activeJob?.disks.find((d) => d.sha256Checksum)?.sha256Checksum ?? "";
  const canRollback = Boolean(
    activeJob && activeJob.sourceVmUntouched && !isTerminal(activeJob.phase)
  );
  const canCutover = Boolean(
    activeJob && activeJob.readyForCutover && activeJob.sourceVmUntouched
  );

  return (
    <div className="flex h-full min-w-0">
      <div className="flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <div className="flex items-center justify-between border-b border-[#27272a] pb-3">
          <div>
            <h1 className="text-[16px] font-semibold text-[#fafafa]">Warm migration</h1>
            <p className="mt-0.5 text-[12px] text-[#a1a1aa]">
              Transfer a running VM into Ark with a MAC/IP fence and controlled GitOps cutover.
            </p>
          </div>
        </div>

        {!isActive ? (
          <div className="flex items-center justify-between rounded-[4px] border border-[#fbbf24]/40 bg-[#18181b] px-3 py-2.5 text-[12px] text-[#fbbf24]">
            <span>warm-migrator is not active yet. Enable it in Extension catalog.</span>
            <button
              type="button"
              onClick={() => setActiveNav("extension:catalog")}
              className="rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-[11px] text-[#fafafa]"
            >
              Open Catalog
            </button>
          </div>
        ) : null}

        {feedback ? (
          <div
            className={`rounded-[4px] border bg-[#18181b] px-3 py-2 text-[12px] ${
              feedback.kind === "err"
                ? "border-[#f43f5e] text-[#f43f5e]"
                : "border-[#38bdf8]/40 text-[#38bdf8]"
            }`}
          >
            {feedback.text}
          </div>
        ) : null}

        <div className="rounded-[4px] border border-[#27272a] bg-[#18181b]">
          <div className="flex items-center justify-between border-b border-[#27272a] px-3 py-2">
            <span className="text-[12px] font-medium text-[#fafafa]">
              {isDirectNbd ? "Direct NBD source" : "Source inventory"}
            </span>
            <div className="flex items-center gap-2">
              <select
                data-testid="mig-provider-select"
                value={provider}
                onChange={(ev) => {
                  const next = Number(ev.target.value) as MigrationProvider;
                  setProvider(next);
                  setSelectedDiscovered(null);
                  setDiscovered([]);
                  setDiscoveredNeedsTokenReentry(false);
                }}
                className="h-7 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px] text-[#fafafa]"
              >
                <option value={MigrationProvider.PROXMOX}>Proxmox VE</option>
                <option value={MigrationProvider.NBD}>Direct NBD</option>
              </select>
              {!isDirectNbd ? (
                <button
                  type="button"
                  data-testid="mig-discover-btn"
                  disabled={!isActive || busy || (!useStoredSecret && (!tokenId.trim() || !tokenSecret.trim()))}
                  onClick={() => void handleDiscover()}
                  className="rounded-[4px] bg-[#8b5cf6] px-3 py-1 text-[11px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
                >
                  Discover VMs
                </button>
              ) : null}
            </div>
          </div>
          {isDirectNbd ? (
            <div className="space-y-2 p-3 text-[11px] text-[#a1a1aa]" data-testid="mig-direct-nbd-panel">
              <p>
                Pull a disk directly from an existing TCP NBD export without hypervisor discovery. Quiesce the source guest externally before cutover.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-1.5 text-[#a1a1aa]">
                  <input
                    type="checkbox"
                    checked={allowPrivateLan}
                    onChange={(ev) => setAllowPrivateLan(ev.target.checked)}
                  />
                  Allow Private LAN
                </label>
                <input
                  type="text"
                  placeholder="MAC address (optional)"
                  value={directMac}
                  onChange={(ev) => setDirectMac(ev.target.value)}
                  className="mono-telemetry h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[#fafafa]"
                />
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2 border-b border-[#27272a] p-3 text-[11px]">
                <input
                  type="text"
                  disabled={useStoredSecret}
                  placeholder={useStoredSecret ? "Pinned by warm-migrator plugin secret" : "https://192.168.100.11:8006"}
                  value={useStoredSecret ? "" : endpointUrl}
                  onChange={(ev) => setEndpointUrl(ev.target.value)}
                  className="mono-telemetry col-span-2 h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[#fafafa] disabled:opacity-50"
                />
                <input
                  type="text"
                  placeholder="node (e.g. epyc)"
                  value={nodeName}
                  onChange={(ev) => setNodeName(ev.target.value)}
                  className="mono-telemetry h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[#fafafa]"
                />
                <label className="flex items-center gap-1.5 text-[#a1a1aa]">
                  <input
                    type="checkbox"
                    checked={useStoredSecret}
                    onChange={(ev) => {
                      setUseStoredSecret(ev.target.checked);
                      setDiscoveredNeedsTokenReentry(false);
                    }}
                  />
                  Use stored plugin secret
                </label>
                <label className="flex items-center gap-1.5 text-[#a1a1aa]">
                  <input
                    type="checkbox"
                    checked={allowPrivateLan}
                    onChange={(ev) => setAllowPrivateLan(ev.target.checked)}
                  />
                  Allow Private LAN
                </label>
                <input
                  type="text"
                  disabled={useStoredSecret}
                  placeholder={useStoredSecret ? "TLS pinned by secret" : "TLS SHA-256 fingerprint (optional)"}
                  value={useStoredSecret ? "" : tlsFingerprint}
                  onChange={(ev) => setTlsFingerprint(ev.target.value)}
                  className="mono-telemetry h-7 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[#fafafa] disabled:opacity-50"
                />
                {!useStoredSecret ? (
                  <>
                    <input
                      type="text"
                      placeholder="PVE Token ID"
                      value={tokenId}
                      onChange={(ev) => setTokenId(ev.target.value)}
                      className="mono-telemetry h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[#fafafa]"
                    />
                    <input
                      type="password"
                      autoComplete="new-password"
                      placeholder="PVE Token Secret (write-only)"
                      value={tokenSecret}
                      onChange={(ev) => {
                        setTokenSecret(ev.target.value);
                        if (ev.target.value.trim()) setDiscoveredNeedsTokenReentry(false);
                      }}
                      className="mono-telemetry col-span-2 h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[#fafafa]"
                    />
                    {discoveredNeedsTokenReentry && !tokenSecret.trim() ? (
                      <div
                        data-testid="mig-reenter-token-hint"
                        className="col-span-3 text-[11px] text-[#fbbf24]"
                      >
                        Re-enter PVE Token Secret before starting migration.
                      </div>
                    ) : null}
                  </>
                ) : null}
              </div>
              <table className="ark-table">
                <thead>
                  <tr>
                    <th scope="col">VM</th>
                    <th scope="col">State</th>
                    <th scope="col">vCPU</th>
                    <th scope="col">Memory</th>
                    <th scope="col">Disk</th>
                    <th scope="col">MAC</th>
                  </tr>
                </thead>
                <tbody>
                  {discovered.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-4 text-center text-[11px] text-[#71717a]">
                        Run Discover VMs to inspect source hypervisor inventory.
                      </td>
                    </tr>
                  ) : (
                    discovered.map((vm) => {
                      const selected = selectedDiscovered?.sourceVmId === vm.sourceVmId;
                      const diskBytes = vm.disks.reduce((acc, d) => acc + d.sizeBytes, 0n);
                      const diskGiB = Number(diskBytes / (1024n * 1024n * 1024n));
                      return (
                        <tr
                          key={`${vm.nodeName}:${vm.sourceVmId}`}
                          onClick={() => {
                            setSelectedDiscovered(vm);
                            setTargetVmName(vm.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-"));
                          }}
                          className={`cursor-pointer ${
                            selected ? "bg-[#1f1f23]" : "hover:bg-[#1f1f23]"
                          }`}
                        >
                          <td className="mono-telemetry font-medium text-[#a78bfa]">
                            {vm.name} ({vm.sourceVmId})
                          </td>
                          <td className="text-[#38bdf8]">{vm.powerState}</td>
                          <td className="mono-telemetry text-[#fafafa]">{vm.vcpu}</td>
                          <td className="mono-telemetry text-[#fafafa]">
                            {Math.round(Number(vm.memoryMib) / 1024)} GiB
                          </td>
                          <td className="mono-telemetry text-[#fafafa]">{diskGiB} GiB</td>
                          <td className="mono-telemetry text-[#a1a1aa]">
                            {vm.nics[0]?.macAddress || "—"}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </>
          )}
        </div>

        <div
          data-testid="mig-pipeline"
          className="rounded-[4px] border border-[#27272a] bg-[#18181b] p-4"
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-medium text-[#fafafa]">
                Migration pipeline
              </span>
              {jobs.map((j) => (
                <button
                  key={j.id}
                  type="button"
                  onClick={() => {
                    setSelectedJobId(j.id);
                    setSelectedDiscovered(null);
                  }}
                  className={`mono-telemetry rounded-[4px] border px-2 py-0.5 text-[10px] ${
                    activeJob?.id === j.id
                      ? "border-[#8b5cf6] bg-[#8b5cf6]/20 text-[#a78bfa]"
                      : "border-[#27272a] bg-[#09090b] text-[#a1a1aa]"
                  }`}
                >
                  {j.name}
                </button>
              ))}
            </div>
            {activeJob ? (
              <span className="rounded-[4px] border border-[#fbbf24]/30 bg-[#fbbf24]/10 px-2 py-0.5 text-[11px] text-[#fbbf24]">
                {phaseLabel(activeJob.phase)}
              </span>
            ) : null}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {PIPELINE_STEPS.map((st) => {
              const reached = activeJob
                ? activeJob.phaseHistory.includes(st.phase) || activeJob.phase === st.phase
                : false;
              const current = activeJob?.phase === st.phase;
              const barColor = current
                ? "bg-[#fbbf24]"
                : reached
                  ? "bg-[#38bdf8]"
                  : "bg-[#27272a]";
              return (
                <div key={st.num} className="space-y-1 text-center">
                  <div className={`h-1 rounded-[4px] ${barColor}`} />
                  <div className="mono-telemetry text-[10px] text-[#a1a1aa]">{st.num}</div>
                  <div
                    className={`truncate text-[10px] ${
                      current ? "font-medium text-[#fbbf24]" : reached ? "text-[#fafafa]" : "text-[#71717a]"
                    }`}
                  >
                    {st.label}
                  </div>
                </div>
              );
            })}
          </div>

          {activeJob ? (
            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#a1a1aa]">Transferred</span>
                <span className="mono-telemetry text-[#fafafa]">
                  {totalTransferred.toString()} B ({activeJob.overallProgressPct}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-[4px] bg-[#09090b]">
                <div
                  className="h-full bg-[#38bdf8]"
                  style={{ width: `${Math.min(100, activeJob.overallProgressPct)}%` }}
                />
              </div>

              {firstChecksum ? (
                <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-2">
                  <div className="text-[10px] uppercase tracking-wider text-[#71717a]">
                    Base image SHA-256
                  </div>
                  <div className="mono-telemetry mt-0.5 truncate text-[11px] text-[#fafafa]">
                    {firstChecksum}
                  </div>
                </div>
              ) : null}

              {activeJob.sourceVmUntouched ? (
                <div className="rounded-[4px] border border-[#38bdf8]/40 bg-[#09090b] px-3 py-2 text-[11px] text-[#38bdf8]">
                  Source VM remains untouched before cutover. Rollback discards staged DataVolume while source keeps running.
                </div>
              ) : (
                <div className="rounded-[4px] border border-[#a78bfa]/40 bg-[#09090b] px-3 py-2 text-[11px] text-[#a78bfa]">
                  Cutover committed. Automatic rollback is disabled to prevent split-brain.
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <span className="mono-telemetry text-[11px] text-[#a1a1aa]">
                  {activeJob.tenantId} / {activeJob.targetStoragePool} · ckpt v
                  {activeJob.checkpointVersion.toString()}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="mig-rollback-btn"
                    disabled={!canRollback || busy}
                    onClick={() => void handleRollback()}
                    className="rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-[12px] text-[#fafafa] hover:border-[#3f3f46] disabled:opacity-40"
                  >
                    Rollback
                  </button>
                  <button
                    type="button"
                    data-testid="mig-cutover-btn"
                    disabled={!canCutover || busy}
                    onClick={() => void handleCutover()}
                    className="rounded-[4px] bg-[#8b5cf6] px-3 py-1.5 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
                  >
                    Cutover
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-[12px] text-[#71717a]">
              Select a discovered VM on the left to configure mapping and start a migration job.
            </p>
          )}
        </div>
      </div>

      <aside className="flex w-[320px] shrink-0 flex-col justify-between border-l border-[#27272a] bg-[#18181b] p-4">
        <div className="space-y-3">
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#a78bfa]">
              Target mapping
            </div>
            <div className="mono-telemetry mt-1 text-[14px] font-semibold text-[#fafafa]">
              {selectedDiscovered?.name || activeJob?.name || "No VM selected"}
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] text-[#a1a1aa]">Target VM name</span>
            <input
              type="text"
              disabled={mappingLocked}
              value={mappingLocked ? activeJob?.name ?? "" : targetVmName}
              onChange={(ev) => setTargetVmName(ev.target.value)}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa] disabled:opacity-50"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-[#a1a1aa]">Tenant</span>
            <select
              disabled={mappingLocked}
              value={mappingLocked ? activeJob?.tenantId ?? "" : targetTenant}
              onChange={(ev) => setTargetTenant(ev.target.value)}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa] disabled:opacity-50"
            >
              {tenants.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-[#a1a1aa]">Subnet</span>
            <select
              disabled={mappingLocked}
              value={mappingLocked ? activeJob?.nicMappings[0]?.targetSubnetId ?? "" : targetSubnetId}
              onChange={(ev) => setTargetSubnetId(ev.target.value)}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa] disabled:opacity-50"
            >
              {subnets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name || s.id} ({s.cidrBlock})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-[#a1a1aa]">Static IPv4</span>
            <input
              type="text"
              disabled={mappingLocked}
              placeholder="10.20.1.50"
              value={mappingLocked ? activeJob?.nicMappings[0]?.staticIp ?? "" : staticIp}
              onChange={(ev) => setStaticIp(ev.target.value)}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa] disabled:opacity-50"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-[#a1a1aa]">Storage pool</span>
            <select
              disabled={mappingLocked}
              value={mappingLocked ? activeJob?.targetStoragePool ?? "" : targetPool}
              onChange={(ev) => setTargetPool(ev.target.value)}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa] disabled:opacity-50"
            >
              {storagePools.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-[#a1a1aa]">NBD Pull URI (required)</span>
            <input
              type="text"
              data-testid="mig-nbd-uri-input"
              disabled={mappingLocked}
              placeholder="nbd://192.168.100.11:10809/disk0"
              value={nbdPullUri}
              onChange={(ev) => setNbdPullUri(ev.target.value)}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px] text-[#fafafa] disabled:opacity-50"
            />
            {nbdIsTlsUnsupported ? (
              <span className="block text-[10px] text-[#f43f5e]">
                TLS NBD is not yet supported. Use plaintext NBD host:port/export.
              </span>
            ) : null}
          </label>
          {multiDiskUnsupported ? (
            <div className="rounded-[4px] border border-[#f43f5e]/50 bg-[#09090b] px-2.5 py-2 text-[11px] text-[#f43f5e]">
              Multi-disk VMs are not yet supported (max 1 disk).
            </div>
          ) : null}

          <label className="flex items-center gap-1.5 text-[11px] text-[#a1a1aa]">
            <input
              type="checkbox"
              disabled={mappingLocked}
              checked={skipVirtio}
              onChange={(ev) => setSkipVirtio(ev.target.checked)}
            />
            Skip VirtIO injection (Linux guest)
          </label>

          <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-2.5 text-[11px]">
            <div className="mb-1 text-[10px] uppercase tracking-wider text-[#71717a]">
              Preserved hardware
            </div>
            <div className="flex justify-between">
              <span className="text-[#a1a1aa]">vCPU</span>
              <span className="mono-telemetry text-[#fafafa]">
                {selectedDiscovered?.vcpu ?? activeJob?.vcpu ?? "—"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#a1a1aa]">Memory</span>
              <span className="mono-telemetry text-[#fafafa]">
                {selectedDiscovered
                  ? `${Math.round(Number(selectedDiscovered.memoryMib) / 1024)} GiB`
                  : activeJob
                    ? `${Math.round(Number(activeJob.memoryMib) / 1024)} GiB`
                    : "—"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#a1a1aa]">MAC</span>
              <span className="mono-telemetry text-[#fafafa]">
                {selectedDiscovered?.nics[0]?.macAddress ||
                  activeJob?.nicMappings[0]?.macAddress ||
                  "—"}
              </span>
            </div>
          </div>

          {mappingLocked ? (
            <div className="rounded-[4px] border border-[#8b5cf6]/40 bg-[#09090b] px-2.5 py-2 text-[11px] text-[#a78bfa]">
              Mapping locked for this transfer. Select a discovered VM to configure a new job.
            </div>
          ) : null}
        </div>

        <button
          type="button"
          data-testid="mig-start-btn"
          disabled={!canStart}
          onClick={() => void handleStart()}
          className="mt-4 w-full rounded-[4px] bg-[#8b5cf6] py-2 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
        >
          Start Migration
        </button>
      </aside>
    </div>
  );
}
