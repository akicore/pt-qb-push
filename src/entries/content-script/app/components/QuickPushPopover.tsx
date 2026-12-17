import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Folder,
  Loader2,
  Server,
  Settings,
  SlidersHorizontal,
  Tag,
  X,
  Zap,
} from "lucide-react";
import type { ITorrent } from "@ptd/site";
import { sendRuntimeMessage } from "@/messages.ts";
import { pickDefaultDirectoryId, resolveEffectiveTag } from "~/shared/qbHelper.ts";
import { updateSettings } from "~/shared/storage.ts";
import type { MatchedSiteInfo, QBDirectory, QBDownloader } from "~/shared/types.ts";
import { copyText } from "../pageDetector.ts";

export interface QuickPushTarget {
  key: string;
  torrent: ITorrent;
  anchorRect: DOMRect;
}

interface QuickPushPopoverProps {
  target: QuickPushTarget | null;
  isPushed: boolean;
  downloaders: QBDownloader[];
  lastDownloaderId?: string;
  lastDirectoryByDownloader?: Record<string, string>;
  siteMatch: MatchedSiteInfo;
  onClose: () => void;
  onPushingChange: (key: string, pushing: boolean) => void;
  onPushed: (key: string) => void;
  onOpenAdvanced: (torrent: ITorrent, key: string) => void;
  onNotify: (msg: string, type?: "success" | "error" | "warning" | "info") => void;
}

const POPOVER_WIDTH = 320;
const EDGE_MARGIN = 12;

