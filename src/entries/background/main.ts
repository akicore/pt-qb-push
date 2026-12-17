import { registerMessageHandlers, sendRuntimeMessage, type MessageProtocol } from "@/messages.ts";
import { appendLogDirect, clearLogs, loadLogs, LOGS_STORAGE_KEY } from "~/shared/logger.ts";
import { resolveEffectiveTag } from "~/shared/qbHelper.ts";
import { loadSettings, saveSettings, subscribeSettings } from "~/shared/storage.ts";
import type { ExtensionSettings, QBDirectory, QBDownloader } from "~/shared/types.ts";
import { matchLinkToSite, matchUrlToSite } from "./siteMatcher.ts";

const ROOT_MENU_ID = "pt-qb-push-root";
const OFFSCREEN_PATH = "offscreen.html";

let offscreenCreating: Promise<void> | null = null;

async function ensureOffscreenDocument(): Promise<void> {
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [offscreenUrl],
  });
  if (existingContexts.length > 0) {
    return;
  }

  if (!offscreenCreating) {
    offscreenCreating = chrome.offscreen
      .createDocument({
        url: OFFSCREEN_PATH,
        reasons: [chrome.offscreen.Reason.DOM_PARSER, chrome.offscreen.Reason.BLOBS],
        justification: "Parse PT torrent pages/links and relay .torrent files to qBittorrent.",
      })
      .finally(() => {
        offscreenCreating = null;
      });
  }
  await offscreenCreating;
}

async function forwardToOffscreen<
  K extends "pushTorrent" | "pushTorrentsBatch" | "getTorrentDownloadLink" | "testQBConnection" | "fetchQBExistingTags",
>(type: K, data: MessageProtocol[K]["req"]): Promise<MessageProtocol[K]["res"]> {
  await ensureOffscreenDocument();
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await sendRuntimeMessage(type, data, "offscreen");
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/Receiving end does not exist|Could not establish connection/i.test(msg) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 150));
        await ensureOffscreenDocument();
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

// -----------------------------------------------------------------------------
// Context Menus (stateless ID encoding so MV3 Service Worker wake-ups never lose state)
// -----------------------------------------------------------------------------
let menuRebuildQueue: Promise<void> = Promise.resolve();

function encodeDownloaderMenuId(downloaderId: string): string {
  return `${ROOT_MENU_ID}::dl::${downloaderId}`;
}

function encodeDefaultDirMenuId(downloaderId: string): string {
  return `${ROOT_MENU_ID}::default::${downloaderId}`;
}

function encodeDirMenuId(downloaderId: string, directoryId: string): string {
  return `${ROOT_MENU_ID}::dir::${downloaderId}::${directoryId}`;
}

function parseMenuId(menuId: string): { downloaderId: string; directoryId?: string } | null {
  if (!menuId.startsWith(`${ROOT_MENU_ID}::`)) return null;
  const parts = menuId.split("::");
  if (parts[1] === "dl" && parts[2]) {
    return { downloaderId: parts[2] };
  }
  if (parts[1] === "default" && parts[2]) {
    return { downloaderId: parts[2] };
  }
  if (parts[1] === "dir" && parts[2] && parts[3]) {
    return { downloaderId: parts[2], directoryId: parts[3] };
  }
  return null;
}

function createMenuItem(props: chrome.contextMenus.CreateProperties): Promise<void> {
  return new Promise((resolve) => {
    chrome.contextMenus.create(props, () => {
      if (chrome.runtime.lastError) {
        console.warn("[PT-QB] contextMenus.create warning:", chrome.runtime.lastError.message);
      }
      resolve();
    });
  });
}

function formatDirectoryMenuTitle(downloader: QBDownloader, dir: QBDirectory): string {
  const labelPart = dir.name?.trim()
    ? `${dir.name.trim()} (${dir.path || dir.category || "默认"})`
    : dir.path || dir.category || "默认目录";
  const extras: string[] = [];
  const effectiveTag = resolveEffectiveTag(downloader, dir);
  if (effectiveTag) extras.push(`标签: ${effectiveTag}`);
  if (dir.category?.trim()) extras.push(`分类: ${dir.category.trim()}`);
  return extras.length > 0 ? `${labelPart}  [${extras.join(" | ")}]` : labelPart;
}

