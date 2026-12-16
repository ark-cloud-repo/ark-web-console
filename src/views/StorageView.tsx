import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Camera, Plus, Trash2, X } from "lucide-react";
import { VolumeAccessMode } from "@ark/proto/ark/v1/storage_pb";
import { OperationAction, ResourceKind, TransactionMode } from "@ark/proto/ark/v1/transaction_pb";
import { storageClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";
import {
  buildTransactionOperation,
  useTransactionStore,
} from "../store/transactionStore";
import { syncFieldAria } from "../utils/formA11y";
import {
  formatBytesGiB,
  formatTimestamp,
  volumeAccessLabel,
  volumeStatusLabel,
} from "../utils/format";

function classifyCsiBackend(driver: string): string {
  const lower = driver.toLowerCase();
  if (lower.includes("local-path") || lower.includes("hostpath")) return "Local";
  if (lower.includes("longhorn")) return "Longhorn";
  if (lower.includes("ceph") || lower.includes("rook")) return "Ceph";
  if (lower.includes("nfs")) return "NFS";
  if (
    lower.includes("iscsi") ||
    lower.includes("democratic-csi") ||
    lower.includes("san") ||
    lower.includes("fc") ||
    lower.includes("trident") ||
    lower.includes("powerstore") ||
    lower.includes("purestorage") ||
    lower.includes("synology")
  ) {
    return "iSCSI / SAN";
  }
  return driver || "CSI";
}

export function StorageView() {
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const storagePools = useClusterStore((s) => s.storagePools);
  const volumes = useClusterStore((s) => s.volumes);
  const snapshots = useClusterStore((s) => s.snapshots);
  const selectedResource = useClusterStore((s) => s.selectedResource);
  const setSelectedResource = useClusterStore((s) => s.setSelectedResource);
  const createVolumeOpen = useClusterStore((s) => s.createVolumeOpen);
  const setCreateVolumeOpen = useClusterStore((s) => s.setCreateVolumeOpen);
  const addSnapshot = useClusterStore((s) => s.addSnapshot);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);

  const txMode = useTransactionStore((s) => s.mode);
  const addToDraft = useTransactionStore((s) => s.addToDraft);
  const setCartOpen = useTransactionStore((s) => s.setCartOpen);
  const validateSingleOperation = useTransactionStore((s) => s.validateSingleOperation);
  const commitTransaction = useTransactionStore((s) => s.commitTransaction);
  const validating = useTransactionStore((s) => s.validating);
  const committing = useTransactionStore((s) => s.committing);

  const [csiAdapter, setCsiAdapter] = useState<string>("All");
  const [volName, setVolName] = useState("");
  const [poolName, setPoolName] = useState("");
  const [sizeGib, setSizeGib] = useState("100");
  const [accessMode, setAccessMode] = useState<VolumeAccessMode>(VolumeAccessMode.RWO);
  const [validationNote, setValidationNote] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const volTableId = useId();
  const snapTableId = useId();
  const drawerHeadingId = useId();
  const mountedRef = useRef(true);
  const validationSeqRef = useRef(0);
  const submitSeqRef = useRef(0);
  const actionSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      validationSeqRef.current += 1;
      submitSeqRef.current += 1;
      actionSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    validationSeqRef.current += 1;
    submitSeqRef.current += 1;
    setValidationNote(null);
  }, [createVolumeOpen, activeTenant]);

  useEffect(() => {
    actionSeqRef.current += 1;
    setActionError(null);
  }, [activeTenant]);

  const backendFilters = [
    "All",
    ...Array.from(new Set(storagePools.map((p) => classifyCsiBackend(p.csiDriver)))),
  ];

  const matchingPools =
    csiAdapter === "All"
      ? storagePools
      : storagePools.filter((pool) => classifyCsiBackend(pool.csiDriver) === csiAdapter);

  const activePoolNames = new Set(matchingPools.map((p) => p.name));
  const filteredVolumes =
    csiAdapter === "All"
      ? volumes
      : volumes.filter((v) => activePoolNames.has(v.poolName));

  useEffect(() => {
    const defaultPool = storagePools.find((p) => p.defaultPool);
    if (!poolName) {
      if (defaultPool) {
        setPoolName(defaultPool.name);
      } else if (matchingPools.length > 0) {
        setPoolName(matchingPools[0].name);
      } else if (storagePools.length > 0) {
        setPoolName(storagePools[0].name);
      }
    }
  }, [matchingPools, storagePools, poolName]);

  const buildVolumeOp = (tenantOverride?: string) =>
    buildTransactionOperation({
      action: OperationAction.CREATE,
      kind: ResourceKind.VOLUME,
      tenantId: tenantOverride ?? activeTenant,
      targetName: volName.trim() || "draft-volume",
      spec: {
        name: volName.trim(),
        pool_name:
          poolName ||
          storagePools.find((p) => p.defaultPool)?.name ||
          matchingPools[0]?.name ||
          storagePools[0]?.name ||
          "local-path",
        size_gib: Number.parseInt(sizeGib, 10) || 20,
        access_mode: accessMode === VolumeAccessMode.RWX ? "RWX" : "RWO",
      },
    });

  const handleBlurValidate = async () => {
    if (!volName.trim()) return;
    const requestTenant = activeTenant;
    const reqSeq = ++validationSeqRef.current;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      validationSeqRef.current === reqSeq &&
      useClusterStore.getState().createVolumeOpen;
    try {
      const res = await validateSingleOperation([buildVolumeOp(requestTenant)]);
      if (!isCurrent()) return;
      const failed = res.results.find((r) => !r.passed);
      if (res.valid && !failed) {
        setValidationNote({
          ok: true,
          text: `Dry-Run Passed (${res.timing?.dryRunMs ?? 11} ms)`,
        });
      } else {
        setValidationNote({
          ok: false,
          text: failed?.errorMessage ?? "Volume validation failed",
        });
      }
    } catch (err) {
      if (!isCurrent()) return;
      setValidationNote({
        ok: false,
        text: err instanceof Error ? err.message : "Validation failed",
      });
    }
  };

  const handleCreateVolume = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector<HTMLElement>(":invalid");
      if (firstInvalid) {
        syncFieldAria(firstInvalid, true, true);
        firstInvalid.focus();
      }
      return;
    }
    const requestTenant = activeTenant;
    const reqSeq = ++submitSeqRef.current;
    validationSeqRef.current += 1;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      submitSeqRef.current === reqSeq &&
      useClusterStore.getState().createVolumeOpen;
    try {
      const op = buildVolumeOp(requestTenant);
      if (txMode === TransactionMode.STAGED) {
        addToDraft(op, requestTenant);
        setVolName("");
        setValidationNote(null);
        setCreateVolumeOpen(false);
        setCartOpen(true);
        return;
      }
      const res = await commitTransaction(
        [op],
        `Create volume ${volName.trim()}`,
        { tenantId: requestTenant }
      );
      if (!isCurrent()) return;
      applyMutationReceipt(res.receipt, res.activity, requestTenant);
      await refreshAll();
      if (!isCurrent()) return;
      setVolName("");
      setValidationNote(null);
      setCreateVolumeOpen(false);
    } catch (err) {
      if (!isCurrent()) return;
      setValidationNote({
        ok: false,
        text: err instanceof Error ? err.message : "Volume creation failed",
      });
    }
  };

  const handleSnapshot = async (volumeId: string, volumeName: string) => {
    setActionError(null);
    const requestTenant = activeTenant;
    const reqSeq = ++actionSeqRef.current;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      actionSeqRef.current === reqSeq;
    try {
      const snapName = `${volumeName}-snap-${Date.now().toString(36).slice(-4)}`;
      const res = await storageClient.createSnapshot({
        tenantId: requestTenant,
        volumeId,
        name: snapName,
      });
      if (!isCurrent()) return;
      if (res.snapshot) addSnapshot(res.snapshot);
      applyMutationReceipt(res.receipt, undefined, requestTenant);
      await refreshAll();
    } catch (err) {
      if (!isCurrent()) return;
      setActionError(err instanceof Error ? err.message : "Snapshot failed");
    }
  };

  const handleDeleteVolume = async (id: string) => {
    setActionError(null);
    const requestTenant = activeTenant;
    const reqSeq = ++actionSeqRef.current;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      actionSeqRef.current === reqSeq;
    try {
      const res = await storageClient.deleteVolume({ tenantId: requestTenant, id });
      if (!isCurrent()) return;
      applyMutationReceipt(res.receipt, undefined, requestTenant);
      if (selectedResource?.kind === "volume" && selectedResource.id === id) {
        setSelectedResource(null);
      }
      await refreshAll();
    } catch (err) {
      if (!isCurrent()) return;
      setActionError(err instanceof Error ? err.message : "Delete volume failed");
    }
  };

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h1 className="text-[13px] font-semibold uppercase tracking-wider text-[#fafafa]">
            Storage — Volumes & Snapshots
          </h1>
          <div
            role="group"
            aria-label="Active CSI Adapter"
            className="flex items-center gap-1 rounded-[4px] border border-[#27272a] bg-[#18181b] p-0.5"
          >
            {backendFilters.map((adapter) => (
              <button
                key={adapter}
                type="button"
                aria-pressed={csiAdapter === adapter}
                onClick={() => setCsiAdapter(adapter)}
                className={`rounded-[4px] px-2.5 py-1 text-[11px] font-medium ${
                  csiAdapter === adapter
                    ? "bg-[#8b5cf6] text-[#fafafa]"
                    : "text-[#a1a1aa] hover:text-[#fafafa]"
                }`}
              >
                {adapter}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCreateVolumeOpen(true)}
          className="inline-flex h-7 items-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Volume</span>
        </button>
      </div>

      {actionError ? (
        <div className="rounded-[4px] border border-[#f43f5e]/50 bg-[#f43f5e]/10 px-3 py-2 text-[12px] text-[#f43f5e]">
          {actionError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {(csiAdapter === "All" ? storagePools : matchingPools).map((pool) => {
          const pct =
            pool.totalBytes > 0n
              ? Math.round((Number(pool.usedBytes) / Number(pool.totalBytes)) * 100)
              : 0;
          return (
            <div
              key={pool.name}
              className="rounded-[4px] border border-[#27272a] bg-[#18181b] p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="mono-telemetry text-[12px] font-medium text-[#fafafa]">
                    {pool.name}
                  </span>
                  {pool.defaultPool ? (
                    <span className="rounded-[4px] bg-[#8b5cf6]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#a78bfa]">
                      DEFAULT
                    </span>
                  ) : null}
                </div>
                <span className="mono-telemetry text-[10px] text-[#38bdf8]">
                  {pool.supportsRwx ? "RWX" : "RWO"}
                </span>
              </div>
              <div className="mono-telemetry mt-1 text-[11px] text-[#a1a1aa]">
                {pool.totalBytes > 0n
                  ? `${pool.csiDriver} · ${formatBytesGiB(pool.usedBytes)} / ${formatBytesGiB(pool.totalBytes)} (${pct}%)`
                  : `${pool.csiDriver} · Dynamic CSI`}
              </div>
              <div className="mt-2 h-1 w-full rounded-[4px] bg-[#09090b]">
                <div
                  className="h-full rounded-[4px] bg-[#38bdf8]"
                  style={{ width: `${Math.min(100, pct)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby={volTableId}
        className="table-region"
      >
        <div className="border-b border-[#27272a] px-3 py-2">
          <h2
            id={volTableId}
            className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
          >
            Persistent Volumes ({filteredVolumes.length})
          </h2>
        </div>
        <table className="ark-table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Pool</th>
              <th scope="col">Size</th>
              <th scope="col">Access Mode</th>
              <th scope="col">Attached To</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredVolumes.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-6 text-center text-[#71717a]">
                  No volumes found for {csiAdapter}.
                </td>
              </tr>
            ) : (
              filteredVolumes.map((vol) => {
                const status = volumeStatusLabel(vol.status);
                const selected =
                  selectedResource?.kind === "volume" && selectedResource.id === vol.id;
                return (
                  <tr
                    key={vol.id}
                    onClick={() => setSelectedResource({ kind: "volume", id: vol.id })}
                    className={`cursor-pointer ${
                      selected ? "bg-[#1f1f23]" : "hover:bg-[#1f1f23]/60"
                    }`}
                  >
                    <td className="font-medium text-[#fafafa]">{vol.name}</td>
                    <td className="mono-telemetry text-[#a1a1aa]">{vol.poolName}</td>
                    <td className="mono-telemetry text-[#fafafa]">
                      {vol.sizeGib.toString()} GiB
                    </td>
                    <td className="mono-telemetry text-[#a78bfa]">
                      {volumeAccessLabel(vol.accessMode)}
                    </td>
                    <td className="mono-telemetry text-[#38bdf8]">
                      {vol.attachedWorkloadId || "—"}
                    </td>
                    <td>
                      <span className="mono-telemetry text-[11px]" style={{ color: status.color }}>
                        {status.label}
                      </span>
                    </td>
                    <td>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          title="Create Snapshot"
                          aria-label={`Snapshot ${vol.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSnapshot(vol.id, vol.name);
                          }}
                          className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#38bdf8]"
                        >
                          <Camera className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Delete Volume"
                          aria-label={`Delete ${vol.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteVolume(vol.id);
                          }}
                          className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#f43f5e]/50 hover:text-[#f43f5e]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby={snapTableId}
        className="table-region"
      >
        <div className="border-b border-[#27272a] px-3 py-2">
          <h2
            id={snapTableId}
            className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
          >
            Volume Snapshots ({snapshots.length})
          </h2>
        </div>
        <table className="ark-table">
          <thead>
            <tr>
              <th scope="col">Snapshot Name</th>
              <th scope="col">Source Volume</th>
              <th scope="col">Restore Size</th>
              <th scope="col">Ready</th>
              <th scope="col">Created</th>
            </tr>
          </thead>
          <tbody>
            {snapshots.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-5 text-center text-[#71717a]">
                  No snapshots taken in current session.
                </td>
              </tr>
            ) : (
              snapshots.map((snap) => (
                <tr key={snap.id}>
                  <td className="mono-telemetry text-[#fafafa]">{snap.name}</td>
                  <td className="mono-telemetry text-[#a1a1aa]">{snap.volumeId}</td>
                  <td className="mono-telemetry text-[#fafafa]">
                    {snap.restoreSizeGib.toString()} GiB
                  </td>
                  <td
                    className="mono-telemetry"
                    style={{ color: snap.ready ? "#38bdf8" : "#fbbf24" }}
                  >
                    {snap.ready ? "Ready" : "Pending"}
                  </td>
                  <td className="mono-telemetry text-[#a1a1aa]">
                    {formatTimestamp(snap.createdAt)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {createVolumeOpen ? (
        <div
          data-testid="create-volume-drawer"
          role="region"
          aria-labelledby={drawerHeadingId}
          className="fixed inset-y-[36px] right-0 z-30 flex w-[420px] flex-col border-l border-[#27272a] bg-[#18181b]"
        >
          <div className="flex items-center justify-between border-b border-[#27272a] px-4 py-3">
            <h2 id={drawerHeadingId} className="text-[13px] font-semibold text-[#fafafa]">
              New Volume ({csiAdapter})
            </h2>
            <button
              type="button"
              aria-label="Close volume drawer"
              onClick={() => setCreateVolumeOpen(false)}
              className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:text-[#fafafa]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <form
            noValidate
            onSubmit={(e) => void handleCreateVolume(e)}
            className="flex flex-1 flex-col justify-between p-4"
          >
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="vol-name"
                  className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                >
                  Volume Name
                </label>
                <input
                  id="vol-name"
                  type="text"
                  required
                  aria-invalid="false"
                  placeholder="pvc-pg-data-02"
                  value={volName}
                  onChange={(e) => {
                    setVolName(e.target.value);
                    syncFieldAria(e.currentTarget, false);
                  }}
                  onBlur={(e) => {
                    syncFieldAria(e.currentTarget, true);
                    void handleBlurValidate();
                  }}
                  className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                />
              </div>

              <div>
                <label
                  htmlFor="vol-pool"
                  className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                >
                  Storage Pool
                </label>
                <select
                  id="vol-pool"
                  value={poolName}
                  onChange={(e) => setPoolName(e.target.value)}
                  className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
                >
                  {storagePools.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name} ({p.csiDriver})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="vol-size"
                    className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                  >
                    Size (GiB)
                  </label>
                  <input
                    id="vol-size"
                    type="number"
                    min={1}
                    max={65536}
                    required
                    aria-invalid="false"
                    value={sizeGib}
                    onChange={(e) => setSizeGib(e.target.value)}
                    onBlur={() => void handleBlurValidate()}
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vol-mode"
                    className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                  >
                    Access Mode
                  </label>
                  <select
                    id="vol-mode"
                    value={accessMode}
                    onChange={(e) =>
                      setAccessMode(Number(e.target.value) as VolumeAccessMode)
                    }
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
                  >
                    <option value={VolumeAccessMode.RWO}>RWO (ReadWriteOnce)</option>
                    <option value={VolumeAccessMode.RWX}>RWX (ReadWriteMany)</option>
                  </select>
                </div>
              </div>

              <div
                data-testid="volume-validation-banner"
                className="min-h-[38px] rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 py-2 text-[12px]"
              >
                {validating ? (
                  <span className="mono-telemetry text-[#fbbf24]">Validating...</span>
                ) : validationNote ? (
                  <span
                    className="mono-telemetry"
                    style={{ color: validationNote.ok ? "#38bdf8" : "#f43f5e" }}
                  >
                    {validationNote.text}
                  </span>
                ) : (
                  <span className="text-[#71717a]">
                    Blur field to run CSI capacity validation.
                  </span>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#27272a] pt-3">
              <button
                type="button"
                onClick={() => setCreateVolumeOpen(false)}
                className="h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 text-[12px] text-[#a1a1aa]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={committing}
                className="h-8 rounded-[4px] bg-[#8b5cf6] px-3.5 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa]"
              >
                {txMode === TransactionMode.STAGED
                  ? "Stage to Draft Cart"
                  : committing
                    ? "Committing..."
                    : "Create Volume"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
