import axiosRaw, { isAxiosError, type AxiosRequestConfig } from "axios";
import urlJoin from "url-join";
import { setupReplaceUnsafeHeader } from "~/extends/axios/replaceUnsafeHeader.ts";
import type { PushTorrentOptions, QBDownloader, TestQBResult } from "~/shared/types.ts";
import { getRemoteTorrentFile, type ParsedTorrentFile } from "./torrentFile.ts";

const CATEGORY_PREFIX = "category:";
const qbAxios = setupReplaceUnsafeHeader(axiosRaw.create());

interface QBAddTorrentJsonResponse {
  added_torrent_ids?: string[];
  failure_count?: number;
  pending_count?: number;
  success_count?: number;
}

export function normalizeQBToken(raw: string): string {
  const trimmed = (raw ?? "").trim();
  if (trimmed.length >= 7 && trimmed.slice(0, 7).toLowerCase() === "bearer ") {
    return trimmed.slice(7).trim();
  }
  return trimmed;
}

export function normalizeQBAddress(raw: string): string {
  return (raw ?? "").trim().replace(/\/+$/, "");
}

export function buildAddTorrentFormData(
  torrentPayload: { type: "url"; url: string } | { type: "file"; blob: Blob; filename: string },
  options: PushTorrentOptions = {},
): FormData {
  const formData = new FormData();

  if (torrentPayload.type === "url") {
    formData.append("urls", torrentPayload.url);
  } else {
    formData.append("torrents", torrentPayload.blob, torrentPayload.filename);
  }

  const rawPath = (options.savePath ?? "").trim();
  const rawCategory = (options.category ?? "").trim();
  const rawTag = (options.tag ?? "").trim();

  if (rawPath.startsWith(CATEGORY_PREFIX)) {
    const catFromPath = rawPath.slice(CATEGORY_PREFIX.length).trim();
    if (catFromPath) {
      formData.append("category", catFromPath);
      formData.append("autoTMM", "true");
    }
  } else {
    if (rawPath) {
      formData.append("savepath", rawPath);
    }
    if (rawCategory) {
      formData.append("category", rawCategory);
    }
    if (options.autoTMM === true) {
      formData.append("autoTMM", "true");
    } else if (rawPath && rawCategory) {
      // 同时指定路径与分类时，显式关闭 autoTMM 以确保 savepath 不被分类默认路径覆盖
      formData.append("autoTMM", "false");
    } else if (!rawPath && rawCategory) {
      // 仅指定分类未指定路径时，开启 autoTMM 使用分类默认目录
      formData.append("autoTMM", "true");
    }
  }

  if (rawTag) {
    formData.append("tags", rawTag);
  }

  if (options.addAtPaused) {
    // 同时发送新旧参数，兼容 QB < 5.1 (paused) 与 QB >= 5.1 (stopped)
    formData.append("paused", "true");
    formData.append("stopped", "true");
  }

  if (options.skipChecking) {
    // 兼容 QB < 5.3 (skip_checking) 与 QB >= 5.3 (seedMode)
    formData.append("skip_checking", "true");
    formData.append("seedMode", "true");
  }

  if (options.sequentialDownload) {
    formData.append("sequentialDownload", "true");
  }

  if (options.firstLastPiecePrio) {
    formData.append("firstLastPiecePrio", "true");
  }

  return formData;
}

export class QBTokenClient {
  private readonly address: string;
  private readonly token: string;
  private readonly bypassCSRF: boolean;
  private readonly timeout: number;

