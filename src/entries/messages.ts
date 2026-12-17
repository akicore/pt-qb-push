import type { ITorrent } from "@ptd/site/types/torrent";
import type { LogEntry } from "~/shared/logger.ts";
import type {
  ExtensionSettings,
  MatchedSiteInfo,
  PushTorrentPayload,
  PushTorrentResult,
  QBDownloader,
  TestQBResult,
} from "~/shared/types.ts";

export interface DiagnosticsInfo {
  buildTag: string;
  version: string;
  downloaderCount: number;
  enabledDownloaderCount: number;
  showContextMenu: boolean;
  lastMenuCount: number | null;
  lastMenuErrors: string[];
  hasOffscreen: boolean;
}

export interface MessageProtocol {
  // Background handlers
  getSettings: { req: undefined; res: ExtensionSettings };
  setSettings: { req: { settings: ExtensionSettings }; res: void };
  appendLog: { req: LogEntry; res: void };
  getLogs: { req: undefined; res: LogEntry[] };
  clearLogs: { req: undefined; res: void };
  getDiagnostics: { req: undefined; res: DiagnosticsInfo };
  matchSite: { req: { url: string }; res: MatchedSiteInfo | null };
  openOptionsPage: { req: { tab?: string; siteId?: string } | undefined; res: void };
  updateDNRSessionRule: { req: { rule: chrome.declarativeNetRequest.Rule }; res: void };
  removeDNRSessionRule: { req: { ruleId: number }; res: void };
  getCookie: { req: chrome.cookies.CookieDetails; res: chrome.cookies.Cookie | null };
  getAllCookies: { req: chrome.cookies.GetAllDetails; res: chrome.cookies.Cookie[] };
  setCookie: { req: chrome.cookies.SetDetails; res: chrome.cookies.Cookie | null };
  removeCookie: { req: chrome.cookies.CookieDetails; res: chrome.cookies.CookieDetails | null };
  rebuildContextMenus: { req: void; res: void };

  // Forwarded to Offscreen (DOM / Axios / QB API)
  pushTorrent: { req: PushTorrentPayload; res: PushTorrentResult };
  pushTorrentsBatch: {
    req: { items: PushTorrentPayload[] };
    res: { total: number; successCount: number; failedCount: number; errors: string[]; needSiteConfig?: { siteId: string; siteName: string } };
  };
  getTorrentDownloadLink: {
    req: { torrent: Partial<ITorrent>; siteMatch?: MatchedSiteInfo };
    res: { success: boolean; link?: string; message?: string; needSiteConfig?: { siteId: string; siteName: string } };
  };
  testQBConnection: { req: { downloader: Pick<QBDownloader, "address" | "token" | "bypassCSRF"> }; res: TestQBResult };
  fetchQBExistingTags: { req: { downloader: Pick<QBDownloader, "address" | "token" | "bypassCSRF"> }; res: { success: boolean; tags: string[]; categories: string[]; message?: string } };
}

export type MessageType = keyof MessageProtocol;

export interface RuntimeEnvelope<K extends MessageType = MessageType> {
  __ptqb__: true;
  target?: "background" | "offscreen";
  type: K;
  data: MessageProtocol[K]["req"];
}

export interface RuntimeReply<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export async function sendRuntimeMessage<K extends MessageType>(
  type: K,
  data: MessageProtocol[K]["req"],
  target: "background" | "offscreen" = "background",
): Promise<MessageProtocol[K]["res"]> {
  const envelope: RuntimeEnvelope<K> = {
    __ptqb__: true,
    target,
    type,
    data,
  };
  const reply = (await chrome.runtime.sendMessage(envelope)) as RuntimeReply<MessageProtocol[K]["res"]> | undefined;
  if (!reply) {
    throw new Error(`No response received for message "${type}"`);
  }
  if (!reply.ok) {
    throw new Error(reply.error || `Message "${type}" failed`);
  }
  return reply.data as MessageProtocol[K]["res"];
}

export function registerMessageHandlers(
  scope: "background" | "offscreen",
  handlers: {
    [K in MessageType]?: (data: MessageProtocol[K]["req"], sender: chrome.runtime.MessageSender) => Promise<MessageProtocol[K]["res"]> | MessageProtocol[K]["res"];
  },
): void {
  chrome.runtime.onMessage.addListener((rawMessage, sender, sendResponse) => {
    if (!rawMessage || typeof rawMessage !== "object" || rawMessage.__ptqb__ !== true) {
      return false;
    }
    const msg = rawMessage as RuntimeEnvelope;
    const msgTarget = msg.target ?? "background";
    if (msgTarget !== scope) {
      return false;
    }
    const handler = handlers[msg.type] as ((data: any, sender: chrome.runtime.MessageSender) => any) | undefined;
    if (!handler) {
      return false;
    }
    Promise.resolve()
      .then(() => handler(msg.data, sender))
      .then((result) => sendResponse({ ok: true, data: result } satisfies RuntimeReply))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        } satisfies RuntimeReply),
      );
    return true;
  });
}
