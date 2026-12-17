import React, { useState } from "react";
import { nanoid } from "nanoid";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FolderPlus,
  ListPlus,
  Loader2,
  PlugZap,
  Plus,
  RefreshCw,
  Server,
  Tag,
  Trash2,
  XCircle,
} from "lucide-react";
import { sendRuntimeMessage } from "@/messages.ts";
import { parseBatchDirectories } from "~/shared/qbHelper.ts";
import type { QBDirectory, QBDownloader, TestQBResult } from "~/shared/types.ts";

interface DownloadersTabProps {
  downloaders: QBDownloader[];
  compact: boolean;
  onChange: (next: QBDownloader[]) => Promise<void>;
  onToast: (msg: string, type?: "success" | "error" | "info") => void;
}

function createEmptyDirectory(): QBDirectory {
  return {
    id: nanoid(8),
    name: "",
    path: "",
    tag: "",
    category: "",
  };
}

function createEmptyDownloader(sortIndex: number): QBDownloader {
  return {
    id: nanoid(8),
    name: `qBittorrent ${sortIndex + 1}`,
    address: "http://127.0.0.1:8080",
    token: "",
    defaultTag: "",
    enabled: true,
    bypassCSRF: true,
    autoStart: true,
    directories: [],
    sortIndex,
  };
}

