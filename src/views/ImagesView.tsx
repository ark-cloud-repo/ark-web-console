import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";
import {
  Download,
  Globe,
  HardDrive,
  Layers,
  Plus,
  Rocket,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  type CatalogImage,
  ImageFormat,
  ImageSourceType,
  ImageStatus,
} from "@ark/proto/ark/v1/image_pb";
import { imageClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";

const CHUNK_SIZE_BYTES = 4 * 1024 * 1024;
const ALLOWED_UPLOAD_EXTS = [".qcow2", ".raw", ".img", ".iso"] as const;

const OCI_PRESETS = [
  {
    name: "ubuntu-2404-oci",
    osFamily: "Ubuntu 24.04",
    arch: "amd64",
    ociRef: "quay.io/containerdisks/ubuntu:24.04",
    minDiskGib: 10n,
  },
  {
    name: "debian-12-oci",
    osFamily: "Debian 12",
    arch: "amd64",
    ociRef: "quay.io/containerdisks/debian:12",
    minDiskGib: 10n,
  },
  {
    name: "alpine-320-oci",
    osFamily: "Alpine 3.20",
    arch: "amd64",
    ociRef: "docker.io/kubevirt/alpine-container-disk-demo:latest",
    minDiskGib: 2n,
  },
  {
    name: "cirros-062-oci",
    osFamily: "CirrOS 0.6.2",
    arch: "amd64",
    ociRef: "quay.io/kubevirt/cirros-container-disk-demo:latest",
    minDiskGib: 1n,
  },
] as const;

const STRICT_OCI_REF_RE =
  /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?(?::[0-9]{1,5})?(?:\/[a-z0-9._-]+)+(?::[a-zA-Z0-9._-]+)?(?:@sha256:[a-fA-F0-9]{64})?$/;

export function redactImageUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (
        (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
        parsed.hostname === "" ||
        parsed.pathname.includes("@") ||
        parsed.hostname.includes("@")
      ) {
        return "[redacted-url]";
      }
      parsed.username = "";
      parsed.password = "";
      parsed.search = parsed.search ? "?redacted" : "";
      parsed.hash = "";
      return parsed.toString();
    } catch {
      return "[redacted-url]";
    }
  }
  if (STRICT_OCI_REF_RE.test(trimmed)) {
    return trimmed;
  }
  return "[redacted-url]";
}

export function redactUrlsInText(raw: string): string {
  return raw
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[redacted-url]")
    .replace(/\S*:\S*@\S+/g, "[redacted-credentials]")
    .replace(
      /(?:[?&]|^|\s)(?:token|sig|signature|x-amz-[^=\s&]+|auth|key|password|passwd|secret|credential|apikey|api_key)=\S+/gi,
      " [redacted-param]"
    );
}

const IMAGE_ERROR_ALLOWLIST: Array<[RegExp, string]> = [
  [/SSRF_BLOCKED_TARGET/i, "SSRF_BLOCKED_TARGET: source URL targets a blocked or cluster-internal address."],
  [/SSRF_PRIVATE_LAN_DISABLED/i, "SSRF_PRIVATE_LAN_DISABLED: private LAN image imports are disabled by server policy."],
  [/SSRF_HTTP_NOT_ALLOWED/i, "SSRF_HTTP_NOT_ALLOWED: plain HTTP image URLs or HTTPS->HTTP downgrades are blocked."],
  [/SSRF_TOO_MANY_REDIRECTS/i, "SSRF_TOO_MANY_REDIRECTS: image URL exceeded the maximum redirect hops."],
  [/INVALID_IMAGE_URL/i, "INVALID_IMAGE_URL: enter a valid http(s) image source URL."],
  [/HTTP_403\b/i, "HTTP_403: upstream image server denied access (403 Forbidden)."],
  [/HTTP_404\b/i, "HTTP_404: image artifact not found on upstream server (404)."],
  [/CHECKSUM_MISMATCH/i, "CHECKSUM_MISMATCH: image SHA-256 verification failed."],
  [/IMAGE_IN_USE/i, "IMAGE_IN_USE: image still has active VM clones or references."],
  [/INVALID_IMAGE_HEADER/i, "INVALID_IMAGE_HEADER: image header magic or virtual disk size validation failed."],
  [/UPLOAD_BYTES_EXCEEDED/i, "UPLOAD_BYTES_EXCEEDED: image exceeds the maximum upload size limit."],
  [/VIRTUAL_SIZE_EXCEEDS_DISK/i, "VIRTUAL_SIZE_EXCEEDS_DISK: image virtual size exceeds target PVC capacity."],
  [/DISK_SIZE_OVERFLOW/i, "DISK_SIZE_OVERFLOW: requested virtual disk size exceeds allowed bounds."],
  [/UPLOAD_SESSION_EXPIRED/i, "UPLOAD_SESSION_EXPIRED: upload session timed out; start a new upload."],
  [/UPLOAD_SESSION_INVALID/i, "UPLOAD_SESSION_INVALID: upload session is invalid or closed; start a new upload."],
  [/UPLOAD_CLEANUP_FAILED/i, "UPLOAD_CLEANUP_FAILED: cancelled upload cleanup is pending server retry."],
  [/URL_IMPORT_TIMEOUT/i, "URL_IMPORT_TIMEOUT: upstream image download timed out."],
  [/URL_IMPORT_CONNECT_FAILED/i, "URL_IMPORT_CONNECT_FAILED: failed to connect to upstream image server."],
  [/URL_IMPORT_REDIRECT_FAILED/i, "URL_IMPORT_REDIRECT_FAILED: upstream image redirect was rejected."],
  [/URL_IMPORT_CANCELED/i, "URL_IMPORT_CANCELED: image URL import was cancelled."],
  [/URL_IMPORT_FAILED/i, "URL_IMPORT_FAILED: upstream image download failed."],
  [/IMAGE_REGISTRY_RECOVERING/i, "IMAGE_REGISTRY_RECOVERING: image registry is synchronizing cluster state; retry shortly."],
  [/CLOUD_INIT_TENANT_NOT_READY/i, "CLOUD_INIT_TENANT_NOT_READY: tenant cloud-init RBAC is still reconciling; retry shortly."],
  [/UNAUTHENTICATED/i, "UNAUTHENTICATED: operator session expired; sign in again."],
  [/PERMISSION_DENIED/i, "PERMISSION_DENIED: you do not have permission for this image operation."],
];

