import type { AxiosRequestConfig } from "axios";
import { toMerged } from "es-toolkit";
import { NoUserInputError, type ITorrent } from "@ptd/site";
import { createSiteInstanceForMatch } from "@ptd/site/genericSite.ts";
import { siteMetadataIndex } from "virtual:site-metadata-index";

import { registerMessageHandlers } from "@/messages.ts";
import { QBTokenClient } from "~/packages/qb/client.ts";
import { loadSettings } from "~/shared/storage.ts";
import type {
  ExtensionSettings,
  MatchedSiteInfo,
  PushTorrentOptions,
  PushTorrentPayload,
  PushTorrentResult,
} from "~/shared/types.ts";

function checkMissingRequiredSiteInput(
  siteMatch: MatchedSiteInfo | undefined,
  settings: ExtensionSettings,
): { siteId: string; siteName: string; missingLabels: string[] } | null {
  if (!siteMatch || siteMatch.genericSchema) return null;
  const meta = siteMetadataIndex[siteMatch.siteId];
  const requiredFields = (meta?.userInputSettingMeta ?? []).filter((f) => f.required);
  if (requiredFields.length === 0) return null;

  const inputSetting = settings.siteOverrides[siteMatch.siteId]?.inputSetting ?? {};
  const missing = requiredFields.filter((f) => !(inputSetting[f.name] ?? "").trim());
  if (missing.length === 0) return null;

  return {
    siteId: siteMatch.siteId,
    siteName: siteMatch.siteName || meta?.name || siteMatch.siteId,
    missingLabels: missing.map((f) => f.label || f.name),
  };
}

