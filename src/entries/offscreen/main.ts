import { isAxiosError, type AxiosRequestConfig } from "axios";
import { toMerged } from "es-toolkit";
import { NoUserInputError, type ITorrent, type TSite } from "@ptd/site";
import { createSiteInstanceForMatch } from "@ptd/site/genericSite.ts";
import { siteMetadataIndex } from "virtual:site-metadata-index";

import { registerMessageHandlers } from "@/messages.ts";
import { QBTokenClient } from "~/packages/qb/client.ts";
import {
  extractDownloadLinkFromDetailHtml,
  extractLetdownUrl,
  hasSignedDownloadParam,
  inferDetailPageUrl,
} from "~/packages/qb/downloadRecovery.ts";
import { getRemoteTorrentFile, TorrentFetchError, type ParsedTorrentFile } from "~/packages/qb/torrentFile.ts";
import { appendLogDirect } from "~/shared/logger.ts";
import { resolveEffectiveTag } from "~/shared/qbHelper.ts";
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

function hasHeaderCaseInsensitive(headers: Record<string, any> | undefined, name: string): boolean {
  if (!headers) return false;
  const target = name.toLowerCase();
  return Object.keys(headers).some((k) => k.toLowerCase() === target);
}

async function resolveDownloadRequestConfig(
  torrent: Partial<ITorrent>,
  siteMatch: MatchedSiteInfo | undefined,
  settings: ExtensionSettings,
): Promise<{
  requestConfig?: AxiosRequestConfig;
  siteInstance?: TSite;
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

  let siteInstance: TSite | undefined;

  if (siteMatch) {
    try {
      const override = settings.siteOverrides[siteMatch.siteId];
      siteInstance = await createSiteInstanceForMatch(siteMatch, override);

      // 优先检查：如果站点定义了需要额外凭证才能拿下载链接，且用户未填写
      const missing = checkMissingRequiredSiteInput(siteMatch, settings);
      const isDirectTorrentFileLink =
        !!torrent.link &&
        (/\.torrent(\?|$)/i.test(torrent.link) ||
          /download\.php\?/i.test(torrent.link) ||
          /passkey=/i.test(torrent.link));

      if (missing && !isDirectTorrentFileLink) {
        return {
          error: `${missing.siteName} 需要先在「站点补充」中配置 ${missing.missingLabels.join(" / ")}`,
          needSiteConfig: { siteId: missing.siteId, siteName: missing.siteName },
        };
      }

      const normalizedTorrent: Partial<ITorrent> = { ...torrent };

      // 如果用户右键点击的是「种子详情页链接」（如 details.php?id=123）而非直接下载链接，
      // 则将其识别为详情页 URL 并清空 link，让站点解析器自动拉取详情页提取真实 .torrent 下载地址。
      const detailPatterns = (siteInstance.metadata.detail?.urlPattern ?? []) as (string | RegExp)[];
      const looksLikeDirectDownload =
        !!normalizedTorrent.link &&
        (/\.torrent(\?|$)/i.test(normalizedTorrent.link) ||
          /download\.php\?/i.test(normalizedTorrent.link) ||
          /\/download\//i.test(normalizedTorrent.link) ||
          /passkey=/i.test(normalizedTorrent.link));

      if (
        normalizedTorrent.link &&
        !looksLikeDirectDownload &&
        detailPatterns.some((pattern) =>
          pattern instanceof RegExp
            ? pattern.test(normalizedTorrent.link!)
            : new RegExp(pattern, "i").test(normalizedTorrent.link!),
        )
      ) {
        await appendLogDirect({
          level: "info",
          source: "offscreen",
          message: "识别到详情页链接，准备从详情页提取真实下载地址",
          detail: { siteId: siteMatch.siteId, detailUrl: normalizedTorrent.link },
        });
        normalizedTorrent.url = normalizedTorrent.link;
        delete normalizedTorrent.link;
      }

      const siteReq = await siteInstance.getTorrentDownloadRequestConfig(normalizedTorrent as ITorrent);
      requestConfig = toMerged(requestConfig, siteReq);
      if (requestConfig.url && !/^https?:|^magnet:/i.test(requestConfig.url)) {
        requestConfig.url = new URL(requestConfig.url, requestConfig.baseURL || siteMatch.matchedOrigin).toString();
      }
      await appendLogDirect({
        level: "info",
        source: "offscreen",
        message: "站点下载请求构造完成",
        detail: {
          siteId: siteMatch.siteId,
          inputLink: torrent.link,
          resolvedUrl: requestConfig.url,
          method: requestConfig.method,
        },
      });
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

    // 默认补上同源 Referer，避免部分 PT 站（如 NexusPHP 防盗链/WAF）拒绝无 Referer 的直接下载请求
    if (!hasHeaderCaseInsensitive(requestConfig.headers as Record<string, any> | undefined, "referer")) {
      requestConfig.headers = {
        ...(requestConfig.headers as Record<string, any> | undefined),
        Referer: torrent.url || siteMatch.matchedOrigin,
      };
    }
  }

  if (!requestConfig.url) {
    return { error: "无法解析该种子的下载链接" };
  }

  return { requestConfig, siteInstance };
}

async function fetchTorrentWithAutoRecovery(
  requestConfig: AxiosRequestConfig,
  torrent: Partial<ITorrent>,
  siteInstance: TSite | undefined,
  siteMatch: MatchedSiteInfo | undefined,
): Promise<ParsedTorrentFile> {
  const tryFetchWithLetdown = async (cfg: AxiosRequestConfig): Promise<ParsedTorrentFile> => {
    try {
      return await getRemoteTorrentFile(cfg);
    } catch (err) {
      // 恢复路径 1：如果返回了 NexusPHP 下载提示/确认页（如 downloadnotice.php?torrentid=xxx&type=firsttime 或含 letdown=1）
      // 自动追加 letdown=1 重试。
      if (err instanceof TorrentFetchError && cfg.url) {
        const confirmUrl = extractLetdownUrl(err.bodySnippet || "", err.finalUrl || cfg.url, cfg.url);
        if (confirmUrl && confirmUrl !== cfg.url) {
          await appendLogDirect({
            level: "info",
            source: "offscreen",
            message: "命中 NexusPHP 下载提示页，自动追加 letdown=1 重试",
            detail: {
              originalUrl: cfg.url,
              finalUrl: err.finalUrl,
              retryUrl: confirmUrl,
            },
          });
          return await getRemoteTorrentFile({
            ...cfg,
            url: confirmUrl,
            headers: {
              ...(cfg.headers as Record<string, any> | undefined),
              Referer: err.finalUrl || cfg.url,
            },
          });
        }
      }
      throw err;
    }
  };

  try {
    return await tryFetchWithLetdown(requestConfig);
  } catch (firstErr) {
    await appendLogDirect({
      level: "warn",
      source: "offscreen",
      message: `首次拉取 .torrent 失败：${firstErr instanceof Error ? firstErr.message : String(firstErr)}`,
      detail:
        firstErr instanceof TorrentFetchError
          ? {
              url: requestConfig.url,
              status: firstErr.status,
              contentType: firstErr.contentType,
              finalUrl: firstErr.finalUrl,
              htmlTitle: firstErr.htmlTitle,
              bodyPreview: firstErr.bodySnippet?.slice(0, 240),
            }
          : {
              url: requestConfig.url,
              status: isAxiosError(firstErr) ? firstErr.response?.status : undefined,
              code: isAxiosError(firstErr) ? firstErr.code : undefined,
            },
    });

    const isRecoverableSiteError =
      firstErr instanceof TorrentFetchError ||
      (isAxiosError(firstErr) && (firstErr.response?.status === 403 || firstErr.response?.status === 400 || firstErr.response?.status === 404));

    // 恢复路径 2：针对列表页右键拿到的裸 download.php?id=xxx（缺少 downhash / passkey / sign）
    // 真正请求该种子的详情页（绕过 NexusPHP.getTorrentDownloadLink 的裸链接捷径），
    // 从详情页真实 HTML 提取带 downhash / passkey 的签名下载链接后重试。
    if (
      isRecoverableSiteError &&
      siteInstance &&
      siteMatch &&
      requestConfig.url &&
      !hasSignedDownloadParam(requestConfig.url)
    ) {
      const detailPatterns = (siteInstance.metadata.detail?.urlPattern ?? []) as (string | RegExp)[];
      const detailUrl = inferDetailPageUrl(
        requestConfig.url,
        detailPatterns,
        siteMatch.matchedOrigin,
        torrent.url,
      );

      if (detailUrl) {
        try {
          await appendLogDirect({
            level: "info",
            source: "offscreen",
            message: "触发详情页真实拉取以提取签名下载链接",
            detail: { siteId: siteMatch.siteId, detailUrl },
          });

          const rawSelector = siteInstance.metadata.detail?.selectors?.link?.selector;
          const selectorList = Array.isArray(rawSelector) ? rawSelector : rawSelector ? [rawSelector] : [];
          const linkAttr = siteInstance.metadata.detail?.selectors?.link?.attr || "href";

          const detailResp = await siteInstance.request<string>({
            url: detailUrl,
            method: "GET",
            responseType: "text",
            timeout: 20_000,
          });
          const detailHtml = typeof detailResp.data === "string" ? detailResp.data : "";
          const recoveredLink = extractDownloadLinkFromDetailHtml(detailHtml, detailUrl, selectorList, linkAttr);

          await appendLogDirect({
            level: recoveredLink ? "info" : "warn",
            source: "offscreen",
            message: recoveredLink ? "从详情页 HTML 提取到下载链接，准备重试" : "详情页 HTML 中未找到下载链接",
            detail: {
              detailUrl,
              htmlLength: detailHtml.length,
              recoveredLink,
              hasSignedParam: recoveredLink ? hasSignedDownloadParam(recoveredLink) : false,
              sameAsBefore: recoveredLink === requestConfig.url,
            },
          });

          if (recoveredLink && recoveredLink !== requestConfig.url) {
            return await tryFetchWithLetdown({
              ...requestConfig,
              url: recoveredLink,
              headers: {
                ...(requestConfig.headers as Record<string, any> | undefined),
                Referer: detailUrl,
              },
            });
          }
        } catch (recoveryErr) {
          await appendLogDirect({
            level: "warn",
            source: "offscreen",
            message: `详情页回退失败：${recoveryErr instanceof Error ? recoveryErr.message : String(recoveryErr)}`,
            detail: { detailUrl },
          });
        }
      }
    }

    throw firstErr;
  }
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
    tag: resolveEffectiveTag(downloader, directory, payload.options?.tag),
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
  const targetUrl = resolved.requestConfig.url!;

  if (targetUrl.startsWith("magnet:")) {
    const addResult = await client.addTorrent(targetUrl, mergedOptions);
    return {
      success: addResult.success,
      downloaderName: downloader.name,
      message: addResult.message,
    };
  }

  let torrentFile: ParsedTorrentFile;
  try {
    torrentFile = await fetchTorrentWithAutoRecovery(
      resolved.requestConfig,
      payload.torrent,
      resolved.siteInstance,
      payload.siteMatch,
    );
  } catch (err) {
    const msg =
      err instanceof TorrentFetchError
        ? err.message
        : isAxiosError(err) && err.response?.status
          ? `拉取种子文件失败 (HTTP ${err.response.status})`
          : err instanceof Error
            ? err.message
            : String(err);
    return {
      success: false,
      downloaderName: downloader.name,
      message: msg,
    };
  }

  const addResult = await client.addTorrent(targetUrl, mergedOptions, resolved.requestConfig, torrentFile);
  await appendLogDirect({
    level: addResult.success ? "info" : "error",
    source: "qb",
    message: addResult.success
      ? `QB 接收种子成功：${downloader.name} (${torrentFile.name})`
      : `QB 拒绝种子：${addResult.message || "未知错误"}`,
    detail: {
      downloader: downloader.name,
      filename: torrentFile.name,
      savePath: mergedOptions.savePath,
      tag: mergedOptions.tag,
      category: mergedOptions.category,
    },
  });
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
