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
import {
  NetworkDiagnosticsService,
  NetworkService,
  PatchBayService,
} from "@ark/proto/ark/v1/network_pb";
import { NodeService } from "@ark/proto/ark/v1/node_pb";
import { PluginService } from "@ark/proto/ark/v1/plugin_pb";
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

let unauthorizedHandler: (() => void) | null = null;

export function registerUnauthorizedHandler(handler: () => void): void {
  unauthorizedHandler = handler;
}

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
  const token = getAuthToken();
  if (token) {
    req.header.set("Authorization", `Bearer ${token}`);
  }
  try {
    return await next(req);
  } catch (err) {
    if (
      (err instanceof ConnectError && err.code === Code.Unauthenticated) ||
      (typeof err === "object" &&
        err !== null &&
        "status" in err &&
        (err as { status?: number }).status === 401)
    ) {
      clearAuthToken();
      unauthorizedHandler?.();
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
  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  try {
    const res = await fetch(`${apiBaseUrl}/api/v1/auth/me`, {
      method: "GET",
      headers,
    });
    if (res.status === 401) {
      clearAuthToken();
      unauthorizedHandler?.();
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
  interceptors: [authInterceptor],
});

export const workloadClient = createClient(WorkloadService, transport);
export const networkClient = createClient(NetworkService, transport);
export const networkDiagnosticsClient = createClient(NetworkDiagnosticsService, transport);
export const patchBayClient = createClient(PatchBayService, transport);
export const storageClient = createClient(StorageService, transport);
export const nodeClient = createClient(NodeService, transport);
export const activityClient = createClient(ActivityService, transport);
export const timeMachineClient = createClient(TimeMachineService, transport);
export const pluginClient = createClient(PluginService, transport);
export const transactionClient = createClient(TransactionService, transport);
export const intentClient = createClient(IntentService, transport);
