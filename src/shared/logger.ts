export type LogLevel = "info" | "warn" | "error";
export type LogSource = "contextMenu" | "pushModal" | "advancedList" | "offscreen" | "qb" | "system";

export interface LogEntry {
  id: string;
  time: number;
  level: LogLevel;
  source: LogSource;
  message: string;
  detail?: Record<string, unknown>;
}

export const LOGS_STORAGE_KEY = "pt_qb_push_logs";
const MAX_LOGS = 80;

let localLogWriteQueue: Promise<void> = Promise.resolve();

function hasDirectChromeStorage(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.storage?.local);
}

export function subscribeLogs(listener: (logs: LogEntry[]) => void): () => void {
  if (typeof chrome === "undefined" || !chrome.storage?.onChanged) {
    return () => {};
  }
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName === "local" && changes[LOGS_STORAGE_KEY]) {
      const val = changes[LOGS_STORAGE_KEY].newValue;
      listener(Array.isArray(val) ? (val as LogEntry[]) : []);
    }
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}

export function writeLogEntrySerialized(entry: LogEntry): Promise<void> {
  localLogWriteQueue = localLogWriteQueue
    .catch(() => {})
    .then(async () => {
      const res = await chrome.storage.local.get(LOGS_STORAGE_KEY);
      const prev = Array.isArray(res?.[LOGS_STORAGE_KEY]) ? (res[LOGS_STORAGE_KEY] as LogEntry[]) : [];
      const next = [entry, ...prev].slice(0, MAX_LOGS);
      await chrome.storage.local.set({ [LOGS_STORAGE_KEY]: next });
    });
  return localLogWriteQueue;
}

/**
 * 脱敏 URL 中的 passkey / downhash / sign / authkey / token 等敏感查询参数，
 * 既保留参数名与长度特征以便排错，又避免粘贴日志时泄露账号凭证。
 */
export function maskSensitiveUrl(value: string): string {
  return value.replace(
    /([?&](?:passkey|downhash|sign|authkey|torrent_pass|token|apikey|api_key)=)([^&#\s]+)/gi,
    (_, prefix: string, secret: string) => {
      if (secret.length <= 8) return `${prefix}***`;
      return `${prefix}${secret.slice(0, 4)}***${secret.slice(-3)}(len=${secret.length})`;
    },
  );
}

export function sanitizeDetail(input: unknown, depth = 0): unknown {
  if (depth > 4 || input === null || input === undefined) return input;
  if (typeof input === "string") {
    return maskSensitiveUrl(input.length > 500 ? `${input.slice(0, 500)}...(truncated)` : input);
  }
  if (typeof input !== "object") return input;
  if (Array.isArray(input)) {
    return input.slice(0, 20).map((item) => sanitizeDetail(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (/^(token|password|authorization|x-api-key|passkey)$/i.test(k) && typeof v === "string") {
      out[k] = v ? `***(len=${v.length})` : "";
    } else {
      out[k] = sanitizeDetail(v, depth + 1);
    }
  }
  return out;
}

export async function loadLogs(): Promise<LogEntry[]> {
  if (hasDirectChromeStorage()) {
    const res = await chrome.storage.local.get(LOGS_STORAGE_KEY);
    return Array.isArray(res?.[LOGS_STORAGE_KEY]) ? (res[LOGS_STORAGE_KEY] as LogEntry[]) : [];
  }
  const reply = (await chrome.runtime.sendMessage({
    __ptqb__: true,
    target: "background",
    type: "getLogs",
    data: undefined,
  })) as { ok: boolean; data?: LogEntry[] } | undefined;
  return reply?.ok && Array.isArray(reply.data) ? reply.data : [];
}

export async function clearLogs(): Promise<void> {
  if (hasDirectChromeStorage()) {
    await chrome.storage.local.set({ [LOGS_STORAGE_KEY]: [] });
    return;
  }
  await chrome.runtime.sendMessage({
    __ptqb__: true,
    target: "background",
    type: "clearLogs",
    data: undefined,
  });
}

export async function appendLogDirect(entry: Omit<LogEntry, "id" | "time">): Promise<void> {
  const fullEntry: LogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    time: Date.now(),
    level: entry.level,
    source: entry.source,
    message: maskSensitiveUrl(entry.message),
    detail: entry.detail ? (sanitizeDetail(entry.detail) as Record<string, unknown>) : undefined,
  };

  const consoleFn = entry.level === "error" ? console.error : entry.level === "warn" ? console.warn : console.log;
  consoleFn(`[PT-QB][${entry.source}] ${fullEntry.message}`, fullEntry.detail ?? "");

  try {
    if (hasDirectChromeStorage()) {
      await writeLogEntrySerialized(fullEntry);
    } else if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      await chrome.runtime.sendMessage({
        __ptqb__: true,
        target: "background",
        type: "appendLog",
        data: fullEntry,
      });
    }
  } catch (err) {
    console.warn("[PT-QB] Failed to persist log entry:", err);
  }
}

export function formatLogsForCopy(logs: LogEntry[]): string {
  return logs
    .map((item) => {
      const ts = new Date(item.time).toISOString();
      const detailStr = item.detail ? `\n  detail: ${JSON.stringify(item.detail)}` : "";
      return `[${ts}] [${item.level.toUpperCase()}] [${item.source}] ${item.message}${detailStr}`;
    })
    .join("\n");
}
