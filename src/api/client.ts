import {
  Code,
  ConnectError,
  createClient,
  type Interceptor,
} from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import {
  ActivityService,
  TimeMachineService,
} from "@ark/proto/ark/v1/activity_pb";
import { ImageService } from "@ark/proto/ark/v1/image_pb";
import {
  NetworkDiagnosticsService,
  NetworkService,
  PatchBayService,
} from "@ark/proto/ark/v1/network_pb";
import { MigrationService } from "@ark/proto/ark/v1/migration_pb";
import { NodeService } from "@ark/proto/ark/v1/node_pb";
import {
  DnsDhcpService,
  FaasService,
  PluginConfigService,
  PluginService,
} from "@ark/proto/ark/v1/plugin_pb";
import { StorageAdminService } from "@ark/proto/ark/v1/storage_admin_pb";
import { StorageService } from "@ark/proto/ark/v1/storage_pb";
import {
  IntentService,
  TransactionService,
} from "@ark/proto/ark/v1/transaction_pb";
import { WorkloadService } from "@ark/proto/ark/v1/workload_pb";

const AUTH_TOKEN_KEY = "ark_auth_token";

const rawBaseUrl = import.meta.env.VITE_API_BASE_URL;
export const apiBaseUrl =
  rawBaseUrl === ""
    ? window.location.origin
    : (rawBaseUrl ?? "http://localhost:8080");

let unauthorizedHandler: ((failedGeneration: number) => void) | null = null;
let authSessionGeneration = 0;
let sessionAbortController = new AbortController();

export function registerUnauthorizedHandler(
  handler: (failedGeneration: number) => void
): void {
  unauthorizedHandler = handler;
}

export function getAuthSessionGeneration(): number {
  return authSessionGeneration;
}

export function advanceAuthSession(): number {
  authSessionGeneration += 1;
  sessionAbortController.abort();
  sessionAbortController = new AbortController();
  return authSessionGeneration;
}

export function getSessionAbortSignal(): AbortSignal {
  return sessionAbortController.signal;
}

function combineAbortSignals(
  inputSignal?: AbortSignal | null,
  sessionSignal?: AbortSignal
): AbortSignal {
  if (!inputSignal) {
    return sessionSignal ?? sessionAbortController.signal;
  }
  if (!sessionSignal) {
    return inputSignal;
  }
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([inputSignal, sessionSignal]);
  }
  const combined = new AbortController();
  const onAbort = () => combined.abort();
  if (inputSignal.aborted || sessionSignal.aborted) {
    combined.abort();
    return combined.signal;
  }
  inputSignal.addEventListener("abort", onAbort, { once: true });
  sessionSignal.addEventListener("abort", onAbort, { once: true });
  return combined.signal;
}

const sessionAwareFetch: typeof globalThis.fetch = (input, init) => {
  const requestSignal =
    init?.signal ?? (input instanceof Request ? input.signal : undefined);
  const signal = combineAbortSignals(requestSignal, sessionAbortController.signal);
  return globalThis.fetch(input, { ...init, signal });
};

export function getAuthToken(): string | null {
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string): void {
  try {
    window.localStorage.setItem(AUTH_TOKEN_KEY, token);
  } catch {
    return;
  }
}

export function clearAuthToken(): void {
  try {
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    return;
  }
}

const authInterceptor: Interceptor = (next) => async (req) => {
  const reqGen = authSessionGeneration;
  const token = getAuthToken();
  if (token) {
    req.header.set("Authorization", `Bearer ${token}`);
  }
  try {
    return await next(req);
  } catch (err) {
    if (
      reqGen === authSessionGeneration &&
      ((err instanceof ConnectError && err.code === Code.Unauthenticated) ||
        (typeof err === "object" &&
          err !== null &&
          "status" in err &&
          (err as { status?: number }).status === 401))
    ) {
      unauthorizedHandler?.(reqGen);
    }
    throw err;
  }
};

export interface LoginResult {
  token: string;
  username: string;
}

export interface AuthStatusResult {
  authenticated: boolean;
  requiresAuth: boolean;
  username?: string;
}

export async function loginWithPassword(
  username: string,
  password: string
): Promise<LoginResult> {
  const res = await fetch(`${apiBaseUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  let payload: Record<string, unknown> = {};
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  if (!res.ok) {
    const message =
      typeof payload.error === "string"
        ? payload.error
        : typeof payload.message === "string"
          ? payload.message
          : `Authentication failed (${res.status})`;
    throw new Error(message);
  }
  const token =
    typeof payload.token === "string"
      ? payload.token
      : typeof payload.accessToken === "string"
        ? payload.accessToken
        : typeof payload.access_token === "string"
          ? payload.access_token
          : "";
  if (!token) {
    throw new Error("Missing authentication token in response");
  }
  advanceAuthSession();
  setAuthToken(token);
  const resolvedUser =
    typeof payload.actor === "string" && payload.actor
      ? payload.actor
      : typeof payload.username === "string" && payload.username
        ? payload.username
        : username;
  return { token, username: resolvedUser };
}

export async function checkAuthStatus(): Promise<AuthStatusResult> {
  const reqGen = authSessionGeneration;
  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  try {
    const res = await globalThis.fetch(`${apiBaseUrl}/api/v1/auth/me`, {
      method: "GET",
      headers,
      signal: sessionAbortController.signal,
    });
    if (reqGen !== authSessionGeneration) {
      return { authenticated: Boolean(getAuthToken()), requiresAuth: false };
    }
    if (res.status === 401) {
      unauthorizedHandler?.(reqGen);
      return { authenticated: false, requiresAuth: true };
    }
    if (!res.ok) {
      return { authenticated: false, requiresAuth: false };
    }
    try {
      const data = (await res.json()) as Record<string, unknown>;
      const authenticated =
        typeof data.authenticated === "boolean" ? data.authenticated : true;
      const resolvedUser =
        typeof data.actor === "string" && data.actor
          ? data.actor
          : typeof data.username === "string" && data.username
            ? data.username
            : undefined;
      return {
        authenticated,
        requiresAuth: false,
        username: authenticated ? resolvedUser : undefined,
      };
    } catch {
      return { authenticated: true, requiresAuth: false };
    }
  } catch {
    return { authenticated: false, requiresAuth: false };
  }
}

export const transport = createConnectTransport({
  baseUrl: apiBaseUrl,
  fetch: sessionAwareFetch,
  interceptors: [authInterceptor],
});

export const workloadClient = createClient(WorkloadService, transport);
export const imageClient = createClient(ImageService, transport);
export const networkClient = createClient(NetworkService, transport);
export const networkDiagnosticsClient = createClient(NetworkDiagnosticsService, transport);
export const patchBayClient = createClient(PatchBayService, transport);
export const storageClient = createClient(StorageService, transport);
export const storageAdminClient = createClient(StorageAdminService, transport);
export const nodeClient = createClient(NodeService, transport);
export const activityClient = createClient(ActivityService, transport);
export const timeMachineClient = createClient(TimeMachineService, transport);
export const pluginClient = createClient(PluginService, transport);
export const pluginConfigClient = createClient(PluginConfigService, transport);
export const dnsDhcpClient = createClient(DnsDhcpService, transport);
export const faasClient = createClient(FaasService, transport);
export const migrationClient = createClient(MigrationService, transport);
export const transactionClient = createClient(TransactionService, transport);
export const intentClient = createClient(IntentService, transport);
