import React, { useEffect, useMemo, useState } from "react";
import {
  CheckSquare,
  Copy,
  ListChecks,
  Loader2,
  Search,
  Send,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { ETorrentStatus, type ITorrent } from "@ptd/site";
import { sendRuntimeMessage } from "@/messages.ts";
import type { MatchedSiteInfo } from "~/shared/types.ts";
import { copyText, formatBytes, formatTimestamp, isFreeTorrent } from "../pageDetector.ts";

interface AdvancedListModalProps {
  open: boolean;
  torrents: ITorrent[];
  siteMatch: MatchedSiteInfo;
  onClose: () => void;
  onPushSelected: (selected: ITorrent[]) => void;
  onNotify: (msg: string, type?: "success" | "error" | "warning" | "info") => void;
}

function getTorrentKey(t: ITorrent, idx: number): string {
  return String(t.id ?? t.url ?? t.link ?? idx);
}

export const AdvancedListModal: React.FC<AdvancedListModalProps> = ({
  open,
  torrents,
  siteMatch,
  onClose,
  onPushSelected,
  onNotify,
}) => {
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [keyword, setKeyword] = useState("");
  const [copying, setCopying] = useState(false);

  const keyedTorrents = useMemo(
    () => torrents.map((torrent, idx) => ({ key: getTorrentKey(torrent, idx), torrent })),
    [torrents],
  );

  // 打开弹窗时默认全选当前页解析到的种子（与 PT-depiler 一致）
  useEffect(() => {
    if (open) {
      setSelectedKeys(new Set(keyedTorrents.map((x) => x.key)));
      setKeyword("");
    }
  }, [open, keyedTorrents]);

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return keyedTorrents;
    return keyedTorrents.filter(({ torrent }) => {
      const hay = [
        torrent.title,
        torrent.subTitle,
        torrent.category,
        ...(torrent.tags ?? []).map((t) => t.name),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [keyedTorrents, keyword]);

  const selectedTorrents = useMemo(
    () => keyedTorrents.filter((x) => selectedKeys.has(x.key)).map((x) => x.torrent),
    [keyedTorrents, selectedKeys],
  );

  const totalSelectedSize = useMemo(
    () => selectedTorrents.reduce((sum, t) => sum + (Number(t.size) || 0), 0),
    [selectedTorrents],
  );

  if (!open) return null;

  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every((item) => selectedKeys.has(item.key));

  const toggleAllFiltered = () => {
    const next = new Set(selectedKeys);
    if (allFilteredSelected) {
      filteredItems.forEach((item) => next.delete(item.key));
    } else {
      filteredItems.forEach((item) => next.add(item.key));
    }
    setSelectedKeys(next);
  };

  const toggleOne = (key: string) => {
    const next = new Set(selectedKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelectedKeys(next);
  };

  const selectWithSeeders = () => {
    setSelectedKeys(new Set(filteredItems.filter((x) => (x.torrent.seeders ?? 0) > 0).map((x) => x.key)));
  };

  const selectNotSeeding = () => {
    setSelectedKeys(
      new Set(
        filteredItems
          .filter(
            (x) =>
              x.torrent.status === undefined ||
              ![ETorrentStatus.seeding, ETorrentStatus.downloading].includes(x.torrent.status),
          )
          .map((x) => x.key),
      ),
    );
  };

  const selectFreeOnly = () => {
    setSelectedKeys(new Set(filteredItems.filter((x) => isFreeTorrent(x.torrent)).map((x) => x.key)));
  };

  const handleCopyLinks = async () => {
    if (selectedTorrents.length === 0) return;
    setCopying(true);
    try {
      const links: string[] = [];
      for (const torrent of selectedTorrents) {
        const res = await sendRuntimeMessage("getTorrentDownloadLink", { torrent, siteMatch });
        if (res.needSiteConfig) {
          onNotify(res.message || `${res.needSiteConfig.siteName} 需要先配置凭证`, "error");
          return;
        }
        if (res.success && res.link) {
          links.push(res.link);
        }
      }
      if (links.length === 0) {
        onNotify("未能解析出任何可复制的下载链接", "error");
        return;
      }
      const ok = await copyText(links.join("\n"));
      onNotify(ok ? `已复制 ${links.length} 条下载链接` : "复制失败", ok ? "success" : "error");
    } catch (err) {
      onNotify(`复制失败：${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setCopying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[2147483645] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
          <div className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-blue-400" />
            <h2 className="text-sm font-semibold">
              高级列表 · {siteMatch.siteName}（本页共解析 {torrents.length} 个种子）
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={toggleAllFiltered}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {allFilteredSelected ? <CheckSquare className="h-3.5 w-3.5 text-blue-600" /> : <Square className="h-3.5 w-3.5" />}
              {allFilteredSelected ? "取消全选" : "全选"}
            </button>
            <button
              type="button"
              onClick={selectWithSeeders}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              选有做种
            </button>
            <button
              type="button"
              onClick={selectNotSeeding}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              选未做种
            </button>
            <button
              type="button"
              onClick={selectFreeOnly}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 cursor-pointer"
            >
              <Sparkles className="h-3 w-3" />
              仅选 Free
            </button>
          </div>

          <div className="relative w-60">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="过滤标题 / 副标题 / 标签..."
              className="w-full rounded-lg border border-slate-200 bg-white py-1 pr-2.5 pl-8 text-xs outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] font-semibold text-slate-600 shadow-2xs">
              <tr>
                <th className="w-10 px-3 py-2 text-center">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleAllFiltered}
                    className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                  />
                </th>
                <th className="w-24 px-2 py-2">分类</th>
                <th className="px-2 py-2">标题 / 副标题</th>
                <th className="w-20 px-2 py-2 text-right">大小</th>
                <th className="w-14 px-2 py-2 text-right">做种</th>
                <th className="w-14 px-2 py-2 text-right">下载</th>
                <th className="w-16 px-2 py-2 text-right">完成</th>
                <th className="w-32 px-3 py-2 text-center">发布时间</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.map(({ key, torrent }) => {
                const checked = selectedKeys.has(key);
                const free = isFreeTorrent(torrent);
                return (
                  <tr
                    key={key}
                    onClick={() => toggleOne(key)}
                    className={`transition cursor-pointer ${checked ? "bg-blue-50/40 hover:bg-blue-50/70" : "hover:bg-slate-50"}`}
                  >
                    <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleOne(key)}
                        className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                      />
                    </td>
                    <td className="px-2 py-2 text-[11px] text-slate-500">
                      <span className="line-clamp-2">{torrent.category || "-"}</span>
                    </td>
                    <td className="max-w-md px-2 py-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {free && (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Free
                          </span>
                        )}
                        {(torrent.tags ?? [])
                          .filter((t) => t.name && !(free && /^free$/i.test(t.name)))
                          .slice(0, 4)
                          .map((tag, i) => (
                            <span
                              key={`${tag.name}-${i}`}
                              className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                            >
                              {tag.name}
                            </span>
                          ))}
                        {torrent.url ? (
                          <a
                            href={torrent.url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="font-medium text-slate-800 hover:text-blue-600 hover:underline"
                          >
                            {torrent.title || "(无标题)"}
                          </a>
                        ) : (
                          <span className="font-medium text-slate-800">{torrent.title || "(无标题)"}</span>
                        )}
                      </div>
                      {torrent.subTitle && (
                        <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">{torrent.subTitle}</div>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-[11px] whitespace-nowrap text-slate-700">
                      {formatBytes(torrent.size)}
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-[11px] text-emerald-700">
                      {torrent.seeders ?? "-"}
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-[11px] text-amber-700">
                      {torrent.leechers ?? "-"}
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-[11px] text-slate-500">
                      {torrent.completed ?? "-"}
                    </td>
                    <td className="px-3 py-2 text-center font-mono text-[11px] whitespace-nowrap text-slate-500">
                      {formatTimestamp(torrent.time)}
                    </td>
                  </tr>
                );
              })}
              {filteredItems.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-xs text-slate-400">
                    没有匹配当前筛选条件的种子
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <div className="text-xs text-slate-600">
            已勾选 <strong className="text-slate-900">{selectedTorrents.length}</strong> 个种子
            {totalSelectedSize > 0 && (
              <span className="ml-2 text-slate-500">（合计 {formatBytes(totalSelectedSize)}）</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={selectedTorrents.length === 0 || copying}
              onClick={handleCopyLinks}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              {copying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Copy className="h-3.5 w-3.5" />}
              复制下载链接
            </button>
            <button
              type="button"
              disabled={selectedTorrents.length === 0}
              onClick={() => onPushSelected(selectedTorrents)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-blue-700 disabled:opacity-40 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              推送到 QB ({selectedTorrents.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
