import type { AxiosRequestConfig } from "axios";
import parseTorrent, { type Instance as TorrentInstance } from "parse-torrent";
import isValidFilename from "valid-filename";
import { axios } from "@ptd/site/utils/adapter.ts";
import { decodePercent } from "@ptd/utils/url.ts";
import { extractHtmlTitle } from "./downloadRecovery.ts";

export interface ParsedTorrentFile {
  name: string;
  blob: Blob;
  info: TorrentInstance;
}

export class TorrentFetchError extends Error {
  readonly status?: number;
  readonly contentType?: string;
  readonly finalUrl?: string;
  readonly bodySnippet?: string;
  readonly htmlTitle?: string;

  constructor(
    message: string,
    meta: {
      status?: number;
      contentType?: string;
      finalUrl?: string;
      bodySnippet?: string;
      htmlTitle?: string;
    } = {},
  ) {
    super(message);
    this.name = "TorrentFetchError";
    this.status = meta.status;
    this.contentType = meta.contentType;
    this.finalUrl = meta.finalUrl;
    this.bodySnippet = meta.bodySnippet;
    this.htmlTitle = meta.htmlTitle;
  }
}

const utf8FilenameRegex = /filename\*=UTF-8''([\w%\-.]+)(?:; ?|$)/i;
const asciiFilenameRegex = /^filename=(["']?)(.*?[^\\])\1(?:; ?|$)/i;

function decodeSnippet(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(buffer).subarray(0, 4096));
  } catch {
    return "";
  }
}

export async function getRemoteTorrentFile(options: AxiosRequestConfig = {}): Promise<ParsedTorrentFile> {
  const req = await axios.request<ArrayBuffer>({
    timeout: 30_000,
    withCredentials: true,
    ...options,
    responseType: "arraybuffer",
  });

  const contentType = String(req.headers?.["content-type"] ?? "");
  const finalUrl = (req.request as XMLHttpRequest | undefined)?.responseURL || options.url;

  if (contentType && /text\/html|application\/json|text\/plain/i.test(contentType)) {
    const bodySnippet = decodeSnippet(req.data);
    const htmlTitle = extractHtmlTitle(bodySnippet);
    const detail = [
      `HTTP ${req.status}`,
      contentType.split(";")[0]?.trim(),
      htmlTitle ? `页面: ${htmlTitle}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    throw new TorrentFetchError(`未获取到有效种子文件（${detail}）`, {
      status: req.status,
      contentType,
      finalUrl,
      bodySnippet,
      htmlTitle,
    });
  }

  const metaDataBytes = new Uint8Array(req.data);
  let parsedInfo: TorrentInstance;
  try {
    parsedInfo = (await parseTorrent(metaDataBytes)) as TorrentInstance;
  } catch {
    const bodySnippet = decodeSnippet(req.data);
    const htmlTitle = extractHtmlTitle(bodySnippet);
    throw new TorrentFetchError(
      `种子文件解析失败（非有效 .torrent${htmlTitle ? `，页面: ${htmlTitle}` : ""}）`,
      {
        status: req.status,
        contentType,
        finalUrl,
        bodySnippet,
        htmlTitle,
      },
    );
  }

  let torrentName = parsedInfo.name || "1.torrent";
  const disposition: string | undefined = req.headers?.["content-disposition"];

  if (disposition && disposition.includes("filename")) {
    let dispositionName = "";
    if (utf8FilenameRegex.test(disposition)) {
      dispositionName = decodePercent(utf8FilenameRegex.exec(disposition)![1]);
    } else {
      const filenameStart = disposition.toLowerCase().indexOf("filename=");
      if (filenameStart >= 0) {
        const partialDisposition = disposition.slice(filenameStart);
        const matches = asciiFilenameRegex.exec(partialDisposition);
        if (matches?.[2]) {
          dispositionName = decodePercent(matches[2], "ascii");
        }
      }
    }

    dispositionName = dispositionName.replace(/^[ "']+/, "").replace(/[ "']+$/, "");
    if (dispositionName && isValidFilename(dispositionName)) {
      torrentName = dispositionName;
    }
  }

  if (!/\.torrent$/i.test(torrentName)) {
    torrentName = `${torrentName}.torrent`;
  }

  return {
    name: torrentName,
    blob: new Blob([req.data], { type: "application/x-bittorrent" }),
    info: parsedInfo,
  };
}