export const DownloadersTab: React.FC<DownloadersTabProps> = ({ downloaders, compact, onChange, onToast }) => {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    if (downloaders.length === 1) init[downloaders[0].id] = true;
    return init;
  });
  const [showTokens, setShowTokens] = useState<Record<string, boolean>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestQBResult>>({});
  const [fetchingMetaId, setFetchingMetaId] = useState<string | null>(null);
  const [remoteMeta, setRemoteMeta] = useState<Record<string, { tags: string[]; categories: string[] }>>({});
  const [batchOpenId, setBatchOpenId] = useState<string | null>(null);
  const [batchText, setBatchText] = useState("");

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleAddDownloader = async () => {
    const item = createEmptyDownloader(downloaders.length);
    const next = [...downloaders, item];
    setExpandedIds((prev) => ({ ...prev, [item.id]: true }));
    await onChange(next);
    onToast("已新增 QB 下载器，请填写地址与 API Token", "info");
  };

  const updateDownloader = async (id: string, patch: Partial<QBDownloader>) => {
    const next = downloaders.map((d) => (d.id === id ? { ...d, ...patch } : d));
    await onChange(next);
  };

  const handleDeleteDownloader = async (dl: QBDownloader) => {
    if (!window.confirm(`确定删除下载器「${dl.name}」吗？`)) return;
    const next = downloaders.filter((d) => d.id !== dl.id).map((d, idx) => ({ ...d, sortIndex: idx }));
    await onChange(next);
    onToast(`已删除「${dl.name}」`, "info");
  };

  const moveDownloader = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= downloaders.length) return;
    const copy = [...downloaders];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    await onChange(copy.map((d, idx) => ({ ...d, sortIndex: idx })));
  };

  const handleTest = async (dl: QBDownloader) => {
    setTestingId(dl.id);
    try {
      const res = await sendRuntimeMessage("testQBConnection", {
        downloader: { address: dl.address, token: dl.token, bypassCSRF: dl.bypassCSRF },
      });
      setTestResults((prev) => ({ ...prev, [dl.id]: res }));
      onToast(res.message || (res.success ? "连接成功" : "连接失败"), res.success ? "success" : "error");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestResults((prev) => ({ ...prev, [dl.id]: { success: false, message: msg } }));
      onToast(msg, "error");
    } finally {
      setTestingId(null);
    }
  };

  const handleFetchMeta = async (dl: QBDownloader) => {
    setFetchingMetaId(dl.id);
    try {
      const res = await sendRuntimeMessage("fetchQBExistingTags", {
        downloader: { address: dl.address, token: dl.token, bypassCSRF: dl.bypassCSRF },
      });
      if (res.success) {
        setRemoteMeta((prev) => ({ ...prev, [dl.id]: { tags: res.tags, categories: res.categories } }));
        onToast(`读取成功：${res.tags.length} 个标签，${res.categories.length} 个分类`, "success");
      } else {
        onToast(res.message || "读取失败", "error");
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setFetchingMetaId(null);
    }
  };

  const handleAddDirectory = async (dl: QBDownloader) => {
    await updateDownloader(dl.id, {
      directories: [...dl.directories, createEmptyDirectory()],
    });
  };

  const handleUpdateDirectory = async (dl: QBDownloader, dirId: string, patch: Partial<QBDirectory>) => {
    await updateDownloader(dl.id, {
      directories: dl.directories.map((dir) => (dir.id === dirId ? { ...dir, ...patch } : dir)),
    });
  };

  const handleRemoveDirectory = async (dl: QBDownloader, dirId: string) => {
    await updateDownloader(dl.id, {
      directories: dl.directories.filter((dir) => dir.id !== dirId),
    });
  };

  const handleMoveDirectory = async (dl: QBDownloader, idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= dl.directories.length) return;
    const copy = [...dl.directories];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    await updateDownloader(dl.id, { directories: copy });
  };

  const handleOpenBatchImport = (dlId: string) => {
    if (batchOpenId === dlId) {
      setBatchOpenId(null);
      setBatchText("");
    } else {
      setBatchOpenId(dlId);
      setBatchText("");
    }
  };

  const handleConfirmBatchImport = async (dl: QBDownloader) => {
    const parsed = parseBatchDirectories(batchText, dl.directories);
    if (parsed.totalValidLines === 0) {
      onToast("请输入至少一条有效路径（一行一条）", "error");
      return;
    }
    if (parsed.items.length === 0) {
      onToast(`所输入路径均已存在（跳过 ${parsed.skippedDuplicates} 条重复）`, "info");
      return;
    }
    // 清理未填写的空白占位行后再追加，避免列表留空行
    const cleanedExisting = dl.directories.filter((d) => d.path.trim() || d.name.trim() || d.tag.trim() || d.category.trim());
    await updateDownloader(dl.id, {
      directories: [...cleanedExisting, ...parsed.items],
    });
    setBatchOpenId(null);
    setBatchText("");
    const dupNote = parsed.skippedDuplicates > 0 ? `，跳过 ${parsed.skippedDuplicates} 条重复` : "";
    onToast(`批量导入成功：新增 ${parsed.items.length} 个目录${dupNote}`, "success");
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-800">qBittorrent 下载器列表</h2>
          <p className="text-xs text-slate-500">
            使用 qBittorrent v5.2+ API Token 授权（无需账号密码），每个目录可独立绑定自定义标签与可选分类。
          </p>
        </div>
        <button
          type="button"
          onClick={handleAddDownloader}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-blue-700 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          添加 QB
        </button>
      </div>

      {downloaders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-blue-600">
            <Server className="h-5 w-5" />
          </div>
          <p className="text-sm font-medium text-slate-700">尚未添加任何 qBittorrent 下载器</p>
          <p className="mt-1 max-w-sm text-xs text-slate-500">
            添加一个或多个 QB 下载器并配置下载目录与标签后，即可在 PT 站点右键或右侧悬浮菜单中一键推种。
          </p>
          <button
            type="button"
            onClick={handleAddDownloader}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            立即添加第一个 QB
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {downloaders.map((dl, index) => {
            const expanded = !!expandedIds[dl.id];
            const testRes = testResults[dl.id];
            const meta = remoteMeta[dl.id];
            const tagsListId = `qb-tags-${dl.id}`;
            const catsListId = `qb-cats-${dl.id}`;

            return (
              <div
                key={dl.id}
                className={`overflow-hidden rounded-xl border bg-white shadow-2xs transition ${
                  dl.enabled ? "border-slate-200" : "border-slate-200/70 opacity-75"
                }`}
              >
                {/* Header Row */}
                <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleExpand(dl.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                  >
                    {expanded ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-800">{dl.name || "未命名 QB"}</span>
                        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {dl.directories.length} 个目录
                        </span>
                        {dl.defaultTag?.trim() && (
                          <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                            默认标签: {dl.defaultTag.trim()}
                          </span>
                        )}
                        {!dl.enabled && (
                          <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                            已停用
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-slate-500">{dl.address || "未填写地址"}</p>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleTest(dl)}
                      disabled={testingId === dl.id}
                      title="测试连接"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                    >
                      {testingId === dl.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                      ) : (
                        <PlugZap className="h-3.5 w-3.5 text-blue-600" />
                      )}
                      {!compact && <span>测试</span>}
                    </button>

                    <label className="inline-flex items-center px-1 cursor-pointer" title={dl.enabled ? "已启用" : "已停用"}>
                      <input
                        type="checkbox"
                        checked={dl.enabled}
                        onChange={(e) => updateDownloader(dl.id, { enabled: e.target.checked })}
                        className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => moveDownloader(index, -1)}
                      disabled={index === 0}
                      title="上移"
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveDownloader(index, 1)}
                      disabled={index === downloaders.length - 1}
                      title="下移"
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteDownloader(dl)}
                      title="删除下载器"
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Test Status Banner */}
                {testRes && (
                  <div
                    className={`flex items-center gap-1.5 border-t px-3 py-1.5 text-xs ${
                      testRes.success
                        ? "border-emerald-100 bg-emerald-50/70 text-emerald-700"
                        : "border-red-100 bg-red-50/70 text-red-700"
                    }`}
                  >
                    {testRes.success ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">{testRes.message}</span>
                  </div>
                )}

                {/* Expanded Body */}
                {expanded && (
                  <div className="space-y-3 border-t border-slate-100 bg-slate-50/60 p-3">
                    <div className={`grid gap-2.5 ${compact ? "grid-cols-1" : "grid-cols-2"}`}>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600">名称</label>
                        <input
                          type="text"
                          value={dl.name}
                          onChange={(e) => updateDownloader(dl.id, { name: e.target.value })}
                          placeholder="例如：主力 NAS"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600">WebUI 地址</label>
                        <input
                          type="text"
                          value={dl.address}
                          onChange={(e) => updateDownloader(dl.id, { address: e.target.value })}
                          placeholder="http://192.168.1.10:8080"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                        />
                      </div>
                    </div>

                    <div className={`grid gap-2.5 ${compact ? "grid-cols-1" : "grid-cols-2"}`}>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600">
                          API Token（qBittorrent v5.2+ Bearer Token）
                        </label>
                        <div className="relative">
                          <input
                            type={showTokens[dl.id] ? "text" : "password"}
                            value={dl.token}
                            onChange={(e) => updateDownloader(dl.id, { token: e.target.value })}
                            placeholder="粘贴 qbt_... API 密钥（无需账号密码）"
                            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-8 pl-2.5 font-mono text-xs text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                          />
                          <button
                            type="button"
                            onClick={() => setShowTokens((prev) => ({ ...prev, [dl.id]: !prev[dl.id] }))}
                            className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            title={showTokens[dl.id] ? "隐藏 Token" : "显示 Token"}
                          >
                            {showTokens[dl.id] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600">
                          默认 QB 标签（所有目录生效，单目录可覆盖）
                        </label>
                        <input
                          type="text"
                          list={meta ? tagsListId : undefined}
                          value={dl.defaultTag ?? ""}
                          onChange={(e) => updateDownloader(dl.id, { defaultTag: e.target.value })}
                          placeholder="如：cineflow（多个用逗号分隔，留空则不设默认）"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 pt-0.5 text-xs text-slate-600">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dl.bypassCSRF}
                          onChange={(e) => updateDownloader(dl.id, { bypassCSRF: e.target.checked })}
                          className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                        />
                        <span>绕过 CSRF 保护（推荐）</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dl.autoStart}
                          onChange={(e) => updateDownloader(dl.id, { autoStart: e.target.checked })}
                          className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                        />
                        <span>添加后自动开始下载</span>
                      </label>
                    </div>

                    {/* Directories Section */}
                    <div className="space-y-2 border-t border-slate-200/80 pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                          <Tag className="h-3.5 w-3.5 text-blue-600" />
                          <span>下载目录与自定义标签</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleFetchMeta(dl)}
                            disabled={fetchingMetaId === dl.id || !dl.address || !dl.token}
                            title="从 QB 读取已有标签与分类作为输入候选"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                          >
                            <RefreshCw className={`h-3 w-3 ${fetchingMetaId === dl.id ? "animate-spin" : ""}`} />
                            读取 QB 标签
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenBatchImport(dl.id)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
                              batchOpenId === dl.id
                                ? "border-blue-600 bg-blue-50 text-blue-700"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                            }`}
                          >
                            <ListPlus className="h-3 w-3" />
                            批量导入
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAddDirectory(dl)}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-white hover:bg-slate-900 cursor-pointer"
                          >
                            <FolderPlus className="h-3 w-3" />
                            新增目录
                          </button>
                        </div>
                      </div>

                      {batchOpenId === dl.id && (() => {
                        const preview = parseBatchDirectories(batchText, dl.directories);
                        return (
                          <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-2.5">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-blue-800">批量导入目录（一行一条路径）</span>
                              <span className="text-slate-500">
                                可选附加：<code className="rounded bg-white px-1">路径 | 别名 | 单独标签 | 分类</code>
                              </span>
                            </div>
                            <textarea
                              rows={5}
                              value={batchText}
                              onChange={(e) => setBatchText(e.target.value)}
                              placeholder={
                                "/downloads/movies\n/downloads/tv\n/downloads/anime | 动漫 | bangumi\n/downloads/music | 无损音乐 | music | audio"
                              }
                              className="w-full rounded-md border border-slate-200 bg-white p-2 font-mono text-xs text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                            />
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] text-slate-500">
                                {preview.totalValidLines === 0
                                  ? dl.defaultTag?.trim()
                                    ? `未单独写标签的路径将自动使用默认标签「${dl.defaultTag.trim()}」`
                                    : "粘贴多行目录路径后点击导入，自动跳过重复路径"
                                  : `识别 ${preview.totalValidLines} 条，将新增 ${preview.items.length} 个目录${
                                      preview.skippedDuplicates > 0 ? `（跳过 ${preview.skippedDuplicates} 条重复）` : ""
                                    }`}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBatchOpenId(null);
                                    setBatchText("");
                                  }}
                                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                                >
                                  取消
                                </button>
                                <button
                                  type="button"
                                  disabled={preview.items.length === 0}
                                  onClick={() => handleConfirmBatchImport(dl)}
                                  className="rounded-md bg-blue-600 px-3 py-1 text-[11px] font-medium text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer"
                                >
                                  导入 ({preview.items.length})
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {meta && (meta.tags.length > 0 || meta.categories.length > 0) && (
                        <div className="rounded-lg border border-blue-100 bg-blue-50/50 px-2.5 py-1.5 text-[11px] text-slate-600">
                          {meta.tags.length > 0 && (
                            <div className="truncate">
                              <span className="font-medium text-blue-700">QB 已有标签：</span>
                              {meta.tags.join(", ")}
                            </div>
                          )}
                          {meta.categories.length > 0 && (
                            <div className="truncate">
                              <span className="font-medium text-blue-700">QB 已有分类：</span>
                              {meta.categories.join(", ")}
                            </div>
                          )}
                          <datalist id={tagsListId}>
                            {meta.tags.map((t) => (
                              <option key={t} value={t} />
                            ))}
                          </datalist>
                          <datalist id={catsListId}>
                            {meta.categories.map((c) => (
                              <option key={c} value={c} />
                            ))}
                          </datalist>
                        </div>
                      )}

                      {dl.directories.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-slate-200 bg-white py-3 text-center text-xs text-slate-400">
                          暂无目录（推送时将使用 QB 默认路径）
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {dl.directories.map((dir, dirIdx) => (
                            <div
                              key={dir.id}
                              className="rounded-lg border border-slate-200 bg-white p-2.5 shadow-2xs"
                            >
                              <div className={`grid gap-2 ${compact ? "grid-cols-2" : "grid-cols-12"}`}>
                                <div className={compact ? "col-span-1" : "col-span-2"}>
                                  <label className="mb-0.5 block text-[11px] text-slate-500">显示别名（可选）</label>
                                  <input
                                    type="text"
                                    value={dir.name}
                                    onChange={(e) => handleUpdateDirectory(dl, dir.id, { name: e.target.value })}
                                    placeholder="如：电影-4K"
                                    className="w-full rounded border border-slate-200 px-2 py-1 text-xs outline-none focus:border-blue-500"
                                  />
                                </div>
                                <div className={compact ? "col-span-1" : "col-span-4"}>
                                  <label className="mb-0.5 block text-[11px] text-slate-500">下载目录路径</label>
                                  <input
                                    type="text"
                                    value={dir.path}
                                    onChange={(e) => handleUpdateDirectory(dl, dir.id, { path: e.target.value })}
                                    placeholder="/downloads/movies"
                                    className="w-full rounded border border-slate-200 px-2 py-1 font-mono text-xs outline-none focus:border-blue-500"
                                  />
                                </div>
                                <div className={compact ? "col-span-1" : "col-span-3"}>
                                  <label className="mb-0.5 block text-[11px] text-slate-500">单独标签（可选，覆盖默认）</label>
                                  <input
                                    type="text"
                                    list={meta ? tagsListId : undefined}
                                    value={dir.tag}
                                    onChange={(e) => handleUpdateDirectory(dl, dir.id, { tag: e.target.value })}
                                    placeholder={dl.defaultTag?.trim() ? `留空沿用: ${dl.defaultTag.trim()}` : "如：cineflow"}
                                    className="w-full rounded border border-slate-200 px-2 py-1 text-xs outline-none focus:border-blue-500"
                                  />
                                </div>
                                <div className={compact ? "col-span-1" : "col-span-2"}>
                                  <label className="mb-0.5 block text-[11px] text-slate-500">QB 分类（可选）</label>
                                  <input
                                    type="text"
                                    list={meta ? catsListId : undefined}
                                    value={dir.category}
                                    onChange={(e) => handleUpdateDirectory(dl, dir.id, { category: e.target.value })}
                                    placeholder="留空不传"
                                    className="w-full rounded border border-slate-200 px-2 py-1 text-xs outline-none focus:border-blue-500"
                                  />
                                </div>
                                <div
                                  className={
                                    compact
                                      ? "col-span-2 flex items-center justify-end gap-1 pt-0.5"
                                      : "col-span-1 flex items-end justify-end gap-0.5 pb-0.5"
                                  }
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleMoveDirectory(dl, dirIdx, -1)}
                                    disabled={dirIdx === 0}
                                    title="上移目录"
                                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleMoveDirectory(dl, dirIdx, 1)}
                                    disabled={dirIdx === dl.directories.length - 1}
                                    title="下移目录"
                                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveDirectory(dl, dir.id)}
                                    title="删除目录"
                                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
