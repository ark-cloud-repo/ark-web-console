import { useEffect, useRef, useState, type FormEvent } from "react";
import { Terminal, X } from "lucide-react";
import { ConsoleKind } from "@ark/proto/ark/v1/workload_pb";
import { apiBaseUrl } from "../api/client";
import { useClusterStore } from "../store/clusterStore";

function buildWebSocketUrl(wsPath: string, ticket: string): string {
  const base = apiBaseUrl.replace(/^http/i, "ws").replace(/\/$/, "");
  const normalizedPath = wsPath.startsWith("/") ? wsPath : `/${wsPath}`;
  const url = new URL(`${base}${normalizedPath}`);
  url.searchParams.delete("token");
  if (ticket && !url.searchParams.has("ticket")) {
    url.searchParams.set("ticket", ticket);
  }
  return url.toString();
}

export function OnDemandConsole() {
  const session = useClusterStore((s) => s.consoleSession);
  const setConsoleSession = useClusterStore((s) => s.setConsoleSession);
  const sessionEpoch = useClusterStore((s) => s.sessionEpoch);
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const authRequired = useClusterStore((s) => s.authRequired);

  const [lines, setLines] = useState<string[]>([]);
  const [command, setCommand] = useState("");
  const [wsState, setWsState] = useState<"connecting" | "connected" | "closed">(
    "connecting"
  );
  const wsRef = useRef<WebSocket | null>(null);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (
      !session ||
      authRequired ||
      session.sessionEpoch !== sessionEpoch ||
      session.tenantId !== activeTenant
    ) {
      return;
    }
    const url = buildWebSocketUrl(session.wsPath, session.ticket);
    setWsState("connecting");
    setLines([
      `[ark-console-proxy] opening ${
        session.kind === ConsoleKind.POD_EXEC
          ? "pod/exec"
          : session.kind === ConsoleKind.VNC
            ? "noVNC"
            : "ttyS0"
      } for ${session.workloadName}`,
    ]);

    let active = true;
    const decoder = new TextDecoder();
    const appendChunk = (text: string) => {
      if (!active) return;
      const incoming = text.split(/\r?\n/).filter((l) => l.length > 0);
      if (incoming.length > 0) {
        setLines((prev) => [...prev, ...incoming]);
      }
    };

    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.onopen = () => {
      if (!active) return;
      setWsState("connected");
      setLines((prev) => [
        ...prev,
        `[connected] ${session.workloadName} (ws/console · ticket verified)`,
      ]);
    };

    ws.onmessage = (event) => {
      if (!active) return;
      const data = event.data;
      if (typeof data === "string") {
        appendChunk(data);
        return;
      }
      if (data instanceof ArrayBuffer) {
        appendChunk(decoder.decode(new Uint8Array(data), { stream: true }));
        return;
      }
      if (ArrayBuffer.isView(data)) {
        appendChunk(decoder.decode(data, { stream: true }));
        return;
      }
      if (typeof Blob !== "undefined" && data instanceof Blob) {
        void data
          .arrayBuffer()
          .then((buf) => {
            appendChunk(decoder.decode(new Uint8Array(buf), { stream: true }));
          })
          .catch(() => {});
      }
    };

    ws.onerror = () => {
      if (!active) return;
      setLines((prev) => [...prev, "[error] console stream interrupted"]);
    };

    ws.onclose = () => {
      if (!active) return;
      setWsState("closed");
      setLines((prev) => [...prev, "[closed] session terminated"]);
    };

    return () => {
      active = false;
      ws.close();
      wsRef.current = null;
    };
  }, [session, authRequired, sessionEpoch, activeTenant]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ block: "end" });
  }, [lines]);

  if (
    !session ||
    authRequired ||
    session.sessionEpoch !== sessionEpoch ||
    session.tenantId !== activeTenant
  ) {
    return null;
  }

  const handleSend = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = command;
    if (!trimmed) return;
    setLines((prev) => [...prev, `ark@${session.workloadName}:~$ ${trimmed}`]);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(`${trimmed}\n`);
    }
    setCommand("");
  };

  return (
    <section
      aria-label={`Interactive Console for ${session.workloadName}`}
      data-testid="on-demand-console"
      className="fixed bottom-4 left-[236px] z-40 flex h-[320px] w-[540px] flex-col rounded-[4px] border border-[#3f3f46] bg-[#09090b]"
    >
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#27272a] bg-[#1f1f23] px-3">
        <div className="flex items-center gap-2">
          <Terminal className="h-3.5 w-3.5 text-[#a78bfa]" />
          <span className="mono-telemetry text-[11px] font-medium text-[#fafafa]">
            {session.workloadName}
          </span>
          <span
            className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#09090b] px-1.5 py-0.5 text-[10px]"
            style={{
              color:
                wsState === "connected"
                  ? "#38bdf8"
                  : wsState === "connecting"
                    ? "#fbbf24"
                    : "#f43f5e",
            }}
          >
            {wsState}
          </span>
        </div>
        <button
          type="button"
          aria-label="Close Console"
          onClick={() => setConsoleSession(null)}
          className="rounded-[4px] p-1 text-[#a1a1aa] hover:bg-[#27272a] hover:text-[#fafafa]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mono-telemetry flex-1 overflow-y-auto p-3 text-[11px] leading-relaxed text-[#fafafa]">
        {lines.map((line, idx) => (
          <div key={`${idx}-${line.slice(0, 12)}`} className="whitespace-pre-wrap break-all">
            {line.startsWith("ark@") ? (
              <span>
                <span className="text-[#a78bfa]">
                  {line.split(":~$ ")[0]}:~$
                </span>{" "}
                <span className="text-[#fafafa]">
                  {line.split(":~$ ").slice(1).join(":~$ ")}
                </span>
              </span>
            ) : line.startsWith("[") ? (
              <span className="text-[#38bdf8]">{line}</span>
            ) : (
              <span className="text-[#fafafa]">{line}</span>
            )}
          </div>
        ))}
        <div ref={logEndRef} />
      </div>

      <form
        onSubmit={handleSend}
        className="flex h-8 shrink-0 items-center gap-2 border-t border-[#27272a] bg-[#18181b] px-3"
      >
        <span className="mono-telemetry text-[11px] text-[#a78bfa]">
          ark@{session.workloadName}:~$
        </span>
        <input
          type="text"
          aria-label="Console command input"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder="Type command and press Enter..."
          autoFocus
          className="mono-telemetry flex-1 bg-transparent text-[11px] text-[#fafafa] placeholder-[#71717a] focus:outline-none"
        />
      </form>
    </section>
  );
}
