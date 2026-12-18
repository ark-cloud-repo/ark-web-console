import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Plus, Trash2, X } from "lucide-react";
import {
  OperationAction,
  ResourceKind,
  TransactionMode,
} from "@ark/proto/ark/v1/transaction_pb";
import { networkClient } from "../api/client";
import { PatchBayCanvas } from "../components/PatchBayCanvas";
import { useClusterStore } from "../store/clusterStore";
import {
  buildTransactionOperation,
  useTransactionStore,
} from "../store/transactionStore";
import { setServerFieldError, syncFieldAria } from "../utils/formA11y";

const SYSTEM_SUBNET_NAMES = new Set(["join", "ovn-default"]);

export function NetworksView() {
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const vpcs = useClusterStore((s) => s.vpcs);
  const subnets = useClusterStore((s) => s.subnets);
  const selectedResource = useClusterStore((s) => s.selectedResource);
  const setSelectedResource = useClusterStore((s) => s.setSelectedResource);
  const createSubnetOpen = useClusterStore((s) => s.createSubnetOpen);
  const setCreateSubnetOpen = useClusterStore((s) => s.setCreateSubnetOpen);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);

  const txMode = useTransactionStore((s) => s.mode);
  const addToDraft = useTransactionStore((s) => s.addToDraft);
  const setCartOpen = useTransactionStore((s) => s.setCartOpen);
  const validateSingleOperation = useTransactionStore((s) => s.validateSingleOperation);
  const commitTransaction = useTransactionStore((s) => s.commitTransaction);
  const validating = useTransactionStore((s) => s.validating);
  const committing = useTransactionStore((s) => s.committing);

  const [networkTab, setNetworkTab] = useState<"tables" | "patchbay">("tables");

  const [selectedVpcId, setSelectedVpcId] = useState<string>("");
  const [createVpcId, setCreateVpcId] = useState<string>("");
  const [createVpcManual, setCreateVpcManual] = useState<boolean>(false);
  const [subnetName, setSubnetName] = useState("");
  const [cidrBlock, setCidrBlock] = useState("10.20.4.0/24");
  const [gatewayIp, setGatewayIp] = useState("10.20.4.1");
  const [vlanId, setVlanId] = useState("40");
  const [natOutgoing, setNatOutgoing] = useState(true);
  const [validationNote, setValidationNote] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const vpcHeadingId = useId();
  const subnetHeadingId = useId();
  const drawerHeadingId = useId();
  const vpcRef = useRef<HTMLSelectElement>(null);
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
    setCreateVpcId("");
    setCreateVpcManual(false);
    setServerFieldError(vpcRef.current, false);
  }, [createSubnetOpen]);

  useEffect(() => {
    validationSeqRef.current += 1;
    submitSeqRef.current += 1;
    setValidationNote(null);
    setServerFieldError(vpcRef.current, false);
  }, [createSubnetOpen, activeTenant]);

  useEffect(() => {
    actionSeqRef.current += 1;
    setActionError(null);
  }, [activeTenant]);

  useEffect(() => {
    if (vpcs.length === 0) {
      if (selectedVpcId !== "") {
        setSelectedVpcId("");
      }
      return;
    }
    if (!selectedVpcId || !vpcs.some((v) => v.id === selectedVpcId)) {
      setSelectedVpcId(vpcs[0].id);
    }
  }, [vpcs, selectedVpcId]);

  const tenantVpcs = vpcs.filter(
    (v) =>
      (!v.tenantId || v.tenantId === activeTenant) &&
      v.id !== "ovn-cluster" &&
      v.name !== "ovn-cluster"
  );
  const validVpcIds = new Set<string>(["ovn-cluster", ...tenantVpcs.map((v) => v.id)]);
  const validSelectedVpcId =
    selectedVpcId && validVpcIds.has(selectedVpcId) ? selectedVpcId : "";
  const defaultCreateVpcId = validSelectedVpcId || tenantVpcs[0]?.id || "ovn-cluster";
  const createVpcMissing =
    createVpcManual && createVpcId !== "" && !validVpcIds.has(createVpcId);
  const effectiveCreateVpcId = createVpcMissing
    ? ""
    : validVpcIds.has(createVpcId)
      ? createVpcId
      : defaultCreateVpcId;
  const displayCreateVpcId = createVpcMissing ? createVpcId : effectiveCreateVpcId;

  const visibleSubnets = selectedVpcId
    ? subnets.filter((s) => s.vpcId === selectedVpcId)
    : subnets;

  const buildSubnetOp = (tenantOverride?: string) =>
    buildTransactionOperation({
      action: OperationAction.CREATE,
      kind: ResourceKind.SUBNET,
      tenantId: tenantOverride ?? activeTenant,
      targetName: subnetName.trim() || "draft-subnet",
      spec: {
        vpc_id: effectiveCreateVpcId,
        name: subnetName.trim(),
        cidr_block: cidrBlock.trim(),
        gateway_ip: gatewayIp.trim(),
        vlan_id: Number.parseInt(vlanId, 10) || 10,
        mtu: 9000,
        nat_outgoing: natOutgoing,
      },
    });

  const handleBlurValidate = async () => {
    if (!subnetName.trim() && !cidrBlock.trim()) return;
    if (createVpcMissing || !effectiveCreateVpcId) return;
    const requestTenant = activeTenant;
    const reqSeq = ++validationSeqRef.current;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      validationSeqRef.current === reqSeq &&
      useClusterStore.getState().createSubnetOpen;
    try {
      const res = await validateSingleOperation([buildSubnetOp(requestTenant)]);
      if (!isCurrent()) return;
      const failed = res.results.find((r) => !r.passed);
      if (res.valid && !failed) {
        setValidationNote({
          ok: true,
          text: `Dry-Run Passed (${res.timing?.dryRunMs ?? 12} ms)`,
        });
      } else {
        setValidationNote({
          ok: false,
          text: failed?.errorMessage ?? "Subnet validation conflict",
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

  const handleCreateSubnet = async (event: FormEvent<HTMLFormElement>) => {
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
    if (createVpcMissing || !effectiveCreateVpcId) {
      setServerFieldError(vpcRef.current, true);
      setValidationNote({
        ok: false,
        text: "Selected VPC is no longer available. Select a valid Target VPC before creating a subnet.",
      });
      vpcRef.current?.focus();
      return;
    }
    const requestTenant = activeTenant;
    const reqSeq = ++submitSeqRef.current;
    validationSeqRef.current += 1;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      submitSeqRef.current === reqSeq &&
      useClusterStore.getState().createSubnetOpen;
    try {
      const op = buildSubnetOp(requestTenant);
      if (txMode === TransactionMode.STAGED) {
        addToDraft(op, requestTenant);
        setSubnetName("");
        setValidationNote(null);
        setCreateSubnetOpen(false);
        setCartOpen(true);
        return;
      }
      const res = await commitTransaction([op], `Create subnet ${subnetName.trim()}`, {
        tenantId: requestTenant,
      });
      if (!isCurrent()) return;
      applyMutationReceipt(res.receipt, res.activity, requestTenant);
      await refreshAll();
      if (!isCurrent()) return;
      setSubnetName("");
      setValidationNote(null);
      setCreateSubnetOpen(false);
    } catch (err) {
      if (!isCurrent()) return;
      setValidationNote({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to create subnet",
      });
    }
  };

  const handleDeleteSubnet = async (id: string) => {
    const targetSubnet = subnets.find((s) => s.id === id);
    if (targetSubnet && SYSTEM_SUBNET_NAMES.has(targetSubnet.name)) {
      return;
    }
    setActionError(null);
    const requestTenant = activeTenant;
    const reqSeq = ++actionSeqRef.current;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      actionSeqRef.current === reqSeq;
    try {
      const res = await networkClient.deleteSubnet({ tenantId: requestTenant, id });
      if (!isCurrent()) return;
      applyMutationReceipt(res.receipt, undefined, requestTenant);
      if (selectedResource?.kind === "subnet" && selectedResource.id === id) {
        setSelectedResource(null);
      }
      await refreshAll();
    } catch (err) {
      if (!isCurrent()) return;
      setActionError(err instanceof Error ? err.message : "Failed to delete subnet");
    }
  };

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h1 className="text-[13px] font-semibold uppercase tracking-wider text-[#fafafa]">
            Networks — Kube-OVN VPC & Subnets
          </h1>
          <div
            role="tablist"
            aria-label="Networks View Mode"
            className="inline-flex rounded-[4px] border border-[#27272a] bg-[#18181b] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={networkTab === "tables"}
              data-testid="networks-tab-tables"
              onClick={() => setNetworkTab("tables")}
              className={`rounded-[4px] px-2.5 py-1 text-[11px] font-medium ${
                networkTab === "tables"
                  ? "bg-[#8b5cf6] text-[#fafafa]"
                  : "text-[#a1a1aa] hover:text-[#fafafa]"
              }`}
            >
              VPC & Subnets
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={networkTab === "patchbay"}
              data-testid="networks-tab-patchbay"
              onClick={() => setNetworkTab("patchbay")}
              className={`rounded-[4px] px-2.5 py-1 text-[11px] font-medium ${
                networkTab === "patchbay"
                  ? "bg-[#8b5cf6] text-[#fafafa]"
                  : "text-[#a1a1aa] hover:text-[#fafafa]"
              }`}
            >
              Spatial Patch-Bay
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCreateSubnetOpen(true)}
          className="inline-flex h-7 items-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Subnet</span>
        </button>
      </div>

      {networkTab === "patchbay" ? <PatchBayCanvas key={activeTenant} /> : null}

      {networkTab === "tables" ? (
        <>

      {actionError ? (
        <div className="rounded-[4px] border border-[#f43f5e]/50 bg-[#f43f5e]/10 px-3 py-2 text-[12px] text-[#f43f5e]">
          {actionError}
        </div>
      ) : null}

      <div
        tabIndex={0}
        role="region"
        aria-labelledby={vpcHeadingId}
        className="table-region"
      >
        <div className="flex items-center justify-between border-b border-[#27272a] px-3 py-2">
          <h2
            id={vpcHeadingId}
            className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
          >
            Virtual Private Clouds ({vpcs.length})
          </h2>
          {selectedVpcId ? (
            <button
              type="button"
              onClick={() => setSelectedVpcId("")}
              className="text-[11px] text-[#a78bfa] hover:underline"
            >
              Show All Subnets
            </button>
          ) : null}
        </div>
        <table className="ark-table">
          <thead>
            <tr>
              <th scope="col">VPC Name</th>
              <th scope="col">CIDR Block</th>
              <th scope="col">Router</th>
              <th scope="col">VNI</th>
              <th scope="col">MTU</th>
              <th scope="col">Sync</th>
            </tr>
          </thead>
          <tbody>
            {vpcs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-[#71717a]">
                  No VPCs provisioned for {activeTenant}.
                </td>
              </tr>
            ) : (
              vpcs.map((vpc) => {
                const active = selectedVpcId === vpc.id;
                return (
                  <tr
                    key={vpc.id}
                    onClick={() => setSelectedVpcId(vpc.id)}
                    className={`cursor-pointer ${
                      active ? "bg-[#1f1f23]" : "hover:bg-[#1f1f23]/60"
                    }`}
                  >
                    <td className="font-medium text-[#fafafa]">{vpc.name}</td>
                    <td className="mono-telemetry text-[#fafafa]">{vpc.cidrBlock || "—"}</td>
                    <td className="mono-telemetry text-[#a1a1aa]">{vpc.routerName || "—"}</td>
                    <td className="mono-telemetry text-[#a78bfa]">{vpc.vni > 0 ? vpc.vni : "—"}</td>
                    <td className="mono-telemetry text-[#a1a1aa]">{vpc.mtu > 0 ? vpc.mtu : "—"}</td>
                    <td>
                      <span
                        className="inline-flex items-center gap-1.5 text-[11px]"
                        style={{ color: vpc.synced ? "#38bdf8" : "#fbbf24" }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: vpc.synced ? "#38bdf8" : "#fbbf24",
                          }}
                        />
                        {vpc.synced ? "Synced" : "Reconciling"}
                      </span>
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
        aria-labelledby={subnetHeadingId}
        className="table-region"
      >
        <div className="border-b border-[#27272a] px-3 py-2">
          <h2
            id={subnetHeadingId}
            className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
          >
            Subnets ({visibleSubnets.length})
          </h2>
        </div>
        <table className="ark-table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">CIDR</th>
              <th scope="col">VLAN ID</th>
              <th scope="col">Gateway</th>
              <th scope="col">IP Pool</th>
              <th scope="col">NAT</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visibleSubnets.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-6 text-center text-[#71717a]">
                  No subnets in selection.
                </td>
              </tr>
            ) : (
              visibleSubnets.map((sub) => {
                const selected =
                  selectedResource?.kind === "subnet" && selectedResource.id === sub.id;
                const isSystemSubnet = SYSTEM_SUBNET_NAMES.has(sub.name);
                return (
                  <tr
                    key={sub.id}
                    onClick={() => setSelectedResource({ kind: "subnet", id: sub.id })}
                    className={`cursor-pointer ${
                      selected ? "bg-[#1f1f23]" : "hover:bg-[#1f1f23]/60"
                    }`}
                  >
                    <td className="font-medium text-[#fafafa]">{sub.name}</td>
                    <td className="mono-telemetry text-[#fafafa]">{sub.cidrBlock}</td>
                    <td className="mono-telemetry text-[#a78bfa]">vlan-{sub.vlanId}</td>
                    <td className="mono-telemetry text-[#a1a1aa]">{sub.gatewayIp}</td>
                    <td className="mono-telemetry text-[#38bdf8]">
                      {sub.allocatedIps} / {sub.totalIps}
                    </td>
                    <td className="mono-telemetry text-[#a1a1aa]">
                      {sub.natOutgoing ? "SNAT" : "Isolated"}
                    </td>
                    <td>
                      <span
                        className="inline-flex items-center gap-1.5 text-[11px]"
                        style={{ color: sub.synced ? "#38bdf8" : "#fbbf24" }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: sub.synced ? "#38bdf8" : "#fbbf24",
                          }}
                        />
                        {sub.synced ? "Synced" : "Reconciling"}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        disabled={isSystemSubnet}
                        title={
                          isSystemSubnet
                            ? "System Kube-OVN subnet cannot be deleted"
                            : `Delete subnet ${sub.name}`
                        }
                        aria-label={`Delete subnet ${sub.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteSubnet(sub.id);
                        }}
                        className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#f43f5e]/50 hover:text-[#f43f5e] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-[#27272a] disabled:hover:text-[#a1a1aa]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
        </>
      ) : null}

      {createSubnetOpen ? (
        <div
          data-testid="create-subnet-drawer"
          role="region"
          aria-labelledby={drawerHeadingId}
          className="fixed inset-y-[36px] right-0 z-30 flex w-[420px] flex-col border-l border-[#27272a] bg-[#18181b]"
        >
          <div className="flex items-center justify-between border-b border-[#27272a] px-4 py-3">
            <h2 id={drawerHeadingId} className="text-[13px] font-semibold text-[#fafafa]">
              New Kube-OVN Subnet
            </h2>
            <button
              type="button"
              aria-label="Close subnet drawer"
              onClick={() => setCreateSubnetOpen(false)}
              className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:text-[#fafafa]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <form
            noValidate
            onSubmit={(e) => void handleCreateSubnet(e)}
            className="flex flex-1 flex-col justify-between p-4"
          >
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="sub-vpc"
                  className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                >
                  Target VPC
                </label>
                <select
                  ref={vpcRef}
                  id="sub-vpc"
                  aria-label="Target VPC"
                  aria-invalid={createVpcMissing ? "true" : "false"}
                  value={displayCreateVpcId}
                  onChange={(e) => {
                    setCreateVpcId(e.target.value);
                    setCreateVpcManual(true);
                    setServerFieldError(e.currentTarget, false);
                    setValidationNote(null);
                  }}
                  onBlur={() => void handleBlurValidate()}
                  className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
                >
                  {createVpcMissing ? (
                    <option value={createVpcId} disabled>
                      {createVpcId} (Unavailable — select a VPC)
                    </option>
                  ) : null}
                  <option value="ovn-cluster">
                    ovn-cluster (Shared Default Cluster VPC)
                  </option>
                  {tenantVpcs.map((vpc) => (
                    <option key={vpc.id} value={vpc.id}>
                      {vpc.name} ({vpc.cidrBlock})
                    </option>
                  ))}
                </select>
                {createVpcMissing ? (
                  <span
                    id="sub-vpc-error"
                    className="mt-1 block text-[11px] text-[#f43f5e]"
                  >
                    Selected VPC {createVpcId} is unavailable for {activeTenant}. Reselect a valid Target VPC.
                  </span>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="sub-name"
                  className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                >
                  Subnet Name
                </label>
                <input
                  id="sub-name"
                  type="text"
                  required
                  aria-invalid="false"
                  placeholder="subnet-app-02"
                  value={subnetName}
                  onChange={(e) => {
                    setSubnetName(e.target.value);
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
                  htmlFor="sub-cidr"
                  className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                >
                  CIDR Block
                </label>
                <input
                  id="sub-cidr"
                  type="text"
                  required
                  aria-invalid="false"
                  value={cidrBlock}
                  onChange={(e) => {
                    setCidrBlock(e.target.value);
                    syncFieldAria(e.currentTarget, false);
                  }}
                  onBlur={(e) => {
                    syncFieldAria(e.currentTarget, true);
                    void handleBlurValidate();
                  }}
                  className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="sub-gw"
                    className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                  >
                    Gateway IP
                  </label>
                  <input
                    id="sub-gw"
                    type="text"
                    required
                    aria-invalid="false"
                    value={gatewayIp}
                    onChange={(e) => setGatewayIp(e.target.value)}
                    onBlur={() => void handleBlurValidate()}
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="sub-vlan"
                    className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                  >
                    VLAN ID
                  </label>
                  <input
                    id="sub-vlan"
                    type="number"
                    min={1}
                    max={4094}
                    required
                    aria-invalid="false"
                    value={vlanId}
                    onChange={(e) => setVlanId(e.target.value)}
                    onBlur={() => void handleBlurValidate()}
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-[12px] text-[#fafafa]">
                <input
                  type="checkbox"
                  checked={natOutgoing}
                  onChange={(e) => setNatOutgoing(e.target.checked)}
                />
                <span>Enable Outgoing SNAT</span>
              </label>

              <div
                data-testid="subnet-validation-banner"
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
                    Blur field to run CIDR/VLAN conflict check.
                  </span>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#27272a] pt-3">
              <button
                type="button"
                onClick={() => setCreateSubnetOpen(false)}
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
                    : "Create Subnet"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
