import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, Copy, FlaskConical, Menu, RefreshCw, ScrollText, Trash2 } from "lucide-react";
import { sendRuntimeMessage, type DiagnosticsInfo } from "@/messages.ts";
import {
  appendLogDirect,
  clearLogs,
  formatLogsForCopy,
  loadLogs,
  subscribeLogs,
  type LogEntry,
} from "~/shared/logger.ts";

interface LogsTabProps {
  onToast: (msg: string, type?: "success" | "error" | "info") => void;
}

const SOURCE_LABEL: Record<LogEntry["source"], string> = {
  contextMenu: "右键推送",
  pushModal: "推送弹窗",
  advancedList: "高级列表",
  offscreen: "下载解析",
  qb: "QB接口",
  system: "系统",
};

function formatTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}`;
}

export const LogsTab: React.FC<LogsTabProps> = ({ onToast }) => {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [diag, setDiag] = useState<DiagnosticsInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [nextLogs, nextDiag] = await Promise.all([
        loadLogs(),
        sendRuntimeMessage("getDiagnostics", undefined).catch(() => null),
      ]);
      setLogs(nextLogs);
      if (nextDiag) setDiag(nextDiag);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const unsub = subscribeLogs((nextLogs) => {
      setLogs(nextLogs);
    });
    return () => unsub();
  }, [refresh]);

  const handleRebuildMenus = async () => {
    setRebuilding(true);
    try {
      await sendRuntimeMessage("rebuildContextMenus", undefined);
      await refresh();
      onToast("已触发重建右键菜单", "success");
    } catch (err) {
      onToast(`重建失败：${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setRebuilding(false);
    }
  };

  const handleWriteTestLog = async () => {
    await appendLogDirect({
      level: "info",
      source: "system",
      message: "手动测试日志写入正常",
      detail: {
        uiBuildTag: __BUILD_TAG__,
        bgBuildTag: diag?.buildTag ?? "unknown",
        lastMenuCount: diag?.lastMenuCount ?? null,
      },
    });
    onToast("已写入测试日志", "success");
  };

  const handleCopyAll = async () => {
    if (logs.length === 0) return;
    try {
      const header = diag
        ? `# PT-QB Diagnostics: version=${diag.version} build=${diag.buildTag} qbs=${diag.enabledDownloaderCount}/${diag.downloaderCount} menus=${diag.lastMenuCount} showMenu=${diag.showContextMenu} offscreen=${diag.hasOffscreen}\n`
        : `# PT-QB Diagnostics: uiBuild=${__BUILD_TAG__}\n`;
      await navigator.clipboard.writeText(header + formatLogsForCopy(logs));
      onToast(`已复制 ${logs.length} 条脱敏诊断日志`, "success");
    } catch {
      onToast("复制失败，请手动选中复制", "error");
    }
  };

  const handleClear = async () => {
    await clearLogs();
    setLogs([]);
    onToast("已清空日志", "info");
  };

  return (
    <div className="space-y-3">
      {/* Live Diagnostics Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            构建：<strong className="font-mono text-slate-900">{diag?.buildTag ?? __BUILD_TAG__}</strong>
          </span>
          <span>
            启用 QB：<strong className="text-slate-900">{diag ? `${diag.enabledDownloaderCount}/${diag.downloaderCount}` : "-"}</strong>
          </span>
          <span>
            右键菜单项：
            <strong className={diag && diag.lastMenuCount === 0 ? "text-amber-700" : "text-slate-900"}>
              {diag
                ? !diag.showContextMenu
                  ? "已关闭"
                  : diag.lastMenuCount === null
                    ? "已就绪"
                    : diag.lastMenuCount
                : "-"}
            </strong>
          </span>
          <span>
            Offscreen：<strong className="text-slate-900">{diag ? (diag.hasOffscreen ? "运行中" : "待唤醒") : "-"}</strong>
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={rebuilding}
            onClick={handleRebuildMenus}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
          >
            <Menu className="h-3 w-3" />
            {rebuilding ? "重建中..." : "重建右键菜单"}
          </button>
          <button
            type="button"
            onClick={handleWriteTestLog}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <FlaskConical className="h-3 w-3" />
            写入测试日志
          </button>
        </div>
      </div>

      {diag && diag.lastMenuErrors.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div className="break-all">
            右键菜单注册警告：{diag.lastMenuErrors.join("；")}
          </div>
        </div>
      )}

      {loadError && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div className="break-all">读取日志失败：{loadError}</div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-800">诊断日志（最近 {logs.length} 条 · 实时更新）</h2>
          <p className="text-xs text-slate-500">
            记录右键菜单点击、单种/批量推送、详情页回退与 QB 提交详情（敏感 Token/passkey/downhash 已自动脱敏）。
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={refresh}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            刷新
          </button>
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={handleCopyAll}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" />
            复制全部
          </button>
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={handleClear}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            清空
          </button>
        </div>
      </div>

      {logs.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white py-10 text-center">
          <ScrollText className="mb-2 h-7 w-7 text-slate-300" />
          <p className="text-xs text-slate-500">暂无日志，在 PT 站右键推送、高级列表推送或点击「重建右键菜单」后会实时显示</p>
        </div>
      ) : (
        <div className="space-y-2">
          {logs.map((item) => (
            <div
              key={item.id}
              className={`rounded-xl border bg-white p-2.5 text-xs ${
                item.level === "error"
                  ? "border-red-200 bg-red-50/30"
                  : item.level === "warn"
                    ? "border-amber-200 bg-amber-50/30"
                    : "border-slate-200"
              }`}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                    item.level === "error"
                      ? "bg-red-100 text-red-700"
                      : item.level === "warn"
                        ? "bg-amber-100 text-amber-700"
                        : "bg-blue-100 text-blue-700"
                  }`}
                >
                  {item.level}
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                  {SOURCE_LABEL[item.source] ?? item.source}
                </span>
                <span className="font-mono text-[10px] text-slate-400">{formatTime(item.time)}</span>
                <span className="font-medium text-slate-800 break-all">{item.message}</span>
              </div>
              {item.detail && (
                <pre className="mt-1.5 max-h-40 overflow-auto rounded-lg bg-slate-900 p-2 font-mono text-[10px] leading-relaxed text-slate-100">
                  {JSON.stringify(item.detail, null, 2)}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