  constructor(config: Pick<QBDownloader, "address" | "token" | "bypassCSRF">, timeout = 30_000) {
    this.address = normalizeQBAddress(config.address);
    this.token = normalizeQBToken(config.token);
    this.bypassCSRF = config.bypassCSRF ?? true;
    this.timeout = timeout;
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      ...(extra ?? {}),
    };
    if (this.bypassCSRF) {
      // 空字符串哨兵：由 replaceUnsafeHeader 通过 Chrome DNR 移除 Origin 头
      headers.origin = "";
    }
    return headers;
  }

  private formatError(err: unknown, op: string): string {
    if (isAxiosError(err)) {
      const status = err.response?.status;
      if (status === 401 || status === 403) {
        return `qBittorrent ${op}鉴权失败 (HTTP ${status})，请检查 API Token 是否正确以及版本是否为 v5.2+（或开启绕过 CSRF）`;
      }
      if (status) {
        const body = typeof err.response?.data === "string" ? err.response.data.trim() : "";
        return `qBittorrent ${op}失败 (HTTP ${status}${body ? `: ${body}` : ""})`;
      }
      if (err.code === "ECONNABORTED") {
        return `连接 qBittorrent 超时，请检查地址与网络连通性`;
      }
      return `无法连接到 qBittorrent (${err.message})`;
    }
    return err instanceof Error ? err.message : String(err);
  }

  async testConnection(): Promise<TestQBResult> {
    if (!this.address) {
      return { success: false, message: "请填写 qBittorrent 地址" };
    }
    if (!this.token) {
      return { success: false, message: "请填写 qBittorrent API Token" };
    }

    try {
      const [verRes, apiRes] = await Promise.all([
        qbAxios.get<string>(urlJoin(this.address, "/api/v2/app/version"), {
          headers: this.buildHeaders(),
          timeout: 15_000,
          responseType: "text",
        }),
        qbAxios.get<string>(urlJoin(this.address, "/api/v2/app/webapiVersion"), {
          headers: this.buildHeaders(),
          timeout: 15_000,
          responseType: "text",
        }),
      ]);
      const version = String(verRes.data ?? "").trim();
      const webApiVersion = String(apiRes.data ?? "").trim();
      if (!version) {
        return { success: false, message: "qBittorrent 未返回有效版本信息，请检查地址是否正确" };
      }
      return {
        success: true,
        version,
        webApiVersion,
        message: `连接成功：${version}${webApiVersion ? ` (WebAPI ${webApiVersion})` : ""}`,
      };
    } catch (err) {
      return { success: false, message: this.formatError(err, "连接") };
    }
  }

  async fetchExistingMeta(): Promise<{ success: boolean; tags: string[]; categories: string[]; message?: string }> {
    try {
      const [tagsRes, catsRes] = await Promise.all([
        qbAxios.get<string[]>(urlJoin(this.address, "/api/v2/torrents/tags"), {
          headers: this.buildHeaders(),
          timeout: 15_000,
        }),
        qbAxios.get<Record<string, { name: string; savePath: string }>>(
          urlJoin(this.address, "/api/v2/torrents/categories"),
          {
            headers: this.buildHeaders(),
            timeout: 15_000,
          },
        ),
      ]);
      return {
        success: true,
        tags: Array.isArray(tagsRes.data) ? tagsRes.data : [],
        categories: catsRes.data && typeof catsRes.data === "object" ? Object.keys(catsRes.data) : [],
      };
    } catch (err) {
      return { success: false, tags: [], categories: [], message: this.formatError(err, "读取标签/分类") };
    }
  }

  async addTorrent(
    url: string,
    options: PushTorrentOptions = {},
    downloadRequestConfig?: AxiosRequestConfig,
    preFetchedFile?: ParsedTorrentFile,
  ): Promise<{ success: boolean; message?: string }> {
    if (!this.address || !this.token) {
      return { success: false, message: "qBittorrent 地址或 Token 未配置" };
    }

    try {
      let formData: FormData;
      if (preFetchedFile) {
        formData = buildAddTorrentFormData(
          { type: "file", blob: preFetchedFile.blob, filename: preFetchedFile.name },
          options,
        );
      } else if (url.startsWith("magnet:")) {
        formData = buildAddTorrentFormData({ type: "url", url }, options);
      } else {
        const torrentFile = await getRemoteTorrentFile({
          url,
          ...(downloadRequestConfig ?? {}),
        });
        formData = buildAddTorrentFormData(
          { type: "file", blob: torrentFile.blob, filename: torrentFile.name },
          options,
        );
      }

      const res = await qbAxios.post<string | QBAddTorrentJsonResponse>(
        urlJoin(this.address, "/api/v2/torrents/add"),
        formData,
        {
          headers: this.buildHeaders(),
          timeout: this.timeout,
        },
      );

      if (typeof res.data === "object" && res.data !== null) {
        const data = res.data as QBAddTorrentJsonResponse;
        const ok = (data.success_count ?? 0) > 0 && (data.failure_count ?? 0) === 0;
        if (ok) {
          return { success: true };
        }
        return {
          success: false,
          message: `qBittorrent 拒绝添加种子 (成功: ${data.success_count ?? 0}, 失败: ${data.failure_count ?? 0})`,
        };
      }

      const text = String(res.data ?? "").trim();
      if (text === "Ok." || res.status === 200 || res.status === 204) {
        if (text === "Fails.") {
          return { success: false, message: "qBittorrent 返回 Fails.（可能种子无效或已存在）" };
        }
        return { success: true };
      }
      return { success: false, message: text || "qBittorrent 添加种子失败" };
    } catch (err) {
      return { success: false, message: this.formatError(err, "推送种子") };
    }
  }
}
