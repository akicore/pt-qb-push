import type { AxiosRequestConfig } from "axios";
import parseTorrent, { type Instance as TorrentInstance } from "parse-torrent";
import isValidFilename from "valid-filename";
import { axios } from "@ptd/site/utils/adapter.ts";
import { decodePercent } from "@ptd/utils/url.ts";

export interface ParsedTorrentFile {
  name: string;
  blob: Blob;
  info: TorrentInstance;
}

const utf8FilenameRegex = /filename\*=UTF-8''([\w%\-.]+)(?:; ?|$)/i;
const asciiFilenameRegex = /^filename=(["']?)(.*?[^\\])\1(?:; ?|$)/i;

export async function getRemoteTorrentFile(options: AxiosRequestConfig = {}): Promise<ParsedTorrentFile> {
  const req = await axios.request<ArrayBuffer>({
    timeout: 30_000,
    withCredentials: true,
    ...options,
    responseType: "arraybuffer",
  });

  const contentType = String(req.headers?.["content-type"] ?? "");
  if (contentType && /text\/html|application\/json|text\/plain/i.test(contentType)) {
    throw new Error("未获取到有效种子文件（站点可能未登录、链接已过期或需要配置站点令牌）");
  }

  const metaDataBytes = new Uint8Array(req.data);
  let parsedInfo: TorrentInstance;
  try {
    parsedInfo = (await parseTorrent(metaDataBytes)) as TorrentInstance;
  } catch {
    throw new Error("种子文件解析失败（返回内容不是有效的 .torrent 文件）");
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