export const QuickPushPopover: React.FC<QuickPushPopoverProps> = ({
  target,
  isPushed,
  downloaders,
  lastDownloaderId,
  lastDirectoryByDownloader,
  siteMatch,
  onClose,
  onPushingChange,
  onPushed,
  onOpenAdvanced,
  onNotify,
}) => {
  const [pushingTargetId, setPushingTargetId] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [errorState, setErrorState] = useState<{
    message: string;
    needSiteConfig?: { siteId: string; siteName: string };
  } | null>(null);

  const enabledDownloaders = useMemo(
    () => [...downloaders].filter((d) => d.enabled).sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0)),
    [downloaders],
  );

  // 每次打开新目标时重置内部状态：仅 1 个 QB 时默认展开，多个 QB 时默认折叠方便快速切换
  useEffect(() => {
    setErrorState(null);
    setPushingTargetId(null);
    setCopying(false);
    if (enabledDownloaders.length === 1) {
      setExpandedIds(new Set([enabledDownloaders[0].id]));
    } else {
      setExpandedIds(new Set());
    }
  }, [target?.key, enabledDownloaders]);

  // ESC、窗口缩放或外层页面滚动时关闭浮层，避免与行按钮脱节
  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pushingTargetId) {
        onClose();
      }
    };
    const onDismiss = () => {
      if (!pushingTargetId) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onDismiss);
    window.addEventListener("scroll", onDismiss, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("scroll", onDismiss);
    };
  }, [target, pushingTargetId, onClose]);

  const lastQuickPick = useMemo(() => {
    if (!lastDownloaderId) return null;
    const dl = enabledDownloaders.find((d) => d.id === lastDownloaderId);
    if (!dl) return null;
    const dirId = pickDefaultDirectoryId(dl, lastDirectoryByDownloader);
    const dir = dirId ? dl.directories.find((d) => d.id === dirId) : undefined;
    return { downloader: dl, directory: dir, dirId };
  }, [enabledDownloaders, lastDownloaderId, lastDirectoryByDownloader]);

  if (!target) return null;

  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = document.documentElement.clientHeight || window.innerHeight;
  const left = Math.max(EDGE_MARGIN, Math.min(target.anchorRect.left, Math.max(EDGE_MARGIN, vw - POPOVER_WIDTH - EDGE_MARGIN)));
  const spaceBelow = vh - target.anchorRect.bottom - EDGE_MARGIN;
  const spaceAbove = target.anchorRect.top - EDGE_MARGIN;
  const openUpward = spaceBelow < 260 && spaceAbove > spaceBelow;

  const positionStyle: React.CSSProperties = openUpward
    ? {
        position: "fixed",
        left: `${left}px`,
        bottom: `${Math.max(EDGE_MARGIN, vh - target.anchorRect.top + 6)}px`,
        width: `${POPOVER_WIDTH}px`,
        maxHeight: `${Math.max(200, Math.min(430, spaceAbove - 6))}px`,
        zIndex: 2147483644,
      }
    : {
        position: "fixed",
        left: `${left}px`,
        top: `${Math.max(EDGE_MARGIN, target.anchorRect.bottom + 6)}px`,
        width: `${POPOVER_WIDTH}px`,
        maxHeight: `${Math.max(200, Math.min(430, spaceBelow - 6))}px`,
        zIndex: 2147483644,
      };

  const handleDirectPush = async (
    downloader: QBDownloader,
    directory: QBDirectory | undefined,
    itemKey: string,
  ) => {
    if (pushingTargetId) return;
    setPushingTargetId(itemKey);
    setErrorState(null);
    onPushingChange(target.key, true);

    const selectedDirId = directory?.id ?? "";
    updateSettings((curr) => ({
      ...curr,
      ui: {
        ...curr.ui,
        lastDownloaderId: downloader.id,
        lastDirectoryByDownloader: {
          ...(curr.ui.lastDirectoryByDownloader ?? {}),
          [downloader.id]: selectedDirId,
        },
      },
    })).catch(() => {});

    const finalTag = resolveEffectiveTag(downloader, directory);
    const finalCategory = directory?.category?.trim() || "";
    const finalPath = directory?.path?.trim() || "";
    const addAtPaused = !downloader.autoStart;

    try {
      const res = await sendRuntimeMessage("pushTorrent", {
        torrent: target.torrent,
        downloaderId: downloader.id,
        directoryId: directory?.id,
        options: {
          savePath: finalPath,
          tag: finalTag,
          category: finalCategory,
          addAtPaused,
        },
        siteMatch,
      });

      if (res.success) {
        const dirLabel = directory?.name?.trim() || directory?.path?.trim() || directory?.category?.trim() || "默认目录";
        onPushed(target.key);
        onNotify(
          `推送成功：${downloader.name} → ${dirLabel}${finalTag ? ` [标签: ${finalTag}]` : ""}`,
          "success",
        );
        onClose();
      } else {
        setErrorState({
          message: res.message || "推送失败",
          needSiteConfig: res.needSiteConfig,
        });
      }
    } catch (err) {
      setErrorState({
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setPushingTargetId(null);
      onPushingChange(target.key, false);
    }
  };

  const handleCopyLink = async () => {
    if (copying || pushingTargetId) return;
    setCopying(true);
    setErrorState(null);
    try {
      const res = await sendRuntimeMessage("getTorrentDownloadLink", {
        torrent: target.torrent,
        siteMatch,
      });
      if (res.needSiteConfig) {
        setErrorState({
          message: res.message || `${res.needSiteConfig.siteName} 需要先配置凭证`,
          needSiteConfig: res.needSiteConfig,
        });
        return;
      }
      if (!res.success || !res.link) {
        setErrorState({ message: res.message || "未获取到下载链接" });
        return;
      }
      const ok = await copyText(res.link);
      onNotify(ok ? "已复制种子下载链接" : "复制链接失败", ok ? "success" : "error");
      if (ok) onClose();
    } catch (err) {
      setErrorState({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setCopying(false);
    }
  };

  const isBusy = Boolean(pushingTargetId);
  const allExpanded = enabledDownloaders.length > 0 && enabledDownloaders.every((dl) => expandedIds.has(dl.id));

  const handleToggleDownloader = (id: string) => {
    setExpandedIds((prev) => {
      if (prev.has(id)) {
        const next = new Set(prev);
        next.delete(id);
        return next;
      }
      // 多 QB 场景点击某个 QB 展开时自动收起其他 QB（手风琴），切第二个 QB 无需来回滚动
      return new Set([id]);
    });
  };

  const handleToggleExpandAll = () => {
    if (allExpanded) {
      setExpandedIds(new Set());
    } else {
      setExpandedIds(new Set(enabledDownloaders.map((dl) => dl.id)));
    }
  };

  return (
    <>
      {/* 透明点击遮罩，点浮层外部立即收起，不误触原站链接 */}
      <div
        style={{ position: "fixed", inset: 0, zIndex: 2147483643 }}
        onClick={() => {
          if (!isBusy) onClose();
        }}
      />

      <div
        style={positionStyle}
        className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-800 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-900 px-3 py-2 text-white">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {isPushed && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                已推
              </span>
            )}
            <span
              className="truncate text-xs font-medium text-slate-100"
              title={target.torrent.title || String(target.torrent.id || "")}
            >
              {target.torrent.title || `种子 #${target.torrent.id || ""}`}
            </span>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Inline Error */}
        {errorState && (
          <div className="space-y-1.5 border-b border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
            <div className="flex items-start gap-1.5">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div className="flex-1 break-words">{errorState.message}</div>
            </div>
            {errorState.needSiteConfig && (
              <button
                type="button"
                onClick={() =>
                  sendRuntimeMessage("openOptionsPage", {
                    tab: "sites",
                    siteId: errorState.needSiteConfig!.siteId,
                  })
                }
                className="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-red-700 cursor-pointer"
              >
                <Settings className="h-3 w-3" />
                配置 {errorState.needSiteConfig.siteName} 凭证
              </button>
            )}
          </div>
        )}

        {/* Body */}
        {enabledDownloaders.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-6 text-center">
            <Server className="mb-1.5 h-6 w-6 text-slate-400" />
            <div className="text-xs font-medium text-slate-700">暂无已启用的 QB 下载器</div>
            <button
              type="button"
              onClick={() => sendRuntimeMessage("openOptionsPage", { tab: "downloaders" })}
              className="mt-2.5 inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5" />
              前往配置 QB
            </button>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-2 space-y-2">
            {/* 置顶：上次使用的快捷直推 */}
            {lastQuickPick && (() => {
              const { downloader, directory } = lastQuickPick;
              const quickKey = `quick:${downloader.id}:${directory?.id ?? ""}`;
              const dirLabel =
                directory?.name?.trim() || directory?.path?.trim() || directory?.category?.trim() || "默认目录";
              const tag = resolveEffectiveTag(downloader, directory);
              return (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleDirectPush(downloader, directory, quickKey)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/90 px-2.5 py-2 text-left transition hover:border-blue-400 hover:bg-blue-100/80 disabled:opacity-60 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 text-[10px] font-semibold text-blue-600">
                      <Zap className="h-3 w-3 shrink-0" />
                      <span>上次使用 · 一键直推</span>
                    </div>
                    <div className="mt-0.5 truncate text-xs font-semibold text-slate-900">
                      {downloader.name} → {dirLabel}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {tag && (
                      <span className="max-w-[78px] truncate rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                        {tag}
                      </span>
                    )}
                    {pushingTargetId === quickKey && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />}
                  </div>
                </button>
              );
            })()}

            {/* 多 QB 时提供快捷全部展开/收起栏 */}
            {enabledDownloaders.length > 1 && (
              <div className="flex items-center justify-between px-0.5 pt-0.5 text-[11px] text-slate-500">
                <span>选择 QB 展开目录（共 {enabledDownloaders.length} 个）</span>
                <button
                  type="button"
                  onClick={handleToggleExpandAll}
                  className="font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                >
                  {allExpanded ? "全部收起" : "全部展开"}
                </button>
              </div>
            )}

            {/* 所有已启用 QB 及可折叠目录列表 */}
            <div className="space-y-1.5">
              {enabledDownloaders.map((dl) => {
                const defaultKey = `dir:${dl.id}:`;
                const defaultTag = resolveEffectiveTag(dl, undefined);
                const isExpanded = expandedIds.has(dl.id);
                return (
                  <div key={dl.id} className="overflow-hidden rounded-lg border border-slate-200/90 bg-slate-50/40">
                    <button
                      type="button"
                      onClick={() => handleToggleDownloader(dl.id)}
                      aria-expanded={isExpanded}
                      title={`${dl.name} (${dl.address}) · 点击${isExpanded ? "收起" : "展开"}目录`}
                      className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition cursor-pointer ${
                        isExpanded
                          ? "border-b border-slate-200/80 bg-slate-100/90 text-slate-900"
                          : "bg-slate-50/90 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-xs font-semibold">
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        )}
                        <Server className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                        <span className="truncate">{dl.name}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200/80">
                          {dl.directories.length > 0 ? `${dl.directories.length} 个目录` : "默认目录"}
                        </span>
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="divide-y divide-slate-100 bg-white">
                        {/* 默认目录 */}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDirectPush(dl, undefined, defaultKey)}
                          className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition hover:bg-blue-50/80 disabled:opacity-60 cursor-pointer"
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5 text-slate-700">
                            <Folder className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <span className="truncate">默认目录</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1">
                            {defaultTag && (
                              <span className="inline-flex max-w-[80px] items-center gap-0.5 truncate rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                <Tag className="h-2.5 w-2.5 shrink-0" />
                                <span className="truncate">{defaultTag}</span>
                              </span>
                            )}
                            {pushingTargetId === defaultKey && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />}
                          </span>
                        </button>

                        {/* 预设目录列表 */}
                        {dl.directories.map((dir) => {
                          const dirKey = `dir:${dl.id}:${dir.id}`;
                          const primaryLabel =
                            dir.name?.trim() || dir.path?.trim() || dir.category?.trim() || "未命名目录";
                          const subPath =
                            dir.name?.trim() && dir.path?.trim() && dir.name.trim() !== dir.path.trim()
                              ? dir.path.trim()
                              : "";
                          const effTag = resolveEffectiveTag(dl, dir);
                          const effCat = dir.category?.trim() || "";
                          return (
                            <button
                              key={dir.id}
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDirectPush(dl, dir, dirKey)}
                              className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition hover:bg-blue-50/80 disabled:opacity-60 cursor-pointer"
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-1.5">
                                <Folder className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-500" />
                                <div className="min-w-0 flex-1">
                                  <div className="truncate font-medium text-slate-800">{primaryLabel}</div>
                                  {subPath && (
                                    <div className="truncate font-mono text-[10px] text-slate-400" title={subPath}>
                                      {subPath}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <span className="flex shrink-0 items-center gap-1">
                                {effTag && (
                                  <span
                                    className="inline-flex max-w-[72px] items-center gap-0.5 truncate rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700"
                                    title={`标签: ${effTag}`}
                                  >
                                    <Tag className="h-2.5 w-2.5 shrink-0" />
                                    <span className="truncate">{effTag}</span>
                                  </span>
                                )}
                                {effCat && (
                                  <span
                                    className="max-w-[64px] truncate rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700"
                                    title={`分类: ${effCat}`}
                                  >
                                    {effCat}
                                  </span>
                                )}
                                {pushingTargetId === dirKey && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-2.5 py-1.5">
          <button
            type="button"
            disabled={isBusy || copying}
            onClick={handleCopyLink}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
          >
            {copying ? <Loader2 className="h-3 w-3 animate-spin" /> : <Copy className="h-3 w-3" />}
            复制链接
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              const t = target.torrent;
              const k = target.key;
              onClose();
              onOpenAdvanced(t, k);
            }}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-blue-600 hover:bg-blue-50 disabled:opacity-40 cursor-pointer"
          >
            <SlidersHorizontal className="h-3 w-3" />
            高级选项…
          </button>
        </div>
      </div>
    </>
  );
};
