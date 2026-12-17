import React, { useCallback, useEffect, useState } from "react";
import { Copy, RefreshCw, ScrollText, Trash2 } from "lucide-react";
import { clearLogs, formatLogsForCopy, loadLogs, type LogEntry } from "~/shared/logger.ts";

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
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setLogs(await loadLogs());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleCopyAll = async () => {
    if (logs.length === 0) return;
    try {
      await navigator.clipboard.writeText(formatLogsForCopy(logs));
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-800">诊断日志（最近 {logs.length} 条）</h2>
          <p className="text-xs text-slate-500">
            记录右键推送、站点链接解析、详情页回退与 QB 提交详情（敏感 Token/passkey/downhash 已自动脱敏）。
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
          <p className="text-xs text-slate-500">暂无日志，在 PT 站右键推送或站内推送后会在此显示完整过程</p>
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
