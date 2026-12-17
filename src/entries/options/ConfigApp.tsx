import React, { useCallback, useEffect, useState } from "react";
import { ExternalLink, Globe, ScrollText, Server, Sliders } from "lucide-react";
import { sendRuntimeMessage } from "@/messages.ts";
import { loadSettings, saveSettings, subscribeSettings } from "~/shared/storage.ts";
import type { ExtensionSettings } from "~/shared/types.ts";
import { DownloadersTab } from "./components/DownloadersTab.tsx";
import { SitesTab } from "./components/SitesTab.tsx";
import { GeneralTab } from "./components/GeneralTab.tsx";
import { LogsTab } from "./components/LogsTab.tsx";

type ActiveTab = "downloaders" | "sites" | "logs" | "general";

interface ConfigAppProps {
  mode: "popup" | "options";
}

interface ToastState {
  id: number;
  message: string;
  type: "success" | "error" | "info";
}

export const ConfigApp: React.FC<ConfigAppProps> = ({ mode }) => {
  const isPopup = mode === "popup";
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (tab === "sites" || tab === "general" || tab === "downloaders" || tab === "logs") return tab;
    return "downloaders";
  });
  const [highlightSiteId] = useState<string | undefined>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("siteId") || undefined;
  });
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((message: string, type: "success" | "error" | "info" = "info") => {
    const id = Date.now();
    setToast({ id, message, type });
    window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3200);
  }, []);

  useEffect(() => {
    let mounted = true;
    loadSettings().then((s) => {
      if (mounted) setSettings(s);
    });
    const unsub = subscribeSettings((next) => {
      if (mounted) setSettings(next);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const persist = useCallback(async (next: ExtensionSettings) => {
    setSettings(next);
    await saveSettings(next);
  }, []);

  if (!settings) {
    return (
      <div className={`flex items-center justify-center bg-slate-50 text-xs text-slate-500 ${isPopup ? "popup-shell" : "min-h-screen"}`}>
        正在加载配置...
      </div>
    );
  }

  return (
    <div className={`flex flex-col bg-slate-50 text-slate-900 ${isPopup ? "popup-shell" : "min-h-screen"}`}>
      {/* Top Bar */}
      <header className="shrink-0 border-b border-slate-200 bg-white">
        <div className={`mx-auto flex items-center justify-between gap-3 px-4 py-3 ${isPopup ? "" : "max-w-4xl"}`}>
          <div className="flex items-center gap-2.5">
            <img
              src={chrome.runtime.getURL("icons/48.png")}
              alt="PT-QB 助手"
              className="h-7 w-7 rounded-lg shadow-2xs"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-tight text-slate-900">PT-QB 助手</h1>
                <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-blue-700">
                  v{__EXT_VERSION__} · {__BUILD_TAG__}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">Token 鉴权多 QB 推种 · 免配置自动识别主流 PT 站</p>
            </div>
          </div>

          {isPopup && (
            <button
              type="button"
              onClick={() => sendRuntimeMessage("openOptionsPage", { tab: activeTab })}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 cursor-pointer"
              title="在新标签页中打开完整配置界面"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              完整页面
            </button>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className={`mx-auto flex gap-1 px-4 ${isPopup ? "" : "max-w-4xl"}`}>
          {[
            { id: "downloaders" as const, label: `QB 下载器 (${settings.downloaders.length})`, icon: Server },
            { id: "sites" as const, label: "站点补充", icon: Globe },
            { id: "logs" as const, label: "诊断日志", icon: ScrollText },
            { id: "general" as const, label: "偏好与备份", icon: Sliders },
          ].map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition cursor-pointer ${
                  active
                    ? "border-blue-600 text-blue-700"
                    : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto">
        <div className={`mx-auto p-4 ${isPopup ? "" : "max-w-4xl py-5"}`}>
          {activeTab === "downloaders" && (
            <DownloadersTab
              downloaders={settings.downloaders}
              compact={isPopup}
              onChange={async (downloaders) => persist({ ...settings, downloaders })}
              onToast={showToast}
            />
          )}

          {activeTab === "sites" && (
            <SitesTab
              siteOverrides={settings.siteOverrides}
              customDomains={settings.customDomains}
              disabledHosts={settings.disabledHosts}
              highlightSiteId={highlightSiteId}
              compact={isPopup}
              onUpdateSiteOverride={async (siteId, override) =>
                persist({
                  ...settings,
                  siteOverrides: { ...settings.siteOverrides, [siteId]: override },
                })
              }
              onUpdateCustomDomains={async (customDomains) => persist({ ...settings, customDomains })}
              onUpdateDisabledHosts={async (disabledHosts) => persist({ ...settings, disabledHosts })}
              onToast={showToast}
            />
          )}

          {activeTab === "logs" && <LogsTab onToast={showToast} />}

          {activeTab === "general" && (
            <GeneralTab
              settings={settings}
              onUpdateUI={async (patch) =>
                persist({
                  ...settings,
                  ui: { ...settings.ui, ...patch },
                })
              }
              onImportSettings={async (next) => persist(next)}
              onToast={showToast}
            />
          )}
        </div>
      </main>

      {/* Toast */}
      {toast && (
        <div className="pointer-events-none fixed right-3 bottom-3 left-3 z-50 flex justify-center">
          <div
            className={`rounded-lg px-3.5 py-2 text-xs font-medium text-white shadow-lg ${
              toast.type === "success"
                ? "bg-emerald-600"
                : toast.type === "error"
                  ? "bg-red-600"
                  : "bg-slate-800"
            }`}
          >
            {toast.message}
          </div>
        </div>
      )}
    </div>
  );
};
