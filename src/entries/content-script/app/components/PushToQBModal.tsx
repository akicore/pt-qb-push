import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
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
import type { MatchedSiteInfo, QBDirectory, QBDownloader } from "~/shared/types.ts";

interface PushToQBModalProps {
  open: boolean;
  torrents: Partial<ITorrent>[];
  downloaders: QBDownloader[];
  siteMatch: MatchedSiteInfo;
  onClose: () => void;
  onNotify: (msg: string, type?: "success" | "error" | "warning" | "info") => void;
}

export const PushToQBModal: React.FC<PushToQBModalProps> = ({
  open,
  torrents,
  downloaders,
  siteMatch,
  onClose,
  onNotify,
}) => {
  const [sendingKey, setSendingKey] = useState<string | null>(null);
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

  if (!open) return null;

  const handlePush = async (dl: QBDownloader, dir?: QBDirectory) => {
    const key = `${dl.id}:${dir?.id ?? "default"}`;
    setSendingKey(key);
    setResultError(null);

    const addAtPaused =
      forcePause === "paused" ? true : forcePause === "start" ? false : !dl.autoStart;

    const finalTag = overrideTag.trim() || dir?.tag?.trim() || "";
    const finalCategory = overrideCategory.trim() || dir?.category?.trim() || "";
    const finalPath = dir?.path?.trim() || "";

    try {
      if (torrents.length === 1) {
        const res = await sendRuntimeMessage("pushTorrent", {
          torrent: torrents[0],
          downloaderId: dl.id,
          directoryId: dir?.id,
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
          const dirLabel = dir?.name || dir?.path || dir?.category || "默认目录";
          onNotify(
            `推送成功：${dl.name} → ${dirLabel}${finalTag ? ` [标签: ${finalTag}]` : ""}`,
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
            downloaderId: dl.id,
            directoryId: dir?.id,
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
          onNotify(`批量推送成功：共 ${res.successCount} 个种子已添加到 ${dl.name}`, "success");
          onClose();
        } else if (res.successCount > 0) {
          onNotify(
            `推送部分完成：成功 ${res.successCount} 个，失败 ${res.failedCount} 个`,
            "warning",
          );
          setResultError({ message: res.errors.join("；") });
        } else {
          setResultError({ message: res.errors.join("；") || "批量推送失败" });
        }
      }
    } catch (err) {
      setResultError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setSendingKey(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[2147483646] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !sendingKey) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
          <div className="flex items-center gap-2">
            <Send className="h-4 w-4 text-blue-400" />
            <h2 className="text-sm font-semibold">
              推送到 QB 下载器（共 {torrents.length} 个种子）
            </h2>
          </div>
          <button
            type="button"
            disabled={!!sendingKey}
            onClick={onClose}
            className="rounded-lg p-1 text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {torrents.length === 1 && torrents[0]?.title && (
            <div className="truncate rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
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

          {enabledDownloaders.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 py-8 text-center">
              <Server className="mb-2 h-8 w-8 text-slate-400" />
              <p className="text-sm font-medium text-slate-700">暂无可用的 QB 下载器</p>
              <p className="mt-1 text-xs text-slate-500">请先在插件配置中添加并启用至少一个 qBittorrent</p>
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
              {enabledDownloaders.map((dl) => (
                <div key={dl.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Server className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                      <span className="truncate text-xs font-semibold text-slate-800">{dl.name}</span>
                      <span className="truncate text-[11px] text-slate-400">{dl.address}</span>
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-400">点击目录立即推送</span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {/* Default directory option */}
                    <button
                      type="button"
                      disabled={!!sendingKey}
                      onClick={() => handlePush(dl, undefined)}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-blue-50/70 disabled:opacity-50 cursor-pointer"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Folder className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="text-xs font-medium text-slate-700">默认目录（使用 QB 默认路径）</span>
                      </div>
                      {sendingKey === `${dl.id}:default` ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />
                      ) : (
                        <span className="shrink-0 rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                          推送
                        </span>
                      )}
                    </button>

                    {/* Configured directories */}
                    {dl.directories.map((dir) => {
                      const isSendingThis = sendingKey === `${dl.id}:${dir.id}`;
                      return (
                        <button
                          key={dir.id}
                          type="button"
                          disabled={!!sendingKey}
                          onClick={() => handlePush(dl, dir)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition hover:bg-blue-50/70 disabled:opacity-50 cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Folder className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                              <span className="text-xs font-semibold text-slate-800">
                                {dir.name?.trim() || dir.path || dir.category || "未命名目录"}
                              </span>
                              {dir.tag?.trim() && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-medium text-blue-700">
                                  <Tag className="h-2.5 w-2.5" />
                                  {dir.tag.trim()}
                                </span>
                              )}
                              {dir.category?.trim() && (
                                <span className="inline-flex items-center rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                                  分类: {dir.category.trim()}
                                </span>
                              )}
                            </div>
                            {dir.path?.trim() && (
                              <div className="mt-0.5 truncate pl-5 font-mono text-[11px] text-slate-500">
                                {dir.path.trim()}
                              </div>
                            )}
                          </div>
                          {isSendingThis ? (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-slate-300" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Optional temporary override panel */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70">
            <button
              type="button"
              onClick={() => setShowOverrides((v) => !v)}
              className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100/80 cursor-pointer"
            >
              <span>本次推送临时选项（可选覆盖标签 / 暂停 / 跳校验）</span>
              {showOverrides ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            {showOverrides && (
              <div className="space-y-2.5 border-t border-slate-200 bg-white p-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">临时覆盖 QB 标签（留空则用目录预设）</label>
                    <input
                      type="text"
                      value={overrideTag}
                      onChange={(e) => setOverrideTag(e.target.value)}
                      placeholder="例如：辅种, cineflow"
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">临时覆盖 QB 分类（留空则用目录预设）</label>
                    <input
                      type="text"
                      value={overrideCategory}
                      onChange={(e) => setOverrideCategory(e.target.value)}
                      placeholder="留空不覆盖"
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1 text-slate-700">
                  <label className="inline-flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">启动方式：</span>
                    <select
                      value={forcePause}
                      onChange={(e) => setForcePause(e.target.value as any)}
                      className="rounded border border-slate-200 bg-white px-2 py-0.5 text-xs"
                    >
                      <option value="default">跟随 QB 默认设置</option>
                      <option value="start">立即开始下载</option>
                      <option value="paused">暂停状态添加</option>
                    </select>
                  </label>

                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipChecking}
                      onChange={(e) => setSkipChecking(e.target.checked)}
                      className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                    />
                    <span>跳过哈希校验</span>
                  </label>

                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sequentialDownload}
                      onChange={(e) => setSequentialDownload(e.target.checked)}
                      className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                    />
                    <span>顺序下载</span>
                  </label>

                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={firstLastPiecePrio}
                      onChange={(e) => setFirstLastPiecePrio(e.target.checked)}
                      className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                    />
                    <span>优先下载首尾块</span>
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
