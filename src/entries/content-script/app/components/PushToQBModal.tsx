import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Folder,
  Loader2,
  Send,
  Server,
  Settings,
  Tag,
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

interface PushToQBModalProps {
  open: boolean;
  torrents: Partial<ITorrent>[];
  downloaders: QBDownloader[];
  lastDownloaderId?: string;
  lastDirectoryByDownloader?: Record<string, string>;
  siteMatch: MatchedSiteInfo;
  onClose: () => void;
  onPushSuccess?: () => void;
  onNotify: (msg: string, type?: "success" | "error" | "warning" | "info") => void;
}

export const PushToQBModal: React.FC<PushToQBModalProps> = ({
  open,
  torrents,
  downloaders,
  lastDownloaderId,
  lastDirectoryByDownloader,
  siteMatch,
  onClose,
  onPushSuccess,
  onNotify,
}) => {
  const [selectedDownloaderId, setSelectedDownloaderId] = useState<string>("");
  const [selectedDirId, setSelectedDirId] = useState<string>("");
  const [sending, setSending] = useState(false);
  const [showOverrides, setShowOverrides] = useState(false);
  const [overrideTag, setOverrideTag] = useState("");
  const [overrideCategory, setOverrideCategory] = useState("");
  const [forcePause, setForcePause] = useState<"default" | "paused" | "start">("default");
  const [skipChecking, setSkipChecking] = useState(false);
  const [sequentialDownload, setSequentialDownload] = useState(false);
  const [firstLastPiecePrio, setFirstLastPiecePrio] = useState(false);
  const [resultError, setResultError] = useState<{
    message: string;
    needSiteConfig?: { siteId: string; siteName: string };
  } | null>(null);

  const enabledDownloaders = useMemo(
    () => [...downloaders].filter((d) => d.enabled).sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0)),
    [downloaders],
  );

  // 打开弹窗时预选上次使用的 QB 与目录
  useEffect(() => {
    if (!open) return;
    setResultError(null);
    if (enabledDownloaders.length === 0) {
      setSelectedDownloaderId("");
      setSelectedDirId("");
      return;
    }
    const dl =
      enabledDownloaders.find((d) => d.id === lastDownloaderId) ??
      enabledDownloaders[0];
    setSelectedDownloaderId(dl.id);
    setSelectedDirId(pickDefaultDirectoryId(dl, lastDirectoryByDownloader));
  }, [open, enabledDownloaders, lastDownloaderId, lastDirectoryByDownloader]);

  const activeDownloader = useMemo(
    () => enabledDownloaders.find((d) => d.id === selectedDownloaderId) ?? enabledDownloaders[0] ?? null,
    [enabledDownloaders, selectedDownloaderId],
  );

  const activeDirectory = useMemo(
    () => (selectedDirId ? activeDownloader?.directories.find((d) => d.id === selectedDirId) : undefined),
    [activeDownloader, selectedDirId],
  );

  if (!open) return null;

  const effectiveTag = resolveEffectiveTag(activeDownloader, activeDirectory, overrideTag);
  const effectiveCategory = overrideCategory.trim() || activeDirectory?.category?.trim() || "";

  const handleDownloaderChange = (nextId: string) => {
    setSelectedDownloaderId(nextId);
    setResultError(null);
    const nextDl = enabledDownloaders.find((d) => d.id === nextId);
    setSelectedDirId(pickDefaultDirectoryId(nextDl, lastDirectoryByDownloader));
  };

  const handlePush = async () => {
    if (!activeDownloader) return;
    setSending(true);
    setResultError(null);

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

    const addAtPaused =
      forcePause === "paused" ? true : forcePause === "start" ? false : !activeDownloader.autoStart;

    const finalTag = resolveEffectiveTag(activeDownloader, activeDirectory, overrideTag);
    const finalCategory = overrideCategory.trim() || activeDirectory?.category?.trim() || "";
    const finalPath = activeDirectory?.path?.trim() || "";

    try {
      if (torrents.length === 1) {
        const res = await sendRuntimeMessage("pushTorrent", {
          torrent: torrents[0],
          downloaderId: activeDownloader.id,
          directoryId: activeDirectory?.id,
          options: {
            savePath: finalPath,
            tag: finalTag,
            category: finalCategory,
            addAtPaused,
            skipChecking,
            sequentialDownload,
            firstLastPiecePrio,
          },
          siteMatch,
        });

        if (res.success) {
          const dirLabel = activeDirectory?.name || activeDirectory?.path || activeDirectory?.category || "默认目录";
          onPushSuccess?.();
          onNotify(
            `推送成功：${activeDownloader.name} → ${dirLabel}${finalTag ? ` [标签: ${finalTag}]` : ""}`,
            "success",
          );
          onClose();
        } else {
          setResultError({
            message: res.message || "推送失败",
            needSiteConfig: res.needSiteConfig,
          });
        }
      } else {
        const res = await sendRuntimeMessage("pushTorrentsBatch", {
          items: torrents.map((t) => ({
            torrent: t,
            downloaderId: activeDownloader.id,
            directoryId: activeDirectory?.id,
            options: {
              savePath: finalPath,
              tag: finalTag,
              category: finalCategory,
              addAtPaused,
              skipChecking,
              sequentialDownload,
              firstLastPiecePrio,
            },
            siteMatch,
          })),
        });

        if (res.needSiteConfig) {
          setResultError({
            message: res.errors[0] || `${res.needSiteConfig.siteName} 需要先配置站点凭证`,
            needSiteConfig: res.needSiteConfig,
          });
        } else if (res.failedCount === 0) {
          onPushSuccess?.();
          onNotify(`批量推送成功：共 ${res.successCount} 个种子已添加到 ${activeDownloader.name}`, "success");
          onClose();
        } else if (res.successCount > 0) {
          onNotify(`推送部分完成：成功 ${res.successCount} 个，失败 ${res.failedCount} 个`, "warning");
          setResultError({ message: res.errors.join("；") });
        } else {
          setResultError({ message: res.errors.join("；") || "批量推送失败" });
        }
      }
    } catch (err) {
      setResultError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[2147483646] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !sending) onClose();
      }}
    >
      <div className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
          <div className="flex items-center gap-2">
            <Send className="h-4 w-4 text-blue-400" />
            <h2 className="text-sm font-semibold">
              推送到 QB（共 {torrents.length} 个种子）
            </h2>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            className="rounded-lg p-1 text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-3 p-4">
          {torrents.length === 1 && torrents[0]?.title && (
            <div className="truncate rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700" title={torrents[0].title}>
              <span className="font-medium text-slate-500">目标种子：</span>
              {torrents[0].title}
            </div>
          )}

          {resultError && (
            <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="flex-1 break-words">{resultError.message}</div>
              </div>
              {resultError.needSiteConfig && (
                <button
                  type="button"
                  onClick={() =>
                    sendRuntimeMessage("openOptionsPage", {
                      tab: "sites",
                      siteId: resultError.needSiteConfig!.siteId,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700 cursor-pointer"
                >
                  <Settings className="h-3.5 w-3.5" />
                  前往配置 {resultError.needSiteConfig.siteName} 凭证
                </button>
              )}
            </div>
          )}

          {!activeDownloader ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 py-7 text-center">
              <Server className="mb-2 h-7 w-7 text-slate-400" />
              <p className="text-sm font-medium text-slate-700">暂无可用的 QB 下载器</p>
              <p className="mt-1 text-xs text-slate-500">请先在插件配置中添加并启用 qBittorrent</p>
              <button
                type="button"
                onClick={() => sendRuntimeMessage("openOptionsPage", { tab: "downloaders" })}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5" />
                前往配置 QB
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Dropdown 1: QB Downloader */}
              <div>
                <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <Server className="h-3.5 w-3.5 text-blue-600" />
                  <span>QB 下载器</span>
                </label>
                <select
                  value={activeDownloader.id}
                  disabled={sending}
                  onChange={(e) => handleDownloaderChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                >
                  {enabledDownloaders.map((dl) => (
                    <option key={dl.id} value={dl.id}>
                      {dl.name} ({dl.address})
                    </option>
                  ))}
                </select>
              </div>

              {/* Dropdown 2: Directory */}
              <div>
                <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <Folder className="h-3.5 w-3.5 text-blue-600" />
                  <span>保存目录</span>
                </label>
                <select
                  value={selectedDirId}
                  disabled={sending}
                  onChange={(e) => setSelectedDirId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                >
                  <option value="">
                    默认目录（使用 QB 默认路径）
                    {activeDownloader.defaultTag?.trim() ? `  [标签:${activeDownloader.defaultTag.trim()}]` : ""}
                  </option>
                  {activeDownloader.directories.map((dir) => (
                    <option key={dir.id} value={dir.id}>
                      {formatDirectoryOptionLabel(activeDownloader, dir)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Effective tag / category summary */}
              {(effectiveTag || effectiveCategory) && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">
                  {effectiveTag && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 font-medium text-blue-700">
                      <Tag className="h-3 w-3" />
                      标签: {effectiveTag}
                    </span>
                  )}
                  {effectiveCategory && (
                    <span className="inline-flex items-center rounded-full bg-indigo-100 px-2 py-0.5 font-medium text-indigo-700">
                      分类: {effectiveCategory}
                    </span>
                  )}
                </div>
              )}

              {/* Collapsible temporary override options */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70">
                <button
                  type="button"
                  onClick={() => setShowOverrides((v) => !v)}
                  className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100/80 cursor-pointer"
                >
                  <span>高级选项（临时覆盖标签 / 暂停 / 跳校验）</span>
                  {showOverrides ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>

                {showOverrides && (
                  <div className="space-y-2.5 border-t border-slate-200 bg-white p-3 text-xs">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-500">临时覆盖标签</label>
                        <input
                          type="text"
                          value={overrideTag}
                          onChange={(e) => setOverrideTag(e.target.value)}
                          placeholder="留空沿用预设"
                          className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs outline-none focus:border-blue-500"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-500">临时覆盖分类</label>
                        <input
                          type="text"
                          value={overrideCategory}
                          onChange={(e) => setOverrideCategory(e.target.value)}
                          placeholder="留空沿用预设"
                          className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-0.5 text-slate-700">
                      <select
                        value={forcePause}
                        onChange={(e) => setForcePause(e.target.value as any)}
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                      >
                        <option value="default">启动：跟随 QB 设置</option>
                        <option value="start">启动：立即开始</option>
                        <option value="paused">启动：暂停添加</option>
                      </select>

                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={skipChecking}
                          onChange={(e) => setSkipChecking(e.target.checked)}
                          className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                        />
                        <span>跳校验</span>
                      </label>

                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={sequentialDownload}
                          onChange={(e) => setSequentialDownload(e.target.checked)}
                          className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                        />
                        <span>顺序下载</span>
                      </label>

                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={firstLastPiecePrio}
                          onChange={(e) => setFirstLastPiecePrio(e.target.checked)}
                          className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                        />
                        <span>先下首尾</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {activeDownloader && (
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
            <button
              type="button"
              disabled={sending}
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={handlePush}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              {sending ? "推送中..." : "立即推送"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