async function resolveDownloadRequestConfig(
  torrent: Partial<ITorrent>,
  siteMatch: MatchedSiteInfo | undefined,
  settings: ExtensionSettings,
): Promise<{
  requestConfig?: AxiosRequestConfig;
  error?: string;
  needSiteConfig?: { siteId: string; siteName: string };
}> {
  let requestConfig: AxiosRequestConfig = {
    url: torrent.link,
    method: "GET",
    timeout: 30_000,
  };

  // 磁力链接无需走站点下载请求构造
  if (torrent.link?.startsWith("magnet:")) {
    return { requestConfig };
  }

  if (siteMatch) {
    try {
      const override = settings.siteOverrides[siteMatch.siteId];
      const siteInstance = await createSiteInstanceForMatch(siteMatch, override);

      // 优先检查：如果站点定义了需要额外凭证才能拿下载链接，且用户未填写
      const missing = checkMissingRequiredSiteInput(siteMatch, settings);
      const isDirectTorrentFileLink =
        !!torrent.link &&
        (/\.torrent(\?|$)/i.test(torrent.link) || /download\.php\?/i.test(torrent.link) || /passkey=/i.test(torrent.link));

      if (missing && !isDirectTorrentFileLink) {
        return {
          error: `${missing.siteName} 需要先在「站点补充」中配置 ${missing.missingLabels.join(" / ")}`,
          needSiteConfig: { siteId: missing.siteId, siteName: missing.siteName },
        };
      }

      const siteReq = await siteInstance.getTorrentDownloadRequestConfig(torrent as ITorrent);
      requestConfig = toMerged(requestConfig, siteReq);
    } catch (err) {
      if (err instanceof NoUserInputError) {
        return {
          error: `${siteMatch.siteName} 缺少必要的站点凭证配置`,
          needSiteConfig: { siteId: siteMatch.siteId, siteName: siteMatch.siteName },
        };
      }
      // 如果原链接本身已经是直接可下载的 .torrent/download 链接，允许兜底直下
      if (torrent.link && (/download/i.test(torrent.link) || /\.torrent/i.test(torrent.link))) {
        console.warn("[PT-QB] Site download config fallback to direct link:", err);
      } else {
        const missing = checkMissingRequiredSiteInput(siteMatch, settings);
        if (missing) {
          return {
            error: `${missing.siteName} 需要先配置 ${missing.missingLabels.join(" / ")}`,
            needSiteConfig: { siteId: missing.siteId, siteName: missing.siteName },
          };
        }
        return {
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  }

  if (!requestConfig.url) {
    return { error: "无法解析该种子的下载链接" };
  }

  return { requestConfig };
}

async function handlePushTorrent(payload: PushTorrentPayload): Promise<PushTorrentResult> {
  const settings = await loadSettings();
  const downloader = settings.downloaders.find((d) => d.id === payload.downloaderId);
  if (!downloader || !downloader.enabled) {
    return { success: false, message: "所选 QB 下载器不存在或未启用" };
  }

  const directory = payload.directoryId
    ? downloader.directories.find((dir) => dir.id === payload.directoryId)
    : undefined;

  const mergedOptions: PushTorrentOptions = {
    savePath: payload.options?.savePath ?? directory?.path ?? "",
    tag: payload.options?.tag ?? directory?.tag ?? "",
    category: payload.options?.category ?? directory?.category ?? "",
    addAtPaused: payload.options?.addAtPaused ?? !downloader.autoStart,
    autoTMM: payload.options?.autoTMM,
    skipChecking: payload.options?.skipChecking,
    sequentialDownload: payload.options?.sequentialDownload,
    firstLastPiecePrio: payload.options?.firstLastPiecePrio,
  };

  const resolved = await resolveDownloadRequestConfig(payload.torrent, payload.siteMatch, settings);
  if (resolved.error || !resolved.requestConfig) {
    return {
      success: false,
      downloaderName: downloader.name,
      message: resolved.error || "无法获取种子下载链接",
      needSiteConfig: resolved.needSiteConfig,
    };
  }

  const client = new QBTokenClient(downloader);
  const addResult = await client.addTorrent(resolved.requestConfig.url!, mergedOptions, resolved.requestConfig);
  return {
    success: addResult.success,
    downloaderName: downloader.name,
    message: addResult.message,
  };
}

registerMessageHandlers("offscreen", {
  pushTorrent: async (payload) => await handlePushTorrent(payload),

  pushTorrentsBatch: async ({ items }) => {
    let successCount = 0;
    let failedCount = 0;
    const errors: string[] = [];
    let needSiteConfig: { siteId: string; siteName: string } | undefined;

    for (const item of items) {
      const res = await handlePushTorrent(item);
      if (res.success) {
        successCount++;
      } else {
        failedCount++;
        if (res.needSiteConfig) {
          needSiteConfig = res.needSiteConfig;
          errors.push(res.message || "缺少站点凭证");
          // 批量推送遇到需要配置站点凭证时提前终止，避免重复刷失败请求
          failedCount += items.length - (successCount + failedCount);
          break;
        }
        const label = item.torrent.title ? `[${item.torrent.title.slice(0, 30)}] ` : "";
        errors.push(`${label}${res.message || "推送失败"}`);
      }
    }

    return {
      total: items.length,
      successCount,
      failedCount,
      errors: errors.slice(0, 5),
      needSiteConfig,
    };
  },

  getTorrentDownloadLink: async ({ torrent, siteMatch }) => {
    const settings = await loadSettings();
    const resolved = await resolveDownloadRequestConfig(torrent, siteMatch, settings);
    if (resolved.error || !resolved.requestConfig?.url) {
      return {
        success: false,
        message: resolved.error || "无法解析下载链接",
        needSiteConfig: resolved.needSiteConfig,
      };
    }
    return {
      success: true,
      link: resolved.requestConfig.url,
    };
  },

  testQBConnection: async ({ downloader }) => {
    const client = new QBTokenClient(downloader);
    return await client.testConnection();
  },

  fetchQBExistingTags: async ({ downloader }) => {
    const client = new QBTokenClient(downloader);
    return await client.fetchExistingMeta();
  },
});
