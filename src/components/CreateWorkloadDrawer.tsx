import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { create } from "@bufbuild/protobuf";
import { ChevronDown, ChevronRight, KeyRound, X } from "lucide-react";
import {
  type CatalogImage,
  ImageFormat,
  ImageSourceType,
  ImageStatus,
} from "@ark/proto/ark/v1/image_pb";
import {
  OperationAction,
  ResourceKind,
  TransactionMode,
} from "@ark/proto/ark/v1/transaction_pb";
import {
  CloudInitInputSchema,
  NetworkAttachmentSchema,
  WorkloadKind,
  WorkloadSpecSchema,
} from "@ark/proto/ark/v1/workload_pb";
import { workloadClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";
import {
  buildTransactionOperation,
  useTransactionStore,
} from "../store/transactionStore";
import { setServerFieldError, syncFieldAria } from "../utils/formA11y";

const DEFAULT_VM_IMAGE = "quay.io/kubevirt/cirros-container-disk-demo:latest";
const DEFAULT_POD_IMAGE = "nginx:1.27-alpine";
const SYSTEM_SUBNET_NAMES = new Set(["join", "ovn-default"]);
const PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;

function computeMinBootDiskGib(img: CatalogImage | undefined): number {
  if (!img) return 10;
  const minDisk = Number(img.minDiskGib ?? 0);
  const virtualDisk = Number(img.virtualDiskGib ?? 0);
  return Math.max(
    10,
    Number.isFinite(minDisk) ? minDisk : 0,
    Number.isFinite(virtualDisk) ? virtualDisk : 0
  );
}

function parseAuthorizedKeys(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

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

function parseRamMib(raw: string): number {
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 1024;
  return Math.max(128, Math.round(parsed * 1024));
}

export function CreateWorkloadDrawer() {
  const open = useClusterStore((s) => s.createWorkloadOpen);
  const setOpen = useClusterStore((s) => s.setCreateWorkloadOpen);
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const subnets = useClusterStore((s) => s.subnets);
  const nodes = useClusterStore((s) => s.nodes);
  const images = useClusterStore((s) => s.images);
  const storagePools = useClusterStore((s) => s.storagePools);
  const launchImagePresetId = useClusterStore((s) => s.launchImagePresetId);
  const setLaunchImagePresetId = useClusterStore((s) => s.setLaunchImagePresetId);
  const setActiveNav = useClusterStore((s) => s.setActiveNav);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const refreshNetworks = useClusterStore((s) => s.refreshNetworks);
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
  const [imageSourceMode, setImageSourceMode] = useState<"catalog" | "oci" | "url">("oci");
  const [selectedImageId, setSelectedImageId] = useState("");
  const [bootDiskGib, setBootDiskGib] = useState("20");
  const [bootStoragePool, setBootStoragePool] = useState("");
  const [cloudInitOpen, setCloudInitOpen] = useState(false);
  const [cloudInitUsername, setCloudInitUsername] = useState("");
  const cloudInitPasswordRef = useRef<HTMLInputElement | null>(null);
  const [hasCloudInitPassword, setHasCloudInitPassword] = useState(false);
  const [cloudInitSshKeys, setCloudInitSshKeys] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const clearCloudInitPassword = () => {
    if (cloudInitPasswordRef.current) {
      cloudInitPasswordRef.current.value = "";
    }
    setHasCloudInitPassword(false);
  };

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
  const bootPoolRef = useRef<HTMLSelectElement>(null);
  const vcpuRef = useRef<HTMLInputElement>(null);
  const ramRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);
  const validationSeqRef = useRef(0);
  const submitSeqRef = useRef(0);
  const submittingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      validationSeqRef.current += 1;
      submitSeqRef.current += 1;
      submittingRef.current = false;
      if (cloudInitPasswordRef.current) {
        cloudInitPasswordRef.current.value = "";
      }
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
    submittingRef.current = false;
    setSubmitting(false);
    setSubnetId("");
    setSubnetInitialized(false);
    setSubnetManual(false);
    setValidationStatus({ state: "idle", message: "" });
    setSubmitError(null);
    setServerFieldError(ipRef.current, false);
    setServerFieldError(nameRef.current, false);
    setServerFieldError(subnetRef.current, false);
    clearCloudInitPassword();
    if (!open) {
      return;
    }
    void refreshNetworks();
    const presetId = useClusterStore.getState().launchImagePresetId;
    const defaultPoolName =
      useClusterStore.getState().storagePools.find((p) => p.defaultPool)?.name ??
      useClusterStore.getState().storagePools[0]?.name ??
      "";
    if (presetId) {
      const presetImg = useClusterStore
        .getState()
        .images.find((i) => i.id === presetId);
      if (presetImg) {
        setKind(ResourceKind.VIRTUAL_MACHINE);
        setImageSourceMode("catalog");
        setSelectedImageId(presetImg.id);
        setBootDiskGib(String(computeMinBootDiskGib(presetImg)));
        setBootStoragePool(presetImg.storagePool || defaultPoolName);
      }
      setLaunchImagePresetId(null);
    } else {
      setImageSourceMode("oci");
      setSelectedImageId("");
      setBootDiskGib("20");
      setBootStoragePool(defaultPoolName);
    }
    setCloudInitOpen(false);
    setCloudInitUsername("");
    setCloudInitSshKeys("");
  }, [open, activeTenant, setLaunchImagePresetId, refreshNetworks]);

  useEffect(() => {
    if (!open || !launchImagePresetId) return;
    const presetImg = images.find((i) => i.id === launchImagePresetId);
    if (!presetImg) return;
    const defaultPoolName =
      storagePools.find((p) => p.defaultPool)?.name ?? storagePools[0]?.name ?? "";
    setKind(ResourceKind.VIRTUAL_MACHINE);
    setImageSourceMode("catalog");
    setSelectedImageId(presetImg.id);
    setBootDiskGib(String(computeMinBootDiskGib(presetImg)));
    setBootStoragePool(presetImg.storagePool || defaultPoolName);
    setLaunchImagePresetId(null);
  }, [open, launchImagePresetId, images, storagePools, setLaunchImagePresetId]);

  useEffect(() => {
    if (!open || subnetInitialized || subnetManual || tenantSubnets.length === 0) {
      return;
    }
    setSubnetId(pickDefaultSubnetId(tenantSubnets));
    setSubnetInitialized(true);
  }, [open, tenantSubnets, subnetInitialized, subnetManual]);

  if (!open) return null;

  const readyImages = images.filter((i) => i.status === ImageStatus.READY);
  const selectedCatalogImage: CatalogImage | undefined = readyImages.find(
    (i) => i.id === selectedImageId
  );
  const isCatalogSelectedOci =
    selectedCatalogImage !== undefined &&
    (selectedCatalogImage.sourceType === ImageSourceType.OCI ||
      selectedCatalogImage.format === ImageFormat.OCI);
  const minCatalogDiskGib = computeMinBootDiskGib(selectedCatalogImage);
  const parsedBootDiskGib = Number.parseInt(bootDiskGib, 10) || 0;
  const isBootDiskTooSmall =
    kind === ResourceKind.VIRTUAL_MACHINE &&
    imageSourceMode === "catalog" &&
    selectedCatalogImage !== undefined &&
    !isCatalogSelectedOci &&
    parsedBootDiskGib < minCatalogDiskGib;
  const requiresBootPool =
    kind === ResourceKind.VIRTUAL_MACHINE &&
    imageSourceMode === "catalog" &&
    selectedCatalogImage !== undefined &&
    !isCatalogSelectedOci;
  const defaultPoolName =
    storagePools.find((p) => p.defaultPool)?.name ?? storagePools[0]?.name ?? "";
  const effectiveBootPool = (bootStoragePool || defaultPoolName).trim();
  const selectedBootPool = storagePools.find((p) => p.name === effectiveBootPool);
  const isBootPoolUnavailable = effectiveBootPool !== "" && !selectedBootPool;
  const isBootPoolInvalid = requiresBootPool && !selectedBootPool;

  const parsedSshKeys = parseAuthorizedKeys(cloudInitSshKeys);
  const hasPrivateKey =
    kind === ResourceKind.VIRTUAL_MACHINE && PRIVATE_KEY_RE.test(cloudInitSshKeys);
  const hasCloudInitCreds =
    kind === ResourceKind.VIRTUAL_MACHINE &&
    (cloudInitUsername.trim() !== "" ||
      hasCloudInitPassword ||
      parsedSshKeys.length > 0);
  const isStagedCloudInitBlocked =
    mode === TransactionMode.STAGED && hasCloudInitCreds;
  const isDirectHttpImageRef =
    kind === ResourceKind.VIRTUAL_MACHINE &&
    imageSourceMode === "oci" &&
    /^https?:\/\//i.test(imageRef.trim());

  const selectedDrawerSubnet = tenantSubnets.find((s) => s.id === subnetId);
  const isSubnetUnavailable = subnetId !== "" && !selectedDrawerSubnet;
  const isSubnetInvalid = !selectedDrawerSubnet || selectedDrawerSubnet.synced === false;

  const buildOp = (tenantOverride?: string) => {
    const targetTenant = tenantOverride ?? activeTenant;
    const selectedSubnet = subnets.find((s) => s.id === subnetId);
    const vcpuNum = Number.parseInt(vcpu, 10) || 1;
    const memoryMib = parseRamMib(ramGib);
    const trimmedNode = targetNode.trim();
    const useCatalog =
      kind === ResourceKind.VIRTUAL_MACHINE &&
      imageSourceMode === "catalog" &&
      selectedCatalogImage !== undefined;
    const imageSpecFields: Record<string, string | number> = useCatalog
      ? isCatalogSelectedOci
        ? {
            image_id: selectedCatalogImage.id,
            image_ref: selectedCatalogImage.sourceRef,
          }
        : {
            image_id: selectedCatalogImage.id,
            boot_disk_gib: parsedBootDiskGib > 0 ? parsedBootDiskGib : minCatalogDiskGib,
            ...(effectiveBootPool ? { boot_storage_pool: effectiveBootPool } : {}),
          }
      : {
          image_ref: imageRef.trim(),
        };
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
        ...imageSpecFields,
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
    if (submittingRef.current) return;
    if (!name.trim() && !staticIp.trim()) return;
    if (
      isSubnetInvalid ||
      isDirectHttpImageRef ||
      isBootDiskTooSmall ||
      isBootPoolInvalid ||
      (kind === ResourceKind.VIRTUAL_MACHINE &&
        (imageSourceMode === "url" ||
          (imageSourceMode === "catalog" && !selectedCatalogImage)))
    ) {
      return;
    }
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
    if (submittingRef.current) return;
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

    if (hasPrivateKey) {
      setSubmitError("Private key material is forbidden in SSH Authorized Keys; paste public keys (ssh-ed25519 / ssh-rsa) only.");
      return;
    }
    if (kind === ResourceKind.VIRTUAL_MACHINE && imageSourceMode === "url") {
      setSubmitError("Import HTTP(S) images into the Images catalog first before creating a VM.");
      return;
    }
    if (isDirectHttpImageRef) {
      setSubmitError("URL_IMAGE_MUST_IMPORT_FIRST: raw HTTP(S) URLs are forbidden in Direct OCI mode; import via Images first.");
      return;
    }
    if (kind === ResourceKind.VIRTUAL_MACHINE && imageSourceMode === "catalog") {
      if (!selectedCatalogImage) {
        setSubmitError("Select a Ready catalog image first.");
        return;
      }
      if (isBootDiskTooSmall) {
        setSubmitError(`Boot disk (${parsedBootDiskGib} GiB) must be at least ${minCatalogDiskGib} GiB.`);
        return;
      }
      if (isBootPoolInvalid) {
        setSubmitError(
          isBootPoolUnavailable
            ? `Selected boot pool ${effectiveBootPool} is no longer available. Select an available storage pool.`
            : "Select an available boot storage pool for catalog image clone."
        );
        bootPoolRef.current?.focus();
        return;
      }
    }
    if (isStagedCloudInitBlocked) {
      setSubmitError("Cloud-Init credentials cannot be staged in Draft Cart; switch to IMMEDIATE mode or clear credentials.");
      return;
    }

    const requestTenant = activeTenant;
    const op = buildOp(requestTenant);
    if (mode === TransactionMode.STAGED) {
      addToDraft(op, requestTenant);
      setName("");
      setStaticIp("");
      clearCloudInitPassword();
      setOpen(false);
      setCartOpen(true);
      return;
    }

    const submittedName = name.trim();
    const submittedTargetNode = targetNode.trim();
    const submittedSubnetId = subnetId;
    const submittedStaticIp = staticIp.trim();
    const submittedVcpu = Number.parseInt(vcpu, 10) || 1;
    const submittedMemoryMib = BigInt(parseRamMib(ramGib));
    const submittedSubnetVlan = selectedDrawerSubnet?.vlanId ?? 0;
    const submittedUseCatalog =
      imageSourceMode === "catalog" && selectedCatalogImage !== undefined;
    const submittedCatalogImage = selectedCatalogImage;
    const submittedIsCatalogOci = isCatalogSelectedOci;
    const submittedImageRef = imageRef.trim();
    const submittedBootDiskGib =
      submittedUseCatalog && !submittedIsCatalogOci
        ? BigInt(parsedBootDiskGib > 0 ? parsedBootDiskGib : minCatalogDiskGib)
        : 0n;
    const submittedBootPool =
      submittedUseCatalog && !submittedIsCatalogOci ? effectiveBootPool : "";
    const submittedHasCloudInitCreds = hasCloudInitCreds;
    const submittedCloudInitUsername = cloudInitUsername.trim() || "ubuntu";
    const submittedSshKeys = [...parsedSshKeys];

    let submittedPassword = "";
    if (submittedHasCloudInitCreds) {
      submittedPassword = cloudInitPasswordRef.current?.value ?? "";
      clearCloudInitPassword();
    }

    const reqSeq = ++submitSeqRef.current;
    validationSeqRef.current += 1;
    submittingRef.current = true;
    setSubmitting(true);
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      submitSeqRef.current === reqSeq &&
      useClusterStore.getState().createWorkloadOpen;

    try {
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

      if (submittedHasCloudInitCreds) {
        const created = await workloadClient.createWorkload({
          tenantId: requestTenant,
          name: submittedName,
          kind: WorkloadKind.VM,
          targetNode: submittedTargetNode,
          spec: create(WorkloadSpecSchema, {
            vcpu: submittedVcpu,
            memoryMib: submittedMemoryMib,
            imageRef: submittedUseCatalog
              ? submittedIsCatalogOci
                ? submittedCatalogImage?.sourceRef ?? ""
                : ""
              : submittedImageRef,
            imageId: submittedUseCatalog ? submittedCatalogImage?.id ?? "" : "",
            bootDiskGib: submittedBootDiskGib,
            bootStoragePool: submittedBootPool,
            nics: [
              create(NetworkAttachmentSchema, {
                nicName: "eth0",
                subnetId: submittedSubnetId,
                ipAddress: submittedStaticIp,
                vlanId: submittedSubnetVlan,
              }),
            ],
          }),
          cloudInitInput: create(CloudInitInputSchema, {
            username: submittedCloudInitUsername,
            password: submittedPassword,
            sshAuthorizedKeys: submittedSshKeys,
          }),
        });
        submittedPassword = "";
        if (!isCurrent()) return;
        setCloudInitUsername("");
        setCloudInitSshKeys("");
        applyMutationReceipt(created.receipt, undefined, requestTenant);
        await refreshAll();
        if (!isCurrent()) return;
        setName("");
        setStaticIp("");
        clearCloudInitPassword();
        setOpen(false);
        return;
      }

      const committed = await commitTransaction([op], `Create workload ${submittedName}`, {
        tenantId: requestTenant,
      });
      if (!isCurrent()) return;
      applyMutationReceipt(committed.receipt, committed.activity, requestTenant);
      await refreshAll();
      if (!isCurrent()) return;
      setName("");
      setStaticIp("");
      clearCloudInitPassword();
      setOpen(false);
    } catch (err) {
      if (!isCurrent()) return;
      setSubmitError(err instanceof Error ? err.message : "Commit failed");
    } finally {
      submittedPassword = "";
      if (isCurrent()) {
        submittingRef.current = false;
        setSubmitting(false);
      }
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
                  clearCloudInitPassword();
                  setCloudInitSshKeys("");
                  setCloudInitOpen(false);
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
                min={0.125}
                step="0.125"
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

          {kind === ResourceKind.VIRTUAL_MACHINE ? (
            <div className="space-y-2.5">
              <div>
                <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
                  Image Source
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: "catalog" as const, label: "Catalog Image" },
                    { id: "oci" as const, label: "Direct OCI" },
                    { id: "url" as const, label: "From URL" },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      data-testid={`wl-image-mode-${tab.id}`}
                      onClick={() => setImageSourceMode(tab.id)}
                      className={`rounded-[4px] border px-2 py-1 text-[11px] font-medium ${
                        imageSourceMode === tab.id
                          ? "border-[#528bff] bg-[#528bff]/15 text-[#fafafa]"
                          : "border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:border-[#3f3f46]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {imageSourceMode === "catalog" ? (
                <div className="space-y-2.5 rounded-[4px] border border-[#27272a] bg-[#09090b] p-2.5">
                  <div>
                    <label
                      htmlFor="wl-catalog-image"
                      className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                    >
                      Catalog Image
                    </label>
                    <select
                      id="wl-catalog-image"
                      data-testid="wl-catalog-image-select"
                      value={selectedImageId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setSelectedImageId(nextId);
                        const chosen = readyImages.find((i) => i.id === nextId);
                        if (chosen) {
                          setBootDiskGib(String(computeMinBootDiskGib(chosen)));
                          setBootStoragePool(chosen.storagePool || defaultPoolName);
                        }
                      }}
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 text-[12px] text-[#fafafa]"
                    >
                      <option value="">
                        {readyImages.length === 0
                          ? "No ready catalog images"
                          : "Select ready image..."}
                      </option>
                      {readyImages.map((img) => (
                        <option key={img.id} value={img.id}>
                          {img.name} ({ImageFormat[img.format]} · min{" "}
                          {String(computeMinBootDiskGib(img))} GiB)
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedCatalogImage && !isCatalogSelectedOci ? (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor="wl-boot-disk"
                          className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                        >
                          Boot Disk (GiB)
                        </label>
                        <input
                          id="wl-boot-disk"
                          data-testid="wl-boot-disk-input"
                          type="number"
                          min={minCatalogDiskGib}
                          value={bootDiskGib}
                          onChange={(e) => setBootDiskGib(e.target.value)}
                          className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 text-[12px] text-[#fafafa]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="wl-boot-pool"
                          className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                        >
                          Boot Pool
                        </label>
                        <select
                          ref={bootPoolRef}
                          id="wl-boot-pool"
                          data-testid="wl-boot-pool-select"
                          aria-invalid={isBootPoolInvalid ? "true" : "false"}
                          value={effectiveBootPool}
                          onChange={(e) => {
                            setBootStoragePool(e.target.value);
                            setSubmitError(null);
                          }}
                          className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 text-[12px] text-[#fafafa]"
                        >
                          {isBootPoolUnavailable ? (
                            <option value={effectiveBootPool} disabled>
                              {effectiveBootPool} (Unavailable — select another pool)
                            </option>
                          ) : null}
                          {storagePools.length === 0 && !isBootPoolUnavailable ? (
                            <option value="">No storage pools available</option>
                          ) : (
                            storagePools.map((p) => (
                              <option key={p.name} value={p.name}>
                                {p.name}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    </div>
                  ) : null}

                  {isBootPoolInvalid ? (
                    <div
                      data-testid="wl-boot-pool-error"
                      role="alert"
                      className="text-[11px] text-[#f43f5e]"
                    >
                      {isBootPoolUnavailable
                        ? `Selected boot pool ${effectiveBootPool} is unavailable. Select an available storage pool.`
                        : "Select an available boot storage pool for catalog image clone."}
                    </div>
                  ) : null}

                  {isBootDiskTooSmall ? (
                    <div className="text-[11px] text-[#f43f5e]">
                      Boot disk ({parsedBootDiskGib} GiB) is smaller than image minimum{" "}
                      {minCatalogDiskGib} GiB.
                    </div>
                  ) : null}
                </div>
              ) : imageSourceMode === "oci" ? (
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
                    aria-invalid={isDirectHttpImageRef ? "true" : "false"}
                    value={imageRef}
                    onChange={(e) => setImageRef(e.target.value)}
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                  />
                  {isDirectHttpImageRef ? (
                    <div className="mt-1 text-[11px] text-[#f43f5e]">
                      Raw HTTP(S) URLs must be imported into Images catalog first.
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-2.5 text-[11px] text-[#a1a1aa]">
                  <p>
                    HTTP(S) VM images are cached safely via CDI in{" "}
                    <span className="mono-telemetry text-[#fafafa]">ark-images</span> so
                    GitOps manifests stay deterministic and free of external URLs.
                  </p>
                  <button
                    type="button"
                    data-testid="goto-images-import-btn"
                    onClick={() => {
                      setOpen(false);
                      setActiveNav("images");
                    }}
                    className="mt-2 inline-flex h-7 items-center rounded-[4px] border border-[#528bff]/50 bg-[#528bff]/15 px-2.5 text-[11px] font-medium text-[#fafafa]"
                  >
                    Open Images Catalog to Import URL
                  </button>
                </div>
              )}

              <div className="rounded-[4px] border border-[#27272a] bg-[#09090b]">
                <button
                  type="button"
                  data-testid="toggle-cloudinit-btn"
                  onClick={() => {
                    if (cloudInitOpen) {
                      clearCloudInitPassword();
                    }
                    setCloudInitOpen((v) => !v);
                  }}
                  className="flex w-full items-center justify-between px-2.5 py-2 text-left text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa] hover:text-[#fafafa]"
                >
                  <span className="flex items-center gap-1.5">
                    <KeyRound className="h-3 w-3 text-[#528bff]" />
                    <span>Cloud-Init Access (Optional)</span>
                  </span>
                  {cloudInitOpen ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
                {cloudInitOpen ? (
                  <div className="space-y-2 border-t border-[#27272a] p-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor="wl-ci-user"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                        >
                          Username
                        </label>
                        <input
                          id="wl-ci-user"
                          data-testid="wl-ci-user-input"
                          type="text"
                          value={cloudInitUsername}
                          onChange={(e) => setCloudInitUsername(e.target.value)}
                          placeholder="ubuntu"
                          className="mono-telemetry h-7 w-full rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 text-[12px] text-[#fafafa]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="wl-ci-password"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                        >
                          Password (Hashed)
                        </label>
                        <input
                          id="wl-ci-password"
                          ref={cloudInitPasswordRef}
                          data-testid="wl-ci-password-input"
                          type="password"
                          autoComplete="new-password"
                          defaultValue=""
                          onChange={(e) => setHasCloudInitPassword(e.target.value.length > 0)}
                          placeholder="Optional"
                          className="mono-telemetry h-7 w-full rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 text-[12px] text-[#fafafa]"
                        />
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="wl-ci-ssh"
                        className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                      >
                        SSH Authorized Public Keys
                      </label>
                      <textarea
                        id="wl-ci-ssh"
                        data-testid="wl-ci-ssh-input"
                        rows={2}
                        value={cloudInitSshKeys}
                        onChange={(e) => setCloudInitSshKeys(e.target.value)}
                        placeholder="ssh-ed25519 AAAAC3... operator@host"
                        className="mono-telemetry w-full rounded-[4px] border border-[#27272a] bg-[#18181b] p-2 text-[11px] text-[#fafafa]"
                      />
                      {hasPrivateKey ? (
                        <div
                          data-testid="cloudinit-privatekey-error"
                          role="alert"
                          className="mt-1 text-[11px] text-[#f43f5e]"
                        >
                          Private key detected. Paste public keys only.
                        </div>
                      ) : null}
                    </div>
                    {isStagedCloudInitBlocked ? (
                      <div
                        data-testid="cloudinit-staged-warning"
                        role="alert"
                        className="rounded-[4px] border border-[#fbbf24]/50 bg-[#fbbf24]/10 px-2.5 py-1.5 text-[11px] text-[#fbbf24]"
                      >
                        Cloud-Init credentials require IMMEDIATE mode (Draft Cart staging disabled).
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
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
          )}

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
            disabled={
              submitting ||
              committing ||
              isStagedCloudInitBlocked ||
              hasPrivateKey ||
              isBootPoolInvalid ||
              isBootDiskTooSmall
            }
            className="h-8 rounded-[4px] bg-[#8b5cf6] px-3.5 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-50"
          >
            {mode === TransactionMode.STAGED
              ? "Stage to Draft Cart"
              : submitting || committing
                ? "Committing..."
                : "Commit & Deploy"}
          </button>
        </div>
      </form>
    </div>
  );
}