async function rebuildContextMenusInternal(settings?: ExtensionSettings): Promise<void> {
  const cfg = settings ?? (await loadSettings());
  await chrome.contextMenus.removeAll().catch(() => {});

  if (!cfg.ui.showContextMenu) {
    return;
  }

  const enabledDownloaders = [...cfg.downloaders]
    .filter((d) => d.enabled)
    .sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0));

  if (enabledDownloaders.length === 0) {
    return;
  }

  await createMenuItem({
    id: ROOT_MENU_ID,
    title: "推送到 QB 下载器",
    contexts: ["link"],
  });

  for (const downloader of enabledDownloaders) {
    const dlMenuId = encodeDownloaderMenuId(downloader.id);
    const dirs = downloader.directories ?? [];
    const defaultTag = downloader.defaultTag?.trim();

    await createMenuItem({
      id: dlMenuId,
      parentId: ROOT_MENU_ID,
      title:
        dirs.length === 0 && defaultTag
          ? `${downloader.name} (${downloader.address})  [标签: ${defaultTag}]`
          : `${downloader.name} (${downloader.address})`,
      contexts: ["link"],
    });

    if (dirs.length === 0) {
      continue;
    }

    await createMenuItem({
      id: encodeDefaultDirMenuId(downloader.id),
      parentId: dlMenuId,
      title: defaultTag ? `→ 默认目录  [标签: ${defaultTag}]` : "→ 默认目录（不指定路径与标签）",
      contexts: ["link"],
    });

    for (const dir of dirs) {
      await createMenuItem({
        id: encodeDirMenuId(downloader.id, dir.id),
        parentId: dlMenuId,
        title: `→ ${formatDirectoryMenuTitle(downloader, dir)}`,
        contexts: ["link"],
      });
    }
  }
}

function scheduleRebuildContextMenus(settings?: ExtensionSettings): Promise<void> {
  menuRebuildQueue = menuRebuildQueue
    .catch(() => {})
    .then(() => rebuildContextMenusInternal(settings))
    .catch((err) => console.error("[PT-QB] Rebuild context menus failed:", err));
  return menuRebuildQueue;
}

function notify(
  title: string,
  message: string,
  tabId?: number,
  toastType: "success" | "error" | "warning" | "info" = "info",
) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: chrome.runtime.getURL("icons/128.png"),
    title,
    message,
  });
  if (typeof tabId === "number") {
    chrome.tabs
      .sendMessage(tabId, {
        __ptqbToast__: true,
        text: `${title.replace(/^PT-QB 助手\s*·\s*/, "")}：${message}`,
        type: toastType,
      })
      .catch(() => {});
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const menuId = String(info.menuItemId ?? "");
  const parsed = parseMenuId(menuId);
  if (!parsed) {
    return;
  }

  if (!info.linkUrl) {
    await appendLogDirect({
      level: "warn",
      source: "contextMenu",
      message: "右键点击未获取到 linkUrl",
      detail: { menuId, pageUrl: info.pageUrl, tabUrl: tab?.url },
    });
    notify("PT-QB 助手 · 推送失败", "右键目标不是有效链接（无 linkUrl）", tab?.id, "error");
    return;
  }

  const settings = await loadSettings();
  const downloader = settings.downloaders.find((d) => d.id === parsed.downloaderId && d.enabled);
  if (!downloader) {
    await appendLogDirect({
      level: "error",
      source: "contextMenu",
      message: "右键所选 QB 下载器已停用或不存在",
      detail: { menuId, parsed },
    });
    notify("PT-QB 助手 · 推送失败", "所选 QB 下载器已停用或不存在", tab?.id, "error");
    return;
  }

  const directory = parsed.directoryId
    ? downloader.directories.find((dir) => dir.id === parsed.directoryId)
    : undefined;
  const pageUrl = tab?.url || info.pageUrl;
  const siteMatch = matchLinkToSite(info.linkUrl, pageUrl, settings) ?? undefined;
  const effectiveTag = resolveEffectiveTag(downloader, directory);

  await appendLogDirect({
    level: "info",
    source: "contextMenu",
    message: `触发右键推送 → ${downloader.name}`,
    detail: {
      menuId,
      linkUrl: info.linkUrl,
      pageUrl,
      siteMatch,
      directory: directory ? { name: directory.name, path: directory.path, tag: directory.tag, category: directory.category } : "default",
      effectiveTag,
    },
  });

  try {
    const result = await forwardToOffscreen("pushTorrent", {
      torrent: {
        link: info.linkUrl,
        url: pageUrl,
        title: tab?.title,
        site: siteMatch?.siteId,
      },
      downloaderId: downloader.id,
      directoryId: directory?.id,
      options: {
        savePath: directory?.path ?? "",
        tag: effectiveTag,
        category: directory?.category ?? "",
        addAtPaused: !downloader.autoStart,
      },
      siteMatch,
    });

    if (result.success) {
      const dirLabel = directory ? directory.name || directory.path || directory.category || "默认目录" : "默认目录";
      const targetDesc = `${downloader.name} → ${dirLabel}${effectiveTag ? ` [标签: ${effectiveTag}]` : ""}`;
      await appendLogDirect({
        level: "info",
        source: "contextMenu",
        message: `右键推送成功：${targetDesc}`,
        detail: { linkUrl: info.linkUrl },
      });
      notify("PT-QB 助手 · 推送成功", targetDesc, tab?.id, "success");
    } else if (result.needSiteConfig) {
      const msg = `${result.needSiteConfig.siteName} 需要先填写 API Token / Passkey，请在插件配置「站点补充」中填写。`;
      await appendLogDirect({
        level: "warn",
        source: "contextMenu",
        message: `右键推送缺少站点配置：${msg}`,
        detail: { linkUrl: info.linkUrl, needSiteConfig: result.needSiteConfig },
      });
      notify("PT-QB 助手 · 需要站点配置", msg, tab?.id, "warning");
    } else {
      const errMsg = result.message || `推送至 ${downloader.name} 失败`;
      await appendLogDirect({
        level: "error",
        source: "contextMenu",
        message: `右键推送失败：${errMsg}`,
        detail: { linkUrl: info.linkUrl, pageUrl, siteId: siteMatch?.siteId },
      });
      notify("PT-QB 助手 · 推送失败", errMsg, tab?.id, "error");
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await appendLogDirect({
      level: "error",
      source: "contextMenu",
      message: `右键推送异常：${errMsg}`,
      detail: { linkUrl: info.linkUrl, pageUrl, siteId: siteMatch?.siteId },
    });
    notify("PT-QB 助手 · 推送失败", errMsg, tab?.id, "error");
  }
});

