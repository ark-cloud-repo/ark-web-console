import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import {
  OperationAction,
  ResourceKind,
  TransactionMode,
} from "@ark/proto/ark/v1/transaction_pb";
import { useClusterStore } from "../store/clusterStore";
import {
  buildTransactionOperation,
  useTransactionStore,
} from "../store/transactionStore";
import { setServerFieldError, syncFieldAria } from "../utils/formA11y";

const DEFAULT_VM_IMAGE = "quay.io/kubevirt/cirros-container-disk-demo:latest";
const DEFAULT_POD_IMAGE = "nginx:1.27-alpine";
const SYSTEM_SUBNET_NAMES = new Set(["join", "ovn-default"]);

function pickDefaultSubnetId(
  subnets: { id: string; name: string; synced?: boolean }[]
): string {
  const readyTenant = subnets.find(
    (s) => !SYSTEM_SUBNET_NAMES.has(s.name) && s.synced !== false
  );
  if (readyTenant) return readyTenant.id;
  const readyOvnDefault = subnets.find(
    (s) => s.name === "ovn-default" && s.synced !== false
  );
  if (readyOvnDefault) return readyOvnDefault.id;
  const anyReady = subnets.find((s) => s.synced !== false);
  if (anyReady) return anyReady.id;
  return subnets[0]?.id ?? "";
}

