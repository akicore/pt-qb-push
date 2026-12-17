import { registerMessageHandlers, sendRuntimeMessage, type DiagnosticsInfo, type MessageProtocol } from "@/messages.ts";
import { appendLogDirect, clearLogs, loadLogs, writeLogEntrySerialized } from "~/shared/logger.ts";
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
let lastMenuCount: number | null = null;
let lastMenuErrors: string[] = [];

function extractIdFromLink(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    const id = u.searchParams.get("id");
    if (id) return id;
  } catch {
    // ignore
  }
  const m = url.match(/(?:[?&]id=|\/torrents\/|\/details\/)(\d+)/i);
  return m?.[1];
}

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

function createMenuItem(props: chrome.contextMenus.CreateProperties): Promise<boolean> {
  return new Promise((resolve) => {
    chrome.contextMenus.create(props, () => {
      if (chrome.runtime.lastError) {
        const msg = chrome.runtime.lastError.message || "unknown contextMenus error";
        lastMenuErrors.push(`${props.id}: ${msg}`);
        console.warn("[PT-QB] contextMenus.create warning:", msg);
        resolve(false);
        return;
      }
      resolve(true);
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
  lastMenuCount = 0;
  lastMenuErrors = [];
  await chrome.contextMenus.removeAll().catch(() => {});

  if (!cfg.ui.showContextMenu) {
    await appendLogDirect({
      level: "info",
      source: "system",
      message: "右键菜单已关闭（showContextMenu=false），未创建菜单项",
      detail: { buildTag: __BUILD_TAG__ },
    });
    return;
  }

  const enabledDownloaders = [...cfg.downloaders]
    .filter((d) => d.enabled)
    .sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0));

  if (enabledDownloaders.length === 0) {
    await appendLogDirect({
      level: "warn",
      source: "system",
      message: "未找到已启用的 QB 下载器，右键菜单为空",
      detail: { buildTag: __BUILD_TAG__, totalDownloaders: cfg.downloaders.length },
    });
    return;
  }

  let created = 0;
  if (
    await createMenuItem({
      id: ROOT_MENU_ID,
      title: "推送到 QB 下载器",
      contexts: ["link"],
    })
  ) {
    created++;
  }

  for (const downloader of enabledDownloaders) {
    const dlMenuId = encodeDownloaderMenuId(downloader.id);
    const dirs = downloader.directories ?? [];
    const defaultTag = downloader.defaultTag?.trim();

    if (
      await createMenuItem({
        id: dlMenuId,
        parentId: ROOT_MENU_ID,
        title:
          dirs.length === 0 && defaultTag
            ? `${downloader.name} (${downloader.address})  [标签: ${defaultTag}]`
            : `${downloader.name} (${downloader.address})`,
        contexts: ["link"],
      })
    ) {
      created++;
    }

    if (dirs.length === 0) {
      continue;
    }

    if (
      await createMenuItem({
        id: encodeDefaultDirMenuId(downloader.id),
        parentId: dlMenuId,
        title: defaultTag ? `→ 默认目录  [标签: ${defaultTag}]` : "→ 默认目录（不指定路径与标签）",
        contexts: ["link"],
      })
    ) {
      created++;
    }

    for (const dir of dirs) {
      if (
        await createMenuItem({
          id: encodeDirMenuId(downloader.id, dir.id),
          parentId: dlMenuId,
          title: `→ ${formatDirectoryMenuTitle(downloader, dir)}`,
          contexts: ["link"],
        })
      ) {
        created++;
      }
    }
  }

  lastMenuCount = created;
  await appendLogDirect({
    level: lastMenuErrors.length > 0 ? "warn" : "info",
    source: "system",
    message: `右键菜单重建完成：${enabledDownloaders.length} 个 QB，共 ${created} 项`,
    detail: {
      buildTag: __BUILD_TAG__,
      errors: lastMenuErrors.length > 0 ? lastMenuErrors.slice(0, 10) : undefined,
    },
  });
}

function scheduleRebuildContextMenus(settings?: ExtensionSettings): Promise<void> {
  menuRebuildQueue = menuRebuildQueue
    .catch(() => {})
    .then(() => rebuildContextMenusInternal(settings))
    .catch((err) => console.error("[PT-QB] Rebuild context menus failed:", err));
  return menuRebuildQueue;
}

function sendPageToast(
  tabId: number | undefined,
  text: string,
  toastType: "success" | "error" | "warning" | "info" = "info",
) {
  if (typeof tabId !== "number") return;
  chrome.tabs
    .sendMessage(tabId, {
      __ptqbToast__: true,
      text,
      type: toastType,
    })
    .catch((err) => {
      console.warn("[PT-QB] Page toast unavailable (tab may need refresh):", err instanceof Error ? err.message : err);
    });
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
  sendPageToast(tabId, `${title.replace(/^PT-QB 助手\s*·\s*/, "")}：${message}`, toastType);
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const menuId = String(info.menuItemId ?? "");
  const parsed = parseMenuId(menuId);

  await appendLogDirect({
    level: parsed ? "info" : "warn",
    source: "contextMenu",
    message: parsed ? `收到右键菜单点击 (${menuId})` : `右键菜单 ID 未匹配，忽略 (${menuId})`,
    detail: {
      menuId,
      parentMenuItemId: info.parentMenuItemId,
      linkUrl: info.linkUrl,
      pageUrl: info.pageUrl,
      tabUrl: tab?.url,
      tabId: tab?.id,
      parsed,
    },
  });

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
  const dirLabel = directory ? directory.name || directory.path || directory.category || "默认目录" : "默认目录";

  sendPageToast(tab?.id, `正在推送至 ${downloader.name} (${dirLabel})...`, "info");

  await appendLogDirect({
    level: "info",
    source: "contextMenu",
    message: `触发右键推送 → ${downloader.name} (${dirLabel})`,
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
        id: extractIdFromLink(info.linkUrl),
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
    await writeLogEntrySerialized(entry);
  },

  getLogs: async () => {
    return await loadLogs();
  },

  clearLogs: async () => {
    await clearLogs();
  },

  getDiagnostics: async (): Promise<DiagnosticsInfo> => {
    const settings = await loadSettings();
    const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
    let hasOffscreen = false;
    try {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
        documentUrls: [offscreenUrl],
      });
      hasOffscreen = contexts.length > 0;
    } catch {
      hasOffscreen = false;
    }
    return {
      buildTag: __BUILD_TAG__,
      version: __EXT_VERSION__,
      downloaderCount: settings.downloaders.length,
      enabledDownloaderCount: settings.downloaders.filter((d) => d.enabled).length,
      showContextMenu: settings.ui.showContextMenu,
      lastMenuCount,
      lastMenuErrors: [...lastMenuErrors],
      hasOffscreen,
    };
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

  pushTorrent: async (payload) => {
    await appendLogDirect({
      level: "info",
      source: "pushModal",
      message: `收到单种推送请求 (${payload.siteMatch?.siteId ?? "unknown"})`,
      detail: {
        downloaderId: payload.downloaderId,
        link: payload.torrent.link,
        url: payload.torrent.url,
        id: payload.torrent.id,
        savePath: payload.options?.savePath,
        tag: payload.options?.tag,
      },
    });
    const res = await forwardToOffscreen("pushTorrent", payload);
    await appendLogDirect({
      level: res.success ? "info" : "error",
      source: "pushModal",
      message: res.success
        ? `单种推送完成 → ${res.downloaderName || payload.downloaderId}`
        : `单种推送失败：${res.message || "未知错误"}`,
      detail: { link: payload.torrent.link, needSiteConfig: res.needSiteConfig },
    });
    return res;
  },

  pushTorrentsBatch: async (payload) => {
    const first = payload.items[0];
    await appendLogDirect({
      level: "info",
      source: "advancedList",
      message: `收到批量推送请求：共 ${payload.items.length} 个种子 (${first?.siteMatch?.siteId ?? "unknown"})`,
      detail: {
        count: payload.items.length,
        downloaderId: first?.downloaderId,
        firstLink: first?.torrent.link,
        firstUrl: first?.torrent.url,
        savePath: first?.options?.savePath,
        tag: first?.options?.tag,
      },
    });
    const res = await forwardToOffscreen("pushTorrentsBatch", payload);
    await appendLogDirect({
      level: res.failedCount === 0 ? "info" : res.successCount > 0 ? "warn" : "error",
      source: "advancedList",
      message: `批量推送完成：成功 ${res.successCount}/${res.total}，失败 ${res.failedCount}`,
      detail: res.errors.length > 0 ? { errors: res.errors } : undefined,
    });
    return res;
  },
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