const IMAGE_STATUS_ALLOWLIST: Array<[RegExp, string]> = [
  [/^Ready$/i, "Ready"],
  [/^DataSource ready$/i, "DataSource ready"],
  [/^URL import ready$/i, "URL import ready"],
  [/^OCI registry reference ready$/i, "OCI registry reference ready"],
  [/^Awaiting chunk 0$/i, "Awaiting chunk 0"],
  [/^Pending upload stream$/i, "Pending upload stream"],
  [/^Awaiting upload stream$/i, "Awaiting upload stream"],
  [/^Uploading chunks$/i, "Uploading chunks"],
  [/^Awaiting verification and DataSource readiness$/i, "Awaiting verification and DataSource readiness"],
  [/^Verified image awaiting DataSource readiness$/i, "Verified image awaiting DataSource readiness"],
  [/^Verified image awaiting DataVolume$/i, "Verified image awaiting DataVolume"],
  [/^Awaiting DataVolume verification$/i, "Awaiting DataVolume verification"],
  [/^Orphaned unverified image referenced by workload$/i, "Orphaned unverified image referenced by workload"],
  [/^Upload interrupted before verification \(cleanup pending retry\)$/i, "Upload interrupted before verification (cleanup pending retry)"],
  [/^Importing via pinned-IP downloader$/i, "Importing via pinned-IP downloader"],
  [/^ImportInProgress$/i, "ImportInProgress"],
  [/^ImportScheduled$/i, "ImportScheduled"],
  [/^UploadReady$/i, "UploadReady"],
  [/^UploadScheduled$/i, "UploadScheduled"],
  [/^Pending$/i, "Pending"],
  [/^Succeeded$/i, "Succeeded"],
  [/^WaitForFirstConsumer$/i, "WaitForFirstConsumer"],
  [/^Deleting catalog image$/i, "Deleting catalog image"],
  [/^DataVolume import failed$/i, "DataVolume import failed"],
  [/^SSRF blocked$/i, "SSRF blocked"],
  [/^Upload aborted by user$/i, "Upload aborted by user"],
  [/^Upload aborted by user \(cleanup pending retry\)$/i, "Upload aborted by user (cleanup pending retry)"],
  [/^Upload session idle timeout$/i, "Upload session idle timeout"],
  [/^Upload session idle timeout \(cleanup pending retry\)$/i, "Upload session idle timeout (cleanup pending retry)"],
  [/^Upload session expired$/i, "Upload session expired"],
  [/^Aborted$/i, "Aborted"],
  [/^Cancelled by operator$/i, "Cancelled by operator"],
  [/^Cancelled by operator \(cleanup pending retry\)$/i, "Cancelled by operator (cleanup pending retry)"],
];

function safeDefaultImageStatus(status?: ImageStatus): string {
  switch (status) {
    case ImageStatus.READY:
      return "Ready";
    case ImageStatus.UPLOADING:
      return "Uploading chunks";
    case ImageStatus.IMPORTING:
      return "Importing image";
    case ImageStatus.PENDING_UPLOAD:
      return "Pending";
    case ImageStatus.DELETING:
      return "Deleting catalog image";
    case ImageStatus.FAILED:
      return "Image operation failed";
    default:
      return "Image status unavailable";
  }
}

export function formatSafeImageError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : "";
  for (const [pattern, msg] of IMAGE_ERROR_ALLOWLIST) {
    if (pattern.test(raw)) {
      return msg;
    }
  }
  return fallback;
}

export function formatSafeImageStatus(raw: string, status?: ImageStatus): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }
  for (const [pattern, msg] of IMAGE_ERROR_ALLOWLIST) {
    if (pattern.test(trimmed)) {
      return msg;
    }
  }
  for (const [pattern, msg] of IMAGE_STATUS_ALLOWLIST) {
    if (pattern.test(trimmed)) {
      return msg;
    }
  }
  return safeDefaultImageStatus(status);
}

type CleanupResult =
  | { status: "cleaned" }
  | { status: "unverified" }
  | { status: "failed"; errorMsg: string };

interface ActiveUploadSession {
  gen: number;
  chunkCtrl: AbortController;
  cancelRequested: boolean;
  cancelReason: string;
  initState: "pre_init" | "in_flight" | "resolved" | "failed";
  initPromise: Promise<{ imageId: string; token: string } | null> | null;
  session: { imageId: string; token: string } | null;
  abortPromise: Promise<CleanupResult> | null;
}

function formatCancelBanner(cleanup: CleanupResult): string {
  switch (cleanup.status) {
    case "cleaned":
      return "Upload cancelled and session cleaned up.";
    case "unverified":
      return "Upload cancelled locally; server session cleanup could not be verified.";
    case "failed":
      return `Upload cancelled locally, but session cleanup failed: ${cleanup.errorMsg}`;
  }
}

function inferFormatFromFilename(fileName: string): ImageFormat | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith(".qcow2")) return ImageFormat.QCOW2;
  if (lower.endsWith(".raw")) return ImageFormat.RAW;
  if (lower.endsWith(".img")) return ImageFormat.IMG;
  if (lower.endsWith(".iso")) return ImageFormat.ISO;
  return null;
}

function formatLabel(fmt: ImageFormat): string {
  switch (fmt) {
    case ImageFormat.QCOW2:
      return "QCOW2";
    case ImageFormat.RAW:
      return "RAW";
    case ImageFormat.IMG:
      return "IMG";
    case ImageFormat.ISO:
      return "ISO";
    case ImageFormat.OCI:
      return "OCI";
    default:
      return "UNKNOWN";
  }
}

function sourceLabel(src: ImageSourceType): string {
  switch (src) {
    case ImageSourceType.UPLOAD:
      return "Upload";
    case ImageSourceType.URL:
      return "URL";
    case ImageSourceType.OCI:
      return "OCI";
    default:
      return "Unknown";
  }
}