export function CreateWorkloadDrawer() {
  const open = useClusterStore((s) => s.createWorkloadOpen);
  const setOpen = useClusterStore((s) => s.setCreateWorkloadOpen);
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const subnets = useClusterStore((s) => s.subnets);
  const nodes = useClusterStore((s) => s.nodes);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);

  const mode = useTransactionStore((s) => s.mode);
  const addToDraft = useTransactionStore((s) => s.addToDraft);
  const setCartOpen = useTransactionStore((s) => s.setCartOpen);
  const validateSingleOperation = useTransactionStore((s) => s.validateSingleOperation);
  const commitTransaction = useTransactionStore((s) => s.commitTransaction);
  const validating = useTransactionStore((s) => s.validating);
  const committing = useTransactionStore((s) => s.committing);

  const headingId = useId();
  const [kind, setKind] = useState<ResourceKind>(ResourceKind.VIRTUAL_MACHINE);
  const [name, setName] = useState("");
  const [subnetId, setSubnetId] = useState("");
  const [staticIp, setStaticIp] = useState("");
  const [targetNode, setTargetNode] = useState("");
  const [vcpu, setVcpu] = useState("2");
  const [ramGib, setRamGib] = useState("2");
  const [imageRef, setImageRef] = useState(DEFAULT_VM_IMAGE);

  const [validationStatus, setValidationStatus] = useState<{
    state: "idle" | "passed" | "failed";
    message: string;
    field?: string;
    timingText?: string;
  }>({ state: "idle", message: "" });
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [subnetInitialized, setSubnetInitialized] = useState(false);
  const [subnetManual, setSubnetManual] = useState(false);

  const nameRef = useRef<HTMLInputElement>(null);
  const subnetRef = useRef<HTMLSelectElement>(null);
  const ipRef = useRef<HTMLInputElement>(null);
  const vcpuRef = useRef<HTMLInputElement>(null);
  const ramRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);
  const validationSeqRef = useRef(0);
  const submitSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      validationSeqRef.current += 1;
      submitSeqRef.current += 1;
    };
  }, []);

  const tenantSubnets = subnets.filter(
    (s) =>
      !s.tenantId ||
      s.tenantId === activeTenant ||
      SYSTEM_SUBNET_NAMES.has(s.name)
  );

  useEffect(() => {
    validationSeqRef.current += 1;
    submitSeqRef.current += 1;
    setSubnetId("");
    setSubnetInitialized(false);
    setSubnetManual(false);
    setValidationStatus({ state: "idle", message: "" });
    setSubmitError(null);
    setServerFieldError(ipRef.current, false);
    setServerFieldError(nameRef.current, false);
    setServerFieldError(subnetRef.current, false);
  }, [open, activeTenant]);

  useEffect(() => {
    if (!open || subnetInitialized || subnetManual || tenantSubnets.length === 0) {
      return;
    }
    setSubnetId(pickDefaultSubnetId(tenantSubnets));
    setSubnetInitialized(true);
  }, [open, tenantSubnets, subnetInitialized, subnetManual]);

  if (!open) return null;

  const selectedDrawerSubnet = tenantSubnets.find((s) => s.id === subnetId);
  const isSubnetUnavailable = subnetId !== "" && !selectedDrawerSubnet;
  const isSubnetInvalid = !selectedDrawerSubnet || selectedDrawerSubnet.synced === false;

  const buildOp = (tenantOverride?: string) => {
    const targetTenant = tenantOverride ?? activeTenant;
    const selectedSubnet = subnets.find((s) => s.id === subnetId);
    const vcpuNum = Number.parseInt(vcpu, 10) || 1;
    const memoryMib = (Number.parseInt(ramGib, 10) || 1) * 1024;
    const trimmedNode = targetNode.trim();
    return buildTransactionOperation({
      action: OperationAction.CREATE,
      kind,
      tenantId: targetTenant,
      targetName: name.trim() || "draft-workload",
      spec: {
        name: name.trim(),
        kind: kind === ResourceKind.VIRTUAL_MACHINE ? "vm" : "pod",
        ...(trimmedNode ? { node_name: trimmedNode } : {}),
        vcpu: vcpuNum,
        memory_mib: memoryMib,
        image_ref: imageRef.trim(),
        nics: [
          {
            nic_name: "eth0",
            subnet_id: subnetId,
            ip_address: staticIp.trim(),
            vlan_id: selectedSubnet?.vlanId ?? 0,
          },
        ],
      },
    });
  };

  const runBlurValidation = async () => {
    if (!name.trim() && !staticIp.trim()) return;
    if (isSubnetInvalid) return;
    const requestTenant = activeTenant;
    const reqSeq = ++validationSeqRef.current;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      validationSeqRef.current === reqSeq &&
      useClusterStore.getState().createWorkloadOpen;
    try {
      const res = await validateSingleOperation([buildOp(requestTenant)]);
      if (!isCurrent()) return;
      const failedResult = res.results.find((r) => !r.passed);
      const timingText = res.timing
        ? `Pre-flight ${res.timing.preflightUs} µs · Dry-Run ${res.timing.dryRunMs} ms`
        : undefined;

      if (res.valid && !failedResult) {
        setServerFieldError(ipRef.current, false);
        setServerFieldError(nameRef.current, false);
        setValidationStatus({
          state: "passed",
          message: "Dry-Run Passed",
          timingText,
        });
      } else {
        const msg = failedResult?.errorMessage || "Validation conflict detected";
        const field = failedResult?.field || "";
        if (field.toLowerCase().includes("ip")) {
          setServerFieldError(ipRef.current, true);
        } else if (field.toLowerCase().includes("name")) {
          setServerFieldError(nameRef.current, true);
        }
        setValidationStatus({
          state: "failed",
          message: msg,
          field,
          timingText,
        });
      }
    } catch (err) {
      if (!isCurrent()) return;
      setValidationStatus({
        state: "failed",
        message: err instanceof Error ? err.message : "Dry-run validation failed",
      });
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    const form = event.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector<HTMLElement>(":invalid");
      if (firstInvalid) {
        syncFieldAria(firstInvalid, true, true);
        firstInvalid.focus();
      }
      return;
    }

    if (isSubnetInvalid) {
      setServerFieldError(subnetRef.current, true);
      setValidationStatus({
        state: "failed",
        message: isSubnetUnavailable
          ? `Selected subnet ${subnetId} is no longer available. Select a ready target subnet.`
          : selectedDrawerSubnet
            ? `Subnet ${selectedDrawerSubnet.name} is not ready (parent VPC or OVN switch missing).`
            : "Select a ready target subnet before creating a workload.",
        field: "spec.nics.subnet_id",
      });
      subnetRef.current?.focus();
      return;
    }

    const requestTenant = activeTenant;
    const reqSeq = ++submitSeqRef.current;
    validationSeqRef.current += 1;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      submitSeqRef.current === reqSeq &&
      useClusterStore.getState().createWorkloadOpen;

    try {
      const op = buildOp(requestTenant);
      if (mode === TransactionMode.STAGED) {
        addToDraft(op, requestTenant);
        setName("");
        setStaticIp("");
        setOpen(false);
        setCartOpen(true);
        return;
      }
      const validation = await validateSingleOperation([op]);
      if (!isCurrent()) return;
      const failedResult = validation.results.find((r) => !r.passed);
      if (!validation.valid || failedResult) {
        const msg = failedResult?.errorMessage || "Pre-commit dry-run failed";
        if (failedResult?.field.toLowerCase().includes("ip")) {
          setServerFieldError(ipRef.current, true);
          ipRef.current?.focus();
        }
        setValidationStatus({
          state: "failed",
          message: msg,
          field: failedResult?.field,
        });
        return;
      }

      const committed = await commitTransaction([op], `Create workload ${name.trim()}`, {
        tenantId: requestTenant,
      });
      if (!isCurrent()) return;
      applyMutationReceipt(committed.receipt, committed.activity, requestTenant);
      await refreshAll();
      if (!isCurrent()) return;
      setName("");
      setStaticIp("");
      setOpen(false);
    } catch (err) {
      if (!isCurrent()) return;
      setSubmitError(err instanceof Error ? err.message : "Commit failed");
    }
  };

  return (
    <div
      data-testid="create-workload-drawer"
      role="region"
      aria-labelledby={headingId}
      className="fixed inset-y-[36px] right-0 z-30 flex w-[420px] flex-col border-l border-[#27272a] bg-[#18181b]"
    >
      <div className="flex items-center justify-between border-b border-[#27272a] px-4 py-3">
        <div>
          <h2 id={headingId} className="text-[13px] font-semibold text-[#fafafa]">
            New Workload
          </h2>
          <p className="mono-telemetry text-[11px] text-[#71717a]">
            tenant: {activeTenant} · mode:{" "}
            {mode === TransactionMode.STAGED ? "STAGED" : "IMMEDIATE"}
          </p>
        </div>
        <button
          type="button"
          aria-label="Close drawer"
          onClick={() => setOpen(false)}
          className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <form
        noValidate
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-1 flex-col justify-between overflow-y-auto p-4"
      >
        <div className="space-y-3">
          <div>
            <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
              Workload Kind
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setKind(ResourceKind.VIRTUAL_MACHINE);
                  if (!imageRef.trim() || imageRef === DEFAULT_POD_IMAGE) {
                    setImageRef(DEFAULT_VM_IMAGE);
                  }
                }}
                className={`rounded-[4px] border px-3 py-1.5 text-[12px] font-medium ${
                  kind === ResourceKind.VIRTUAL_MACHINE
                    ? "border-[#8b5cf6] bg-[#8b5cf6]/15 text-[#fafafa]"
                    : "border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:border-[#3f3f46]"
                }`}
              >
                Virtual Machine (KVM)
              </button>
              <button
                type="button"
                onClick={() => {
                  setKind(ResourceKind.POD);
                  if (!imageRef.trim() || imageRef === DEFAULT_VM_IMAGE) {
                    setImageRef(DEFAULT_POD_IMAGE);
                  }
                }}
                className={`rounded-[4px] border px-3 py-1.5 text-[12px] font-medium ${
                  kind === ResourceKind.POD
                    ? "border-[#8b5cf6] bg-[#8b5cf6]/15 text-[#fafafa]"
                    : "border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:border-[#3f3f46]"
                }`}
              >
                Container (Pod)
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="wl-name"
              className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
            >
              Workload Name
            </label>
            <input
              ref={nameRef}
              id="wl-name"
              name="name"
              type="text"
              required
              aria-label="Workload Name"
              aria-invalid="false"
              data-error="wl-name-error"
              pattern="^[a-z0-9]([a-z0-9\-]*[a-z0-9])?$"
              placeholder="vm-api-03"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                syncFieldAria(e.currentTarget, false);
              }}
              onBlur={(e) => {
                syncFieldAria(e.currentTarget, true);
                void runBlurValidation();
              }}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa] placeholder-[#71717a]"
            />
            <span id="wl-name-error" className="mt-1 hidden text-[11px] text-[#f43f5e] [[aria-invalid='true']~&]:block">
              Lowercase alphanumeric and hyphens only.
            </span>
          </div>

          <div>
            <label
              htmlFor="wl-subnet"
              className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
            >
              Target Subnet
            </label>
            <select
              ref={subnetRef}
              id="wl-subnet"
              name="subnet"
              required
              aria-label="Target Subnet"
              aria-invalid="false"
              data-error="wl-subnet-error"
              value={subnetId}
              onChange={(e) => {
                setSubnetId(e.target.value);
                setSubnetManual(true);
                setSubnetInitialized(true);
                setServerFieldError(e.currentTarget, false);
                if (validationStatus.field === "spec.nics.subnet_id") {
                  setValidationStatus({ state: "idle", message: "" });
                }
              }}
              onBlur={() => void runBlurValidation()}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
            >
              {isSubnetUnavailable ? (
                <option value={subnetId} disabled>
                  {subnetId} (Unavailable — select another subnet)
                </option>
              ) : null}
              {tenantSubnets.length === 0 && !isSubnetUnavailable ? (
                <option value="">No subnets available</option>
              ) : (
                tenantSubnets.map((subnet) => (
                  <option
                    key={subnet.id}
                    value={subnet.id}
                    disabled={subnet.synced === false}
                  >
                    {subnet.name} ({subnet.cidrBlock} · VLAN {subnet.vlanId})
                    {subnet.synced === false ? " (Not Ready)" : ""}
                  </option>
                ))
              )}
            </select>
            {isSubnetUnavailable ? (
              <span
                id="wl-subnet-error"
                className="mt-1 block text-[11px] text-[#f43f5e]"
              >
                Selected subnet {subnetId} is unavailable. Select a ready target subnet.
              </span>
            ) : selectedDrawerSubnet?.synced === false ? (
              <span
                id="wl-subnet-error"
                className="mt-1 block text-[11px] text-[#f43f5e]"
              >
                Selected subnet is not ready (parent VPC or OVN switch missing).
              </span>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="wl-static-ip"
              className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
            >
              Static IP (Optional)
            </label>
            <input
              ref={ipRef}
              id="wl-static-ip"
              name="ipAddress"
              type="text"
              aria-label="Static IP"
              aria-invalid="false"
              data-error="wl-ip-error"
              pattern="^$|^(\d{1,3}\.){3}\d{1,3}$"
              placeholder="10.20.1.25 (blank = IPAM auto)"
              value={staticIp}
              onChange={(e) => {
                setStaticIp(e.target.value);
                syncFieldAria(e.currentTarget, false);
              }}
              onBlur={(e) => {
                syncFieldAria(e.currentTarget, true);
                void runBlurValidation();
              }}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa] placeholder-[#71717a]"
            />
            <span id="wl-ip-error" className="mt-1 hidden text-[11px] text-[#f43f5e] [[aria-invalid='true']~&]:block">
              Enter a valid IPv4 address.
            </span>
          </div>

          <div>
            <label
              htmlFor="wl-node"
              className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
            >
              Target Node
            </label>
            <select
              id="wl-node"
              name="targetNode"
              value={targetNode}
              onChange={(e) => setTargetNode(e.target.value)}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
            >
              <option value="">Auto-Schedule</option>
              {nodes.map((n) => (
                <option key={n.name} value={n.name}>
                  {n.name} ({n.internalIp})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="wl-vcpu"
                className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
              >
                vCPU Cores
              </label>
              <input
                ref={vcpuRef}
                id="wl-vcpu"
                name="vcpu"
                type="number"
                min={1}
                max={128}
                required
                aria-label="vCPU Cores"
                aria-invalid="false"
                value={vcpu}
                onChange={(e) => {
                  setVcpu(e.target.value);
                  syncFieldAria(e.currentTarget, false);
                }}
                onBlur={(e) => {
                  syncFieldAria(e.currentTarget, true);
                  void runBlurValidation();
                }}
                className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
              />
            </div>

            <div>
              <label
                htmlFor="wl-ram"
                className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
              >
                RAM (GiB)
              </label>
              <input
                ref={ramRef}
                id="wl-ram"
                name="ramGib"
                type="number"
                min={1}
                max={512}
                required
                aria-label="RAM GiB"
                aria-invalid="false"
                value={ramGib}
                onChange={(e) => {
                  setRamGib(e.target.value);
                  syncFieldAria(e.currentTarget, false);
                }}
                onBlur={(e) => {
                  syncFieldAria(e.currentTarget, true);
                  void runBlurValidation();
                }}
                className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="wl-image"
              className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
            >
              Image Reference
            </label>
            <input
              id="wl-image"
              name="imageRef"
              type="text"
              required
              aria-invalid="false"
              value={imageRef}
              onChange={(e) => setImageRef(e.target.value)}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
            />
          </div>

          <div
            data-testid="workload-validation-banner"
            aria-live="polite"
            className="min-h-[44px] rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 py-2 text-[12px]"
          >
            {validating ? (
              <span className="mono-telemetry text-[#fbbf24]">
                Running Pre-flight & Dry-Run...
              </span>
            ) : validationStatus.state === "passed" ? (
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-medium text-[#38bdf8]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#38bdf8]" />
                  <span>{validationStatus.message}</span>
                </div>
                {validationStatus.timingText ? (
                  <div className="mono-telemetry text-[11px] text-[#a1a1aa]">
                    {validationStatus.timingText}
                  </div>
                ) : null}
              </div>
            ) : validationStatus.state === "failed" ? (
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-medium text-[#f43f5e]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#f43f5e]" />
                  <span>{validationStatus.message}</span>
                </div>
                {validationStatus.timingText ? (
                  <div className="mono-telemetry text-[11px] text-[#a1a1aa]">
                    {validationStatus.timingText}
                  </div>
                ) : null}
              </div>
            ) : (
              <span className="text-[#71717a]">
                Blur any field to run 3-Stage Defense Dry-Run.
              </span>
            )}
          </div>

          {submitError ? (
            <div
              data-testid="create-workload-submit-error"
              role="alert"
              className="rounded-[4px] border border-[#f43f5e]/50 bg-[#f43f5e]/10 px-3 py-2 text-[12px] text-[#f43f5e]"
            >
              {submitError}
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-[#27272a] pt-3">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 text-[12px] font-medium text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={committing}
            className="h-8 rounded-[4px] bg-[#8b5cf6] px-3.5 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-50"
          >
            {mode === TransactionMode.STAGED
              ? "Stage to Draft Cart"
              : committing
                ? "Committing..."
                : "Commit & Deploy"}
          </button>
        </div>
      </form>
    </div>
  );
}
