import React, { useRef } from "react";
import { Download, RotateCcw, Sliders, Upload } from "lucide-react";
import { mergeWithDefaultSettings } from "~/shared/storage.ts";
import type { ExtensionSettings, UIPreferences } from "~/shared/types.ts";

interface GeneralTabProps {
  settings: ExtensionSettings;
  onUpdateUI: (patch: Partial<UIPreferences>) => Promise<void>;
  onImportSettings: (next: ExtensionSettings) => Promise<void>;
  onToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export const GeneralTab: React.FC<GeneralTabProps> = ({
  settings,
  onUpdateUI,
  onImportSettings,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `pt-qb-push-config-${dateStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast("配置已导出为 JSON 文件", "success");
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.downloaders)) {
        throw new Error("无效的配置文件格式");
      }
      const merged = mergeWithDefaultSettings(parsed);
      await onImportSettings(merged);
      onToast(`配置导入成功（共 ${merged.downloaders.length} 个 QB 下载器）`, "success");
    } catch (err) {
      onToast(`导入失败：${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="flex items-center gap-1.5">
          <Sliders className="h-4 w-4 text-blue-600" />
          <h3 className="text-xs font-semibold text-slate-800">交互偏好设置</h3>
        </div>

        <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-slate-800">启用右键推送菜单</div>
            <div className="text-[11px] text-slate-500">在 PT 站种子链接上右键直接选择 QB 下载器及目录推送</div>
          </div>
          <input
            type="checkbox"
            checked={settings.ui.showContextMenu}
            onChange={(e) => onUpdateUI({ showContextMenu: e.target.checked })}
            className="h-4 w-4 accent-blue-600 cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-3 border-t border-slate-100 py-1 pt-2.5 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-slate-800">在种子列表页显示快捷操作按钮</div>
            <div className="text-[11px] text-slate-500">
              在 PT 站种子列表每行标题前添加勾选框、快捷推送与复制剧名按钮，支持一键选目录推送、提取复制剧名和吸底批量推送
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.ui.enableListEnhancement}
            onChange={(e) => onUpdateUI({ enableListEnhancement: e.target.checked })}
            className="h-4 w-4 accent-blue-600 cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-3 border-t border-slate-100 py-1 pt-2.5 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-slate-800">打开 PT 站时默认展开右侧悬浮菜单</div>
            <div className="text-[11px] text-slate-500">关闭时仅显示悬浮图标，点击后再展开操作按钮</div>
          </div>
          <input
            type="checkbox"
            checked={settings.ui.defaultOpenMenu}
            onChange={(e) => onUpdateUI({ defaultOpenMenu: e.target.checked })}
            className="h-4 w-4 accent-blue-600 cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-3 border-t border-slate-100 py-1 pt-2.5 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-slate-800">支持拖拽种子链接到悬浮球推送</div>
            <div className="text-[11px] text-slate-500">在 PT 站中直接将任意下载链接拖到悬浮球上松手即可弹出推送窗口</div>
          </div>
          <input
            type="checkbox"
            checked={settings.ui.enableDragDrop}
            onChange={(e) => onUpdateUI({ enableDragDrop: e.target.checked })}
            className="h-4 w-4 accent-blue-600 cursor-pointer"
          />
        </label>

        <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2.5">
          <div>
            <div className="text-xs font-medium text-slate-800">重置悬浮球位置</div>
            <div className="text-[11px] text-slate-500">如果悬浮球被拖到屏幕边缘不易找到，可恢复默认右下角位置</div>
          </div>
          <button
            type="button"
            onClick={async () => {
              await onUpdateUI({ floatingPosition: undefined });
              onToast("已重置悬浮球默认位置", "info");
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重置位置
          </button>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
        <div>
          <h3 className="text-xs font-semibold text-slate-800">配置备份与迁移（JSON）</h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            包含所有 QB 下载器、目录与标签、特殊站点 Token 及自定义域名映射。请注意妥善保管导出文件。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-900 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            导出配置 JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            导入配置 JSON
          </button>
          <input ref={fileInputRef} type="file" accept="application/json,.json" onChange={handleImportFile} className="hidden" />
        </div>
      </section>
    </div>
  );
};
