import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckSquare,
  Loader2,
  Send,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import type { ITorrent } from "@ptd/site";
import { sendRuntimeMessage } from "@/messages.ts";
import {
  formatDirectoryOptionLabel,
  pickDefaultDirectoryId,
  resolveEffectiveTag,
} from "~/shared/qbHelper.ts";
import { updateSettings } from "~/shared/storage.ts";
import type { MatchedSiteInfo, QBDownloader } from "~/shared/types.ts";
import type { MatchedListRow } from "../listRowMatcher.ts";
import { formatBytes, isFreeTorrent } from "../pageDetector.ts";

interface BatchPushBarProps {
  matchedRows: MatchedListRow[];
  selectedKeys: Set<string>;
  downloaders: QBDownloader[];
  lastDownloaderId?: string;
  lastDirectoryByDownloader?: Record<string, string>;
  siteMatch: MatchedSiteInfo;
  onSelectKeys: (next: Set<string>) => void;
  onClearSelection: () => void;
  onPushingChange: (keys: string[], pushing: boolean) => void;
  onPushed: (keys: string[]) => void;
  onOpenAdvancedPush: (torrents: ITorrent[], keys: string[]) => void;
  onNotify: (msg: string, type?: "success" | "error" | "warning" | "info") => void;
}

export const BatchPushBar: React.FC<BatchPushBarProps> = ({
  matchedRows,
  selectedKeys,
  downloaders,
  lastDownloaderId,
  lastDirectoryByDownloader,
  siteMatch,
  onSelectKeys,
  onClearSelection,
  onPushingChange,
  onPushed,
  onOpenAdvancedPush,
  onNotify,
}) => {
  const [selectedDownloaderId, setSelectedDownloaderId] = useState("");
  const [selectedDirId, setSelectedDirId] = useState("");
  const [pushing, setPushing] = useState(false);
  const [errorState, setErrorState] = useState<{
    message: string;
    needSiteConfig?: { siteId: string; siteName: string };
  } | null>(null);

  const enabledDownloaders = useMemo(
    () => [...downloaders].filter((d) => d.enabled).sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0)),
    [downloaders],
  );

  const selectedRows = useMemo(
    () => matchedRows.filter((row) => selectedKeys.has(row.key)),
    [matchedRows, selectedKeys],
  );

  const freeRows = useMemo(
    () => matchedRows.filter((row) => isFreeTorrent(row.torrent)),
    [matchedRows],
  );

  const totalSize = useMemo(
    () => selectedRows.reduce((sum, r) => sum + (Number(r.torrent.size) || 0), 0),
    [selectedRows],
  );

  const isVisible = selectedRows.length > 0;

  // 当操作栏出现或配置变更时，初始化默认选中的 QB 和目录
  useEffect(() => {
    if (!isVisible) {
      setErrorState(null);
      return;
    }
    if (enabledDownloaders.length === 0) {
      setSelectedDownloaderId("");
      setSelectedDirId("");
      return;
    }
    setSelectedDownloaderId((prev) => {
      if (prev && enabledDownloaders.some((d) => d.id === prev)) return prev;
      const dl = enabledDownloaders.find((d) => d.id === lastDownloaderId) ?? enabledDownloaders[0];
      setSelectedDirId(pickDefaultDirectoryId(dl, lastDirectoryByDownloader));
      return dl.id;
    });
  }, [isVisible, enabledDownloaders, lastDownloaderId, lastDirectoryByDownloader]);

  const activeDownloader = useMemo(
    () => enabledDownloaders.find((d) => d.id === selectedDownloaderId) ?? enabledDownloaders[0] ?? null,
    [enabledDownloaders, selectedDownloaderId],
  );

  const activeDirectory = useMemo(
    () => (selectedDirId ? activeDownloader?.directories.find((d) => d.id === selectedDirId) : undefined),
    [activeDownloader, selectedDirId],
  );

  // 确保目录在当前 QB 切换或配置同步后仍有效
  useEffect(() => {
    if (!activeDownloader) return;
    if (selectedDirId && !activeDownloader.directories.some((d) => d.id === selectedDirId)) {
      setSelectedDirId(pickDefaultDirectoryId(activeDownloader, lastDirectoryByDownloader));
    }
  }, [activeDownloader, selectedDirId, lastDirectoryByDownloader]);

  if (!isVisible) return null;

  const allSelected = matchedRows.length > 0 && selectedRows.length === matchedRows.length;

  const handleToggleAll = () => {
    if (allSelected) {
      onClearSelection();
    } else {
      onSelectKeys(new Set(matchedRows.map((r) => r.key)));
    }
  };

  const handleSelectFree = () => {
    if (freeRows.length === 0) {
      onNotify("本页未检测到 Free 种子", "info");
      return;
    }
    onSelectKeys(new Set(freeRows.map((r) => r.key)));
  };

  const handleDownloaderChange = (nextId: string) => {
    setSelectedDownloaderId(nextId);
    setErrorState(null);
    const nextDl = enabledDownloaders.find((d) => d.id === nextId);
    setSelectedDirId(pickDefaultDirectoryId(nextDl, lastDirectoryByDownloader));
  };

  const handleBatchPush = async () => {
    if (selectedRows.length === 0 || !activeDownloader || pushing) return;
    setPushing(true);
    setErrorState(null);
    const targetKeys = selectedRows.map((r) => r.key);
    onPushingChange(targetKeys, true);

    updateSettings((curr) => ({
      ...curr,
      ui: {
        ...curr.ui,
        lastDownloaderId: activeDownloader.id,
        lastDirectoryByDownloader: {
          ...(curr.ui.lastDirectoryByDownloader ?? {}),
          [activeDownloader.id]: selectedDirId,
        },
      },
    })).catch(() => {});

    const finalTag = resolveEffectiveTag(activeDownloader, activeDirectory);
    const finalCategory = activeDirectory?.category?.trim() || "";
    const finalPath = activeDirectory?.path?.trim() || "";
    const addAtPaused = !activeDownloader.autoStart;

    try {
      const res = await sendRuntimeMessage("pushTorrentsBatch", {
        items: selectedRows.map((row) => ({
          torrent: row.torrent,
          downloaderId: activeDownloader.id,
          directoryId: activeDirectory?.id,
          options: {
            savePath: finalPath,
            tag: finalTag,
            category: finalCategory,
            addAtPaused,
          },
          siteMatch,
        })),
      });

      if (res.needSiteConfig) {
        setErrorState({
          message: res.errors[0] || `${res.needSiteConfig.siteName} 需要先配置站点凭证`,
          needSiteConfig: res.needSiteConfig,
        });
      } else if (res.failedCount === 0) {
        const dirLabel =
          activeDirectory?.name?.trim() || activeDirectory?.path?.trim() || activeDirectory?.category?.trim() || "默认目录";
        onPushed(targetKeys);
        onNotify(
          `批量推送成功：${res.successCount} 个种子 → ${activeDownloader.name} (${dirLabel})${
            finalTag ? ` [标签: ${finalTag}]` : ""
          }`,
          "success",
        );
        onClearSelection();
      } else if (res.successCount > 0) {
        onNotify(`部分推送成功：成功 ${res.successCount} 个，失败 ${res.failedCount} 个`, "warning");
        setErrorState({ message: res.errors.join("；") });
      } else {
        setErrorState({ message: res.errors.join("；") || "批量推送失败" });
      }
    } catch (err) {
      setErrorState({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setPushing(false);
      onPushingChange(targetKeys, false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        left: "50%",
        bottom: "16px",
        transform: "translateX(-50%)",
        maxWidth: "calc(100vw - 24px)",
        zIndex: 2147483642,
      }}
      className="flex flex-col items-center gap-2"
    >
      {/* Inline Error Banner */}
      {errorState && (
        <div className="flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2 text-xs text-red-700 shadow-lg">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="break-words">{errorState.message}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {errorState.needSiteConfig && (
              <button
                type="button"
                onClick={() =>
                  sendRuntimeMessage("openOptionsPage", {
                    tab: "sites",
                    siteId: errorState.needSiteConfig!.siteId,
                  })
                }
                className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-700 cursor-pointer"
              >
                <Settings className="h-3 w-3" />
                配置 {errorState.needSiteConfig.siteName} 凭证
              </button>
            )}
            <button
              type="button"
              onClick={() => setErrorState(null)}
              className="rounded p-0.5 text-red-500 hover:bg-red-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Sticky Batch Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-700/80 bg-slate-900/95 px-3.5 py-2.5 text-white shadow-2xl backdrop-blur-md">
        {/* Selection Count & Quick Filters */}
        <div className="flex items-center gap-1.5 pr-1">
          <span className="inline-flex items-center gap-1 rounded-lg bg-blue-600/25 px-2 py-1 text-xs font-semibold text-blue-200">
            已选 <strong className="text-white">{selectedRows.length}</strong>/{matchedRows.length}
            {totalSize > 0 && <span className="text-[11px] font-normal text-blue-200/80">({formatBytes(totalSize)})</span>}
          </span>

          <button
            type="button"
            disabled={pushing}
            onClick={handleToggleAll}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            {allSelected ? <CheckSquare className="h-3 w-3 text-blue-400" /> : <Square className="h-3 w-3" />}
            {allSelected ? "取消全选" : "全选本页"}
          </button>

          {freeRows.length > 0 && (
            <button
              type="button"
              disabled={pushing}
              onClick={handleSelectFree}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-700/80 bg-emerald-950/80 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-900/80 disabled:opacity-40 cursor-pointer"
            >
              <Sparkles className="h-3 w-3" />
              仅选 Free
            </button>
          )}
        </div>

        <div className="hidden h-5 w-px bg-slate-700 sm:block" />

        {/* QB & Directory Selectors */}
        {activeDownloader ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={activeDownloader.id}
              disabled={pushing}
              onChange={(e) => handleDownloaderChange(e.target.value)}
              title="选择目标 QB 下载器"
              className="max-w-[140px] rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-white outline-none focus:border-blue-400"
            >
              {enabledDownloaders.map((dl) => (
                <option key={dl.id} value={dl.id}>
                  {dl.name}
                </option>
              ))}
            </select>

            <select
              value={selectedDirId}
              disabled={pushing}
              onChange={(e) => setSelectedDirId(e.target.value)}
              title="选择目标保存目录"
              className="min-w-[160px] max-w-[260px] rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-blue-400"
            >
              <option value="">
                默认目录
                {activeDownloader.defaultTag?.trim() ? `  [标签:${activeDownloader.defaultTag.trim()}]` : ""}
              </option>
              {activeDownloader.directories.map((dir) => (
                <option key={dir.id} value={dir.id}>
                  {formatDirectoryOptionLabel(activeDownloader, dir)}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => sendRuntimeMessage("openOptionsPage", { tab: "downloaders" })}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5" />
            先配置 QB
          </button>
        )}

        {/* Action Buttons */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={pushing}
            onClick={() =>
              onOpenAdvancedPush(
                selectedRows.map((r) => r.torrent),
                selectedRows.map((r) => r.key),
              )
            }
            title="打开高级推送弹窗（可临时覆写标签/暂停/跳校验）"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            高级
          </button>

          <button
            type="button"
            disabled={!activeDownloader || pushing}
            onClick={handleBatchPush}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            {pushing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {pushing ? "推送中..." : `推送到 QB (${selectedRows.length})`}
          </button>

          <button
            type="button"
            disabled={pushing}
            onClick={onClearSelection}
            title="清空勾选并关闭操作栏"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