// -----------------------------------------------------------------------------
// Message Handlers
// -----------------------------------------------------------------------------
async function openOptionsTab(params?: { tab?: string; siteId?: string }) {
  const search = new URLSearchParams();
  if (params?.tab) search.set("tab", params.tab);
  if (params?.siteId) search.set("siteId", params.siteId);
  const queryStr = search.toString();
  const targetUrl = chrome.runtime.getURL(`options.html${queryStr ? `?${queryStr}` : ""}`);

  const basePattern = chrome.runtime.getURL("options.html") + "*";
  const existing = await chrome.tabs.query({ url: basePattern }).catch(() => []);
  if (existing.length > 0 && existing[0].id !== undefined) {
    await chrome.tabs.update(existing[0].id, { url: targetUrl, active: true });
    if (existing[0].windowId !== undefined) {
      await chrome.windows.update(existing[0].windowId, { focused: true }).catch(() => {});
    }
    return;
  }
  await chrome.tabs.create({ url: targetUrl });
}

registerMessageHandlers("background", {
  getSettings: async () => {
    return await loadSettings();
  },

  setSettings: async ({ settings }) => {
    await saveSettings(settings);
  },

  appendLog: async (entry) => {
    const prev = await loadLogs();
    await chrome.storage.local.set({ [LOGS_STORAGE_KEY]: [entry, ...prev].slice(0, 60) });
  },

  getLogs: async () => {
    return await loadLogs();
  },

  clearLogs: async () => {
    await clearLogs();
  },

  matchSite: async ({ url }) => {
    const settings = await loadSettings();
    return matchUrlToSite(url, settings);
  },

  openOptionsPage: async (params) => {
    await openOptionsTab(params);
  },

  updateDNRSessionRule: async ({ rule }) => {
    rule.condition = {
      ...rule.condition,
      initiatorDomains: [chrome.runtime.id],
    };
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [rule.id],
      addRules: [rule],
    });
  },

  removeDNRSessionRule: async ({ ruleId }) => {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [ruleId],
    });
  },

  getCookie: async (details) => {
    return (await chrome.cookies.get(details)) ?? null;
  },

  getAllCookies: async (details) => {
    return await chrome.cookies.getAll(details);
  },

  setCookie: async (details) => {
    return (await chrome.cookies.set(details)) ?? null;
  },

  removeCookie: async (details) => {
    return (await chrome.cookies.remove(details)) ?? null;
  },

  rebuildContextMenus: async () => {
    await scheduleRebuildContextMenus();
  },

  pushTorrent: async (payload) => await forwardToOffscreen("pushTorrent", payload),
  pushTorrentsBatch: async (payload) => await forwardToOffscreen("pushTorrentsBatch", payload),
  getTorrentDownloadLink: async (payload) => await forwardToOffscreen("getTorrentDownloadLink", payload),
  testQBConnection: async (payload) => await forwardToOffscreen("testQBConnection", payload),
  fetchQBExistingTags: async (payload) => await forwardToOffscreen("fetchQBExistingTags", payload),
});

// -----------------------------------------------------------------------------
// Lifecycle
// -----------------------------------------------------------------------------
subscribeSettings((nextSettings) => {
  scheduleRebuildContextMenus(nextSettings);
});

chrome.runtime.onInstalled.addListener(() => {
  scheduleRebuildContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  scheduleRebuildContextMenus();
});