function formatBytesHuman(bytes: bigint): string {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let val = num;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

async function computeSha256Hex(file: File): Promise<string> {
  if (file.size > 32 * 1024 * 1024 || typeof crypto?.subtle?.digest !== "function") {
    return "";
  }
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function statusBadgeStyle(status: ImageStatus): {
  label: string;
  color: string;
  dot: string;
} {
  switch (status) {
    case ImageStatus.READY:
      return { label: "Ready", color: "#528bff", dot: "bg-[#528bff]" };
    case ImageStatus.PENDING_UPLOAD:
      return { label: "Pending", color: "#56b6c2", dot: "bg-[#56b6c2]" };
    case ImageStatus.UPLOADING:
      return { label: "Uploading", color: "#e5c07b", dot: "bg-[#e5c07b]" };
    case ImageStatus.IMPORTING:
      return { label: "Importing", color: "#e5c07b", dot: "bg-[#e5c07b]" };
    case ImageStatus.DELETING:
      return { label: "Deleting", color: "#e5c07b", dot: "bg-[#e5c07b]" };
    case ImageStatus.FAILED:
      return { label: "Failed", color: "#e06c75", dot: "bg-[#e06c75]" };
    default:
      return { label: "Unknown", color: "#abb2bf", dot: "bg-[#abb2bf]" };
  }
}

function isInFlight(status: ImageStatus): boolean {
  return (
    status === ImageStatus.PENDING_UPLOAD ||
    status === ImageStatus.UPLOADING ||
    status === ImageStatus.IMPORTING ||
    status === ImageStatus.DELETING
  );
}

export function ImagesView() {
  const images = useClusterStore((s) => s.images);
  const storagePools = useClusterStore((s) => s.storagePools);
  const setActiveNav = useClusterStore((s) => s.setActiveNav);
  const setLaunchImagePresetId = useClusterStore((s) => s.setLaunchImagePresetId);
  const setCreateWorkloadOpen = useClusterStore((s) => s.setCreateWorkloadOpen);
  const upsertCatalogImage = useClusterStore((s) => s.upsertCatalogImage);
  const removeCatalogImage = useClusterStore((s) => s.removeCatalogImage);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);
  const refreshAll = useClusterStore((s) => s.refreshAll);

  const [search, setSearch] = useState("");
  const [formatFilter, setFormatFilter] = useState<ImageFormat>(ImageFormat.UNSPECIFIED);
  const [statusFilter, setStatusFilter] = useState<ImageStatus>(ImageStatus.UNSPECIFIED);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<"upload" | "url" | "oci">("upload");

  const defaultPool = useMemo(() => {
    const def = storagePools.find((p) => p.defaultPool);
    return def?.name ?? storagePools[0]?.name ?? "";
  }, [storagePools]);

  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadName, setUploadName] = useState("");
  const [uploadOs, setUploadOs] = useState("Ubuntu 24.04");
  const [uploadArch, setUploadArch] = useState("amd64");
  const [uploadFormat, setUploadFormat] = useState<ImageFormat>(ImageFormat.QCOW2);
  const [uploadPool, setUploadPool] = useState("");
  const [uploadVirtualGib, setUploadVirtualGib] = useState("");
  const [uploadChecksum, setUploadChecksum] = useState("");
  const [uploadProgressPct, setUploadProgressPct] = useState(0);
  const [uploadBytesSent, setUploadBytesSent] = useState(0);
  const [uploadTotalBytes, setUploadTotalBytes] = useState(0);
  const [uploadActive, setUploadActive] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const activeUploadRef = useRef<ActiveUploadSession | null>(null);
  const uploadGenRef = useRef(0);
  const lastInferredNameRef = useRef("");

  const isCurrentSession = (sess: ActiveUploadSession | null) =>
    Boolean(sess && activeUploadRef.current === sess && uploadGenRef.current === sess.gen);

  const sendAbortForToken = (
    sess: ActiveUploadSession,
    sessionInfo: { imageId: string; token: string },
    reason: string
  ): Promise<CleanupResult> =>
    imageClient
      .abortImageUpload({
        imageId: sessionInfo.imageId,
        uploadSessionToken: sessionInfo.token,
        reason,
      })
      .then((res) => {
        if (res.image && uploadGenRef.current === sess.gen) {
          upsertCatalogImage(res.image);
        }
        return { status: "cleaned" as const };
      })
      .catch((err) => ({
        status: "failed" as const,
        errorMsg: formatSafeImageError(err, "Upload session cleanup failed"),
      }));

  const abortSessionOnce = (sess: ActiveUploadSession, reason: string): Promise<CleanupResult> => {
    sess.cancelRequested = true;
    if (!sess.cancelReason) {
      sess.cancelReason = reason;
    }
    sess.chunkCtrl.abort();
    if (sess.abortPromise) {
      return sess.abortPromise;
    }
    const finalReason = sess.cancelReason || reason;
    if (sess.session) {
      sess.abortPromise = sendAbortForToken(sess, sess.session, finalReason);
      return sess.abortPromise;
    }
    if (sess.initState === "pre_init") {
      sess.abortPromise = Promise.resolve({ status: "cleaned" });
      return sess.abortPromise;
    }
    if (sess.initState === "in_flight" && sess.initPromise) {
      sess.abortPromise = sess.initPromise.then((resolved) => {
        if (resolved) {
          return sendAbortForToken(sess, resolved, finalReason);
        }
        return { status: "unverified" as const };
      });
      return sess.abortPromise;
    }
    sess.abortPromise = Promise.resolve({ status: "unverified" });
    return sess.abortPromise;
  };

  useEffect(() => {
    return () => {
      const active = activeUploadRef.current;
      activeUploadRef.current = null;
      uploadGenRef.current += 1;
      if (active) {
        void abortSessionOnce(active, "View unmounted");
      }
    };
  }, []);

  const [urlInput, setUrlInput] = useState("");
  const [urlName, setUrlName] = useState("");
  const [urlOs, setUrlOs] = useState("Ubuntu 24.04");
  const [urlArch, setUrlArch] = useState("amd64");
  const [urlFormat, setUrlFormat] = useState<ImageFormat>(ImageFormat.QCOW2);
  const [urlPool, setUrlPool] = useState("");
  const [urlVirtualGib, setUrlVirtualGib] = useState("10");
  const [urlChecksum, setUrlChecksum] = useState("");
  const [urlSubmitting, setUrlSubmitting] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  const [ociName, setOciName] = useState("");
  const [ociRef, setOciRef] = useState("");
  const [ociOs, setOciOs] = useState("Ubuntu 24.04");
  const [ociArch, setOciArch] = useState("amd64");
  const [ociMinDisk, setOciMinDisk] = useState("10");
  const [ociSubmitting, setOciSubmitting] = useState(false);
  const [ociError, setOciError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<CatalogImage | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const totalCount = images.length;
  const readyCount = images.filter((i) => i.status === ImageStatus.READY).length;
  const inFlightCount = images.filter((i) => isInFlight(i.status)).length;
  const clonedCount = images.reduce((acc, i) => acc + (i.activeClones || 0), 0);

  const filteredImages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return images.filter((img) => {
      if (formatFilter !== ImageFormat.UNSPECIFIED && img.format !== formatFilter) {
        return false;
      }
      if (statusFilter !== ImageStatus.UNSPECIFIED && img.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        img.name.toLowerCase().includes(q) ||
        img.osFamily.toLowerCase().includes(q) ||
        redactImageUrl(img.sourceRef).toLowerCase().includes(q) ||
        img.storagePool.toLowerCase().includes(q)
      );
    });
  }, [images, formatFilter, statusFilter, search]);

  const handleSelectedFile = (file: File | null) => {
    setUploadError(null);
    setUploadProgressPct(0);
    setUploadBytesSent(0);
    setUploadTotalBytes(0);
    if (!file) {
      setUploadFile(null);
      if (uploadName === lastInferredNameRef.current) {
        setUploadName("");
        lastInferredNameRef.current = "";
      }
      return;
    }
    const inferred = inferFormatFromFilename(file.name);
    if (inferred === null) {
      setUploadFile(null);
      setUploadError(
        `Unsupported file extension for "${file.name}". Allowed: ${ALLOWED_UPLOAD_EXTS.join(", ")}.`
      );
      return;
    }
    setUploadFile(file);
    setUploadFormat(inferred);
    setUploadTotalBytes(file.size);
    if (!uploadName.trim() || uploadName === lastInferredNameRef.current) {
      const stripped = file.name.replace(/\.(qcow2|raw|img|iso)$/i, "");
      setUploadName(stripped);
      lastInferredNameRef.current = stripped;
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const dropped = event.dataTransfer.files?.[0] ?? null;
    handleSelectedFile(dropped);
  };

  const handleStartUpload = async (event: FormEvent) => {
    event.preventDefault();
    if (!uploadFile) {
      setUploadError("Select a .qcow2, .raw, .img, or .iso file first.");
      return;
    }
    const pool = (uploadPool || defaultPool).trim();
    if (!pool) {
      setUploadError("Select a target storage pool.");
      return;
    }

    setUploadError(null);
    setUploadActive(true);
    setUploadProgressPct(0);
    setUploadBytesSent(0);
    setUploadTotalBytes(uploadFile.size);
    const prev = activeUploadRef.current;
    if (prev) {
      void abortSessionOnce(prev, "Superseded by new upload");
    }
    const gen = ++uploadGenRef.current;
    const chunkCtrl = new AbortController();
    const currentSess: ActiveUploadSession = {
      gen,
      chunkCtrl,
      cancelRequested: false,
      cancelReason: "",
      initState: "pre_init",
      initPromise: null,
      session: null,
      abortPromise: null,
    };
    activeUploadRef.current = currentSess;

    try {
      const checksum = uploadChecksum.trim() || (await computeSha256Hex(uploadFile));
      if (!isCurrentSession(currentSess) || currentSess.cancelRequested || chunkCtrl.signal.aborted) {
        throw new Error("UPLOAD_ABORTED");
      }
      currentSess.initState = "in_flight";
      const initOutcomePromise = imageClient
        .initImageUpload({
          name: uploadName.trim() || uploadFile.name,
          osFamily: uploadOs.trim() || "Linux",
          arch: uploadArch.trim() || "amd64",
          format: uploadFormat,
          storagePool: pool,
          expectedSizeBytes: BigInt(uploadFile.size),
          virtualDiskGib: BigInt(Number.parseInt(uploadVirtualGib, 10) || 0),
          sha256Checksum: checksum,
        })
        .then((res) => {
          const imgId = res.image?.id ?? "";
          const tok = res.uploadSessionToken;
          if (imgId && tok) {
            const info = { imageId: imgId, token: tok };
            currentSess.session = info;
            currentSess.initState = "resolved";
            return { ok: true as const, res, info };
          }
          currentSess.initState = "failed";
          return { ok: false as const, err: new Error("Upload session initialization failed") };
        })
        .catch((err) => {
          currentSess.initState = "failed";
          return { ok: false as const, err };
        });
      currentSess.initPromise = initOutcomePromise.then((outcome) => (outcome.ok ? outcome.info : null));

      const outcome = await initOutcomePromise;
      if (!isCurrentSession(currentSess) || currentSess.cancelRequested || chunkCtrl.signal.aborted) {
        if (outcome.ok) {
          void abortSessionOnce(currentSess, currentSess.cancelReason || "Cancelled in web console");
        }
        throw new Error("UPLOAD_ABORTED");
      }
      if (!outcome.ok) {
        throw outcome.err;
      }
      const initRes = outcome.res;
      const { imageId, token } = outcome.info;
      if (initRes.image) {
        upsertCatalogImage(initRes.image);
      }

      const maxChunk = Number(initRes.maxChunkBytes || CHUNK_SIZE_BYTES);
      const chunkSize = Math.max(1024, Math.min(CHUNK_SIZE_BYTES, maxChunk));

      let offset = 0;
      let seq = 0;
      while (offset < uploadFile.size) {
        if (!isCurrentSession(currentSess) || currentSess.cancelRequested || chunkCtrl.signal.aborted) {
          throw new Error("UPLOAD_ABORTED");
        }
        const end = Math.min(uploadFile.size, offset + chunkSize);
        const sliceBuf = await uploadFile.slice(offset, end).arrayBuffer();
        if (!isCurrentSession(currentSess) || currentSess.cancelRequested || chunkCtrl.signal.aborted) {
          throw new Error("UPLOAD_ABORTED");
        }
        const chunkRes = await imageClient.uploadImageChunk(
          {
            imageId,
            uploadSessionToken: token,
            sequenceNumber: BigInt(seq),
            byteOffset: BigInt(offset),
            data: new Uint8Array(sliceBuf),
          },
          { signal: chunkCtrl.signal }
        );
        if (!isCurrentSession(currentSess) || currentSess.cancelRequested || chunkCtrl.signal.aborted) {
          throw new Error("UPLOAD_ABORTED");
        }
        offset = end;
        seq += 1;
        setUploadBytesSent(Number(chunkRes.bytesReceived || offset));
        setUploadProgressPct(
          chunkRes.progressPct || Math.round((offset / Math.max(1, uploadFile.size)) * 100)
        );
      }

      if (!isCurrentSession(currentSess) || currentSess.cancelRequested || chunkCtrl.signal.aborted) {
        throw new Error("UPLOAD_ABORTED");
      }

      const doneRes = await imageClient.completeImageUpload(
        {
          imageId,
          uploadSessionToken: token,
          totalChunks: BigInt(seq),
          totalBytes: BigInt(uploadFile.size),
          sha256Checksum: checksum,
        },
        { signal: chunkCtrl.signal }
      );
      if (!isCurrentSession(currentSess) || currentSess.cancelRequested) {
        return;
      }
      if (doneRes.image) {
        upsertCatalogImage(doneRes.image);
      }
      applyMutationReceipt(doneRes.receipt);
      activeUploadRef.current = null;
      lastInferredNameRef.current = "";
      setUploadActive(false);
      setUploadFile(null);
      setUploadName("");
      setUploadChecksum("");
      setUploadProgressPct(100);
      setDrawerOpen(false);
      await refreshAll();
    } catch (err) {
      if (!isCurrentSession(currentSess)) {
        return;
      }
      if (currentSess.cancelRequested || chunkCtrl.signal.aborted) {
        const cleanup = await abortSessionOnce(currentSess, "Cancelled in web console");
        if (!isCurrentSession(currentSess)) {
          return;
        }
        activeUploadRef.current = null;
        setUploadActive(false);
        setUploadProgressPct(0);
        setUploadBytesSent(0);
        setUploadError(formatCancelBanner(cleanup));
        return;
      }
      activeUploadRef.current = null;
      setUploadActive(false);
      setUploadProgressPct(0);
      setUploadBytesSent(0);
      setUploadError(formatSafeImageError(err, "Image upload failed"));
    }
  };

  const handleCancelActiveUpload = async () => {
    const sess = activeUploadRef.current;
    if (!sess) {
      setUploadActive(false);
      setUploadProgressPct(0);
      setUploadBytesSent(0);
      return;
    }
    const cancelGen = sess.gen;
    const cleanupPromise = abortSessionOnce(sess, "Cancelled by operator");
    activeUploadRef.current = null;
    if (uploadName === lastInferredNameRef.current) {
      setUploadName("");
      lastInferredNameRef.current = "";
    }
    setUploadActive(false);
    setUploadProgressPct(0);
    setUploadBytesSent(0);
    setUploadError("Cancelling upload...");

    const cleanup = await cleanupPromise;
    if (uploadGenRef.current !== cancelGen || activeUploadRef.current !== null) {
      return;
    }
    setUploadError(formatCancelBanner(cleanup));
  };

  const handleUrlImport = async (event: FormEvent) => {
    event.preventDefault();
    setUrlError(null);
    const trimmedUrl = urlInput.trim();
    if (!trimmedUrl) {
      setUrlError("Source URL is required.");
      return;
    }
    const pool = (urlPool || defaultPool).trim();
    if (!pool) {
      setUrlError("Select a target storage pool.");
      return;
    }
    setUrlSubmitting(true);
    try {
      const res = await imageClient.createImageFromUrl({
        name: urlName.trim() || "imported-image",
        osFamily: urlOs.trim() || "Linux",
        arch: urlArch.trim() || "amd64",
        format: urlFormat,
        sourceUrl: trimmedUrl,
        storagePool: pool,
        virtualDiskGib: BigInt(Number.parseInt(urlVirtualGib, 10) || 10),
        sha256Checksum: urlChecksum.trim(),
      });
      if (res.image) {
        upsertCatalogImage(res.image);
      }
      applyMutationReceipt(res.receipt);
      setUrlInput("");
      setUrlName("");
      setUrlChecksum("");
      setDrawerOpen(false);
      await refreshAll();
    } catch (err) {
      setUrlError(formatSafeImageError(err, "URL import failed"));
    } finally {
      setUrlSubmitting(false);
    }
  };

  const handleOciRegister = async (event: FormEvent) => {
    event.preventDefault();
    setOciError(null);
    if (!ociName.trim() || !ociRef.trim()) {
      setOciError("Name and OCI containerDisk reference are required.");
      return;
    }
    setOciSubmitting(true);
    try {
      const res = await imageClient.registerOciImage({
        name: ociName.trim(),
        osFamily: ociOs.trim() || "Linux",
        arch: ociArch.trim() || "amd64",
        ociRef: ociRef.trim(),
        minDiskGib: BigInt(Number.parseInt(ociMinDisk, 10) || 10),
      });
      if (res.image) {
        upsertCatalogImage(res.image);
      }
      applyMutationReceipt(res.receipt);
      setOciName("");
      setOciRef("");
      setDrawerOpen(false);
      await refreshAll();
    } catch (err) {
      setOciError(formatSafeImageError(err, "OCI registration failed"));
    } finally {
      setOciSubmitting(false);
    }
  };

  const handleLaunchVm = (img: CatalogImage) => {
    setLaunchImagePresetId(img.id);
    setActiveNav("workloads");
    setCreateWorkloadOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeletePending(true);
    setActionError(null);
    try {
      const res = await imageClient.deleteImage({ id: deleteTarget.id });
      removeCatalogImage(deleteTarget.id);
      applyMutationReceipt(res.receipt);
      setDeleteTarget(null);
      await refreshAll();
    } catch (err) {
      setActionError(formatSafeImageError(err, "Delete image failed"));
      setDeleteTarget(null);
    } finally {
      setDeletePending(false);
    }
  };

  return (
    <div
      data-testid="images-view"
      className="flex h-full flex-col gap-4 bg-[#181a1f] p-5 text-[#e6e9ef]"
    >
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-[16px] font-semibold tracking-tight text-[#e6e9ef]">
            Images
          </h1>
          <p className="text-[12px] text-[#abb2bf]">
            Internal Glance-style image repository backed by CDI golden DataSources & containerDisks.
          </p>
        </div>
        <button
          type="button"
          data-testid="open-import-image-btn"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex h-8 items-center gap-1.5 rounded-[4px] bg-[#528bff] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#3b77f0]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Import Image</span>
        </button>
      </div>

      <div
        data-testid="images-kpi-strip"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <div className="rounded-[4px] border border-[#2c313c] bg-[#1f2228] px-3.5 py-2.5">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[#abb2bf]">
            TOTAL IMAGES
          </div>
          <div
            data-testid="kpi-total-images"
            className="mono-telemetry mt-1 text-[20px] font-semibold text-[#e6e9ef]"
          >
            {totalCount}
          </div>
        </div>
        <div className="rounded-[4px] border border-[#2c313c] bg-[#1f2228] px-3.5 py-2.5">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[#abb2bf]">
            READY
          </div>
          <div
            data-testid="kpi-ready-images"
            className="mono-telemetry mt-1 text-[20px] font-semibold text-[#528bff]"
          >
            {readyCount}
          </div>
        </div>
        <div className="rounded-[4px] border border-[#2c313c] bg-[#1f2228] px-3.5 py-2.5">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[#abb2bf]">
            IN-FLIGHT
          </div>
          <div
            data-testid="kpi-inflight-images"
            className="mono-telemetry mt-1 text-[20px] font-semibold text-[#e5c07b]"
          >
            {inFlightCount}
          </div>
        </div>
        <div className="rounded-[4px] border border-[#2c313c] bg-[#1f2228] px-3.5 py-2.5">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[#abb2bf]">
            CLONED VMS
          </div>
          <div
            data-testid="kpi-cloned-vms"
            className="mono-telemetry mt-1 text-[20px] font-semibold text-[#56b6c2]"
          >
            {clonedCount}
          </div>
        </div>
      </div>

      {actionError ? (
        <div
          role="alert"
          className="flex items-center justify-between rounded-[4px] border border-[#e06c75]/50 bg-[#e06c75]/10 px-3 py-2 text-[12px] text-[#e06c75]"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-[#e06c75] hover:opacity-80"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[4px] border border-[#2c313c] bg-[#1f2228] px-3 py-2">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-[#7f848e]" />
          <input
            type="text"
            aria-label="Filter images"
            placeholder="Filter by name, OS, pool, or source..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-7 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] pr-2.5 pl-8 text-[12px] text-[#e6e9ef] placeholder-[#7f848e]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: ImageFormat.UNSPECIFIED, label: "All" },
            { id: ImageFormat.QCOW2, label: "QCOW2" },
            { id: ImageFormat.ISO, label: "ISO" },
            { id: ImageFormat.RAW, label: "RAW" },
            { id: ImageFormat.OCI, label: "OCI" },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => setFormatFilter(chip.id)}
              className={`h-6 rounded-[4px] border px-2 text-[11px] font-medium ${
                formatFilter === chip.id
                  ? "border-[#528bff] bg-[#528bff]/20 text-[#e6e9ef]"
                  : "border-[#2c313c] bg-[#262a32] text-[#abb2bf] hover:text-[#e6e9ef]"
              }`}
            >
              {chip.label}
            </button>
          ))}

          <span className="mx-1 h-4 w-px bg-[#2c313c]" />

          {[
            { id: ImageStatus.UNSPECIFIED, label: "Any Status" },
            { id: ImageStatus.READY, label: "Ready" },
            { id: ImageStatus.FAILED, label: "Failed" },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => setStatusFilter(chip.id)}
              className={`h-6 rounded-[4px] border px-2 text-[11px] font-medium ${
                statusFilter === chip.id
                  ? "border-[#56b6c2] bg-[#56b6c2]/20 text-[#e6e9ef]"
                  : "border-[#2c313c] bg-[#262a32] text-[#abb2bf] hover:text-[#e6e9ef]"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-[4px] border border-[#2c313c] bg-[#1f2228]">
        <table className="w-full border-collapse text-left text-[12px]">
          <thead className="border-b border-[#2c313c] bg-[#262a32] text-[10px] font-medium uppercase tracking-wider text-[#abb2bf]">
            <tr>
              <th className="px-3.5 py-2.5">IMAGE</th>
              <th className="px-3.5 py-2.5">FORMAT</th>
              <th className="px-3.5 py-2.5">SOURCE</th>
              <th className="px-3.5 py-2.5">POOL</th>
              <th className="px-3.5 py-2.5">SIZE / MIN DISK</th>
              <th className="px-3.5 py-2.5">CLONES</th>
              <th className="px-3.5 py-2.5">STATUS</th>
              <th className="px-3.5 py-2.5 text-right">ACTIONS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2c313c]">
            {filteredImages.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-[#abb2bf]">
                  No catalog images match your current filters. Click{" "}
                  <span className="font-medium text-[#e6e9ef]">+ Import Image</span> to upload a VM image or register an OCI reference.
                </td>
              </tr>
            ) : (
              filteredImages.map((img) => {
                const badge = statusBadgeStyle(img.status);
                const locked = img.activeClones > 0 || isInFlight(img.status);
                const redactedRef = img.sourceRef ? redactImageUrl(img.sourceRef) : "";
                return (
                  <tr
                    key={img.id}
                    data-testid={`image-row-${img.id}`}
                    className="hover:bg-[#262a32]/60"
                  >
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium text-[#e6e9ef]">{img.name}</div>
                      <div className="mono-telemetry text-[11px] text-[#7f848e]">
                        {img.osFamily || "Linux"} · {img.arch || "amd64"} · {img.id}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span className="mono-telemetry rounded-[3px] border border-[#2c313c] bg-[#262a32] px-1.5 py-0.5 text-[11px] text-[#56b6c2]">
                        {formatLabel(img.format)}
                      </span>
                    </td>
                    <td className="max-w-[220px] px-3.5 py-2.5">
                      <div className="text-[11px] text-[#e6e9ef]">
                        {sourceLabel(img.sourceType)}
                      </div>
                      {redactedRef ? (
                        <div
                          title={redactedRef}
                          className="mono-telemetry truncate text-[11px] text-[#7f848e]"
                        >
                          {redactedRef}
                        </div>
                      ) : null}
                    </td>
                    <td className="mono-telemetry px-3.5 py-2.5 text-[11px] text-[#abb2bf]">
                      {img.storagePool || "—"}
                    </td>
                    <td className="mono-telemetry px-3.5 py-2.5 text-[11px] text-[#abb2bf]">
                      <div>{formatBytesHuman(img.sizeBytes)}</div>
                      <div className="text-[#7f848e]">
                        min {String(img.minDiskGib || img.virtualDiskGib || 1)} GiB
                      </div>
                    </td>
                    <td className="mono-telemetry px-3.5 py-2.5 text-[12px] text-[#e6e9ef]">
                      {img.activeClones}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span
                        className="mono-telemetry inline-flex items-center gap-1.5 rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2 py-0.5 text-[11px]"
                        style={{ color: badge.color }}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
                        <span>{badge.label}</span>
                        {isInFlight(img.status) && img.progressPct > 0 ? (
                          <span>{img.progressPct}%</span>
                        ) : null}
                      </span>
                      {img.statusMessage ? (
                        <div className="mt-0.5 max-w-[180px] truncate text-[10px] text-[#7f848e]">
                          {formatSafeImageStatus(img.statusMessage, img.status)}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid={`launch-vm-${img.id}`}
                          disabled={img.status !== ImageStatus.READY}
                          onClick={() => handleLaunchVm(img)}
                          className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#528bff]/50 bg-[#528bff]/15 px-2 text-[11px] font-medium text-[#e6e9ef] hover:bg-[#528bff]/30 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Rocket className="h-3 w-3 text-[#528bff]" />
                          <span>Launch VM</span>
                        </button>
                        <button
                          type="button"
                          data-testid={`delete-image-${img.id}`}
                          disabled={locked}
                          title={
                            img.activeClones > 0
                              ? `Cannot delete while ${img.activeClones} active clone(s) or VM(s) reference this image`
                              : isInFlight(img.status)
                                ? "Cannot delete while image operation is in-flight"
                                : "Delete catalog image"
                          }
                          onClick={() => setDeleteTarget(img)}
                          className="inline-flex h-7 items-center justify-center rounded-[4px] border border-[#2c313c] bg-[#262a32] px-2 text-[#e06c75] hover:border-[#e06c75]/50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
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

      {drawerOpen ? (
        <div
          data-testid="import-image-drawer"
          role="region"
          aria-label="Import Image"
          className="fixed inset-y-[36px] right-0 z-30 flex w-[420px] flex-col border-l border-[#2c313c] bg-[#1f2228]"
        >
          <div className="flex items-center justify-between border-b border-[#2c313c] px-4 py-3">
            <div>
              <h2 className="text-[13px] font-semibold text-[#e6e9ef]">
                Import Image
              </h2>
              <p className="mono-telemetry text-[11px] text-[#7f848e]">
                namespace: ark-images
              </p>
            </div>
            <button
              type="button"
              aria-label="Close import drawer"
              onClick={() => {
                if (!uploadActive) setDrawerOpen(false);
              }}
              className="rounded-[4px] border border-[#2c313c] bg-[#181a1f] p-1 text-[#abb2bf] hover:text-[#e6e9ef]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-3 border-b border-[#2c313c] bg-[#181a1f] p-1 text-[11px]">
            {[
              { id: "upload" as const, label: "Upload File", icon: Upload },
              { id: "url" as const, label: "From URL", icon: Globe },
              { id: "oci" as const, label: "Register OCI", icon: Layers },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`import-tab-${tab.id}`}
                  onClick={() => setDrawerTab(tab.id)}
                  className={`flex items-center justify-center gap-1.5 rounded-[4px] py-1.5 font-medium ${
                    drawerTab === tab.id
                      ? "bg-[#262a32] text-[#e6e9ef]"
                      : "text-[#abb2bf] hover:text-[#e6e9ef]"
                  }`}
                >
                  <Icon className="h-3 w-3 text-[#528bff]" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {drawerTab === "upload" ? (
              <form onSubmit={(e) => void handleStartUpload(e)} className="space-y-3">
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  className="rounded-[4px] border border-dashed border-[#2c313c] bg-[#181a1f] p-4 text-center"
                >
                  <Upload className="mx-auto h-5 w-5 text-[#528bff]" />
                  <p className="mt-1.5 text-[12px] text-[#e6e9ef]">
                    {uploadFile ? uploadFile.name : "Drop .qcow2, .raw, .img, or .iso file here"}
                  </p>
                  <p className="mono-telemetry mt-0.5 text-[11px] text-[#7f848e]">
                    {uploadFile
                      ? `${formatBytesHuman(BigInt(uploadFile.size))} · 4 MiB sequential stream`
                      : "4 MiB chunks straight to cdi-uploadproxy (no buffering)"}
                  </p>
                  <label className="mt-2.5 inline-flex cursor-pointer items-center rounded-[4px] border border-[#2c313c] bg-[#262a32] px-2.5 py-1 text-[11px] font-medium text-[#e6e9ef] hover:border-[#528bff]">
                    <span>Choose Image File</span>
                    <input
                      data-testid="upload-file-input"
                      type="file"
                      accept=".qcow2,.raw,.img,.iso"
                      className="hidden"
                      onChange={(e) => handleSelectedFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                    Image Name
                  </label>
                  <input
                    type="text"
                    required
                    value={uploadName}
                    onChange={(e) => setUploadName(e.target.value)}
                    placeholder="ubuntu-2404-server"
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2.5 text-[12px] text-[#e6e9ef]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      OS Family
                    </label>
                    <input
                      type="text"
                      value={uploadOs}
                      onChange={(e) => setUploadOs(e.target.value)}
                      className="h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2.5 text-[12px] text-[#e6e9ef]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      Arch
                    </label>
                    <select
                      value={uploadArch}
                      onChange={(e) => setUploadArch(e.target.value)}
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2 text-[12px] text-[#e6e9ef]"
                    >
                      <option value="amd64">amd64</option>
                      <option value="arm64">arm64</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      Target Storage Pool
                    </label>
                    <select
                      value={uploadPool || defaultPool}
                      onChange={(e) => setUploadPool(e.target.value)}
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2 text-[12px] text-[#e6e9ef]"
                    >
                      {storagePools.map((p) => (
                        <option key={p.name} value={p.name}>
                          {p.name}
                          {p.defaultPool ? " (default)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      Virtual GiB (Opt)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={uploadVirtualGib}
                      onChange={(e) => setUploadVirtualGib(e.target.value)}
                      placeholder="auto"
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2.5 text-[12px] text-[#e6e9ef]"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                    SHA-256 Checksum (Optional)
                  </label>
                  <input
                    type="text"
                    value={uploadChecksum}
                    onChange={(e) => setUploadChecksum(e.target.value)}
                    placeholder="Auto-computed for <=32 MiB or enter 64-hex digest"
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2.5 text-[12px] text-[#e6e9ef]"
                  />
                </div>

                {uploadActive || uploadProgressPct > 0 ? (
                  <div
                    data-testid="upload-progress-box"
                    className="rounded-[4px] border border-[#2c313c] bg-[#181a1f] p-2.5"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#e5c07b]">Streaming to CDI...</span>
                      <span className="mono-telemetry text-[#e6e9ef]">
                        {uploadProgressPct}% ({formatBytesHuman(BigInt(uploadBytesSent))} /{" "}
                        {formatBytesHuman(BigInt(uploadTotalBytes))})
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-[4px] bg-[#262a32]">
                      <div
                        className="h-full bg-[#528bff] transition-all"
                        style={{ width: `${uploadProgressPct}%` }}
                      />
                    </div>
                  </div>
                ) : null}

                {uploadError ? (
                  <div
                    data-testid="upload-error-banner"
                    role="alert"
                    className="rounded-[4px] border border-[#e06c75]/50 bg-[#e06c75]/10 px-3 py-2 text-[12px] text-[#e06c75]"
                  >
                    {uploadError}
                  </div>
                ) : null}

                <div className="flex items-center justify-end gap-2 pt-2">
                  {uploadActive ? (
                    <button
                      type="button"
                      data-testid="cancel-upload-btn"
                      onClick={() => void handleCancelActiveUpload()}
                      className="h-8 rounded-[4px] border border-[#e06c75]/50 bg-[#e06c75]/10 px-3 text-[12px] font-medium text-[#e06c75]"
                    >
                      Cancel Upload
                    </button>
                  ) : null}
                  <button
                    type="submit"
                    data-testid="submit-upload-btn"
                    disabled={uploadActive || !uploadFile}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[4px] bg-[#528bff] px-3.5 text-[12px] font-medium text-[#fafafa] disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{uploadActive ? "Uploading..." : "Upload Image"}</span>
                  </button>
                </div>
              </form>
            ) : drawerTab === "url" ? (
              <form onSubmit={(e) => void handleUrlImport(e)} className="space-y-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                    Source HTTP(S) URL
                  </label>
                  <input
                    type="url"
                    required
                    data-testid="url-source-input"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://cloud-images.ubuntu.com/noble/current/noble-server-cloudimg-amd64.img"
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2.5 text-[12px] text-[#e6e9ef]"
                  />
                  {urlInput.trim() ? (
                    <div
                      data-testid="url-redacted-preview"
                      className="mono-telemetry mt-1 truncate text-[11px] text-[#56b6c2]"
                    >
                      Catalog record: {redactImageUrl(urlInput)}
                    </div>
                  ) : null}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                    Image Name
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="url-name-input"
                    value={urlName}
                    onChange={(e) => setUrlName(e.target.value)}
                    placeholder="ubuntu-2404-noble"
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2.5 text-[12px] text-[#e6e9ef]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      Format
                    </label>
                    <select
                      value={urlFormat}
                      onChange={(e) => setUrlFormat(Number(e.target.value) as ImageFormat)}
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2 text-[12px] text-[#e6e9ef]"
                    >
                      <option value={ImageFormat.QCOW2}>QCOW2</option>
                      <option value={ImageFormat.RAW}>RAW</option>
                      <option value={ImageFormat.IMG}>IMG</option>
                      <option value={ImageFormat.ISO}>ISO</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      Target Storage Pool
                    </label>
                    <select
                      value={urlPool || defaultPool}
                      onChange={(e) => setUrlPool(e.target.value)}
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2 text-[12px] text-[#e6e9ef]"
                    >
                      {storagePools.map((p) => (
                        <option key={p.name} value={p.name}>
                          {p.name}
                          {p.defaultPool ? " (default)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      OS Family
                    </label>
                    <input
                      type="text"
                      value={urlOs}
                      onChange={(e) => setUrlOs(e.target.value)}
                      className="h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2.5 text-[12px] text-[#e6e9ef]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      Virtual GiB
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={urlVirtualGib}
                      onChange={(e) => setUrlVirtualGib(e.target.value)}
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2.5 text-[12px] text-[#e6e9ef]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      Arch
                    </label>
                    <select
                      value={urlArch}
                      onChange={(e) => setUrlArch(e.target.value)}
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2 text-[12px] text-[#e6e9ef]"
                    >
                      <option value="amd64">amd64</option>
                      <option value="arm64">arm64</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      SHA-256 (Optional)
                    </label>
                    <input
                      type="text"
                      value={urlChecksum}
                      onChange={(e) => setUrlChecksum(e.target.value)}
                      placeholder="64-hex digest"
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2.5 text-[12px] text-[#e6e9ef]"
                    />
                  </div>
                </div>

                {urlError ? (
                  <div
                    role="alert"
                    data-testid="url-error-banner"
                    className="rounded-[4px] border border-[#e06c75]/50 bg-[#e06c75]/10 px-3 py-2 text-[12px] text-[#e06c75]"
                  >
                    {urlError}
                  </div>
                ) : null}

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    data-testid="submit-url-import-btn"
                    disabled={urlSubmitting}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[4px] bg-[#528bff] px-3.5 text-[12px] font-medium text-[#fafafa] disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{urlSubmitting ? "Starting Import..." : "Import from URL"}</span>
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={(e) => void handleOciRegister(e)} className="space-y-3">
                <div>
                  <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                    Quick Presets
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {OCI_PRESETS.map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        data-testid={`oci-preset-${preset.name}`}
                        onClick={() => {
                          setOciName(preset.name);
                          setOciOs(preset.osFamily);
                          setOciArch(preset.arch);
                          setOciRef(preset.ociRef);
                          setOciMinDisk(String(preset.minDiskGib));
                        }}
                        className="rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2.5 py-1.5 text-left hover:border-[#528bff]"
                      >
                        <div className="text-[11px] font-medium text-[#e6e9ef]">
                          {preset.osFamily}
                        </div>
                        <div className="mono-telemetry truncate text-[10px] text-[#7f848e]">
                          {preset.ociRef}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                    Image Name
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="oci-name-input"
                    value={ociName}
                    onChange={(e) => setOciName(e.target.value)}
                    placeholder="ubuntu-2404-oci"
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2.5 text-[12px] text-[#e6e9ef]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                    OCI ContainerDisk Reference
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="oci-ref-input"
                    value={ociRef}
                    onChange={(e) => setOciRef(e.target.value)}
                    placeholder="quay.io/containerdisks/ubuntu:24.04"
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2.5 text-[12px] text-[#e6e9ef]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      OS Family
                    </label>
                    <input
                      type="text"
                      value={ociOs}
                      onChange={(e) => setOciOs(e.target.value)}
                      className="h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2 text-[12px] text-[#e6e9ef]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      Arch
                    </label>
                    <select
                      value={ociArch}
                      onChange={(e) => setOciArch(e.target.value)}
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2 text-[12px] text-[#e6e9ef]"
                    >
                      <option value="amd64">amd64</option>
                      <option value="arm64">arm64</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#abb2bf]">
                      Min GiB
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={ociMinDisk}
                      onChange={(e) => setOciMinDisk(e.target.value)}
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#2c313c] bg-[#181a1f] px-2 text-[12px] text-[#e6e9ef]"
                    />
                  </div>
                </div>

                {ociError ? (
                  <div
                    role="alert"
                    className="rounded-[4px] border border-[#e06c75]/50 bg-[#e06c75]/10 px-3 py-2 text-[12px] text-[#e06c75]"
                  >
                    {ociError}
                  </div>
                ) : null}

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    data-testid="submit-oci-btn"
                    disabled={ociSubmitting}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[4px] bg-[#528bff] px-3.5 text-[12px] font-medium text-[#fafafa] disabled:opacity-50"
                  >
                    <HardDrive className="h-3.5 w-3.5" />
                    <span>{ociSubmitting ? "Registering..." : "Register OCI Image"}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      ) : null}

      {deleteTarget ? (
        <div
          data-testid="delete-image-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm delete catalog image"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md rounded-[4px] border border-[#2c313c] bg-[#1f2228] p-4 shadow-lg">
            <h3 className="text-[14px] font-semibold text-[#e6e9ef]">
              Delete Catalog Image
            </h3>
            <p className="mt-2 text-[12px] text-[#abb2bf]">
              Permanently delete{" "}
              <span className="mono-telemetry font-medium text-[#e6e9ef]">
                {deleteTarget.name}
              </span>{" "}
              and its golden DataSource/DataVolume objects from{" "}
              <span className="mono-telemetry">ark-images</span>?
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-8 rounded-[4px] border border-[#2c313c] bg-[#262a32] px-3 text-[12px] text-[#abb2bf]"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-delete-image-btn"
                disabled={deletePending}
                onClick={() => void handleConfirmDelete()}
                className="h-8 rounded-[4px] bg-[#e06c75] px-3.5 text-[12px] font-medium text-[#fafafa] disabled:opacity-50"
              >
                {deletePending ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
