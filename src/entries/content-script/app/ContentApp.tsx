import React, { useCallback, useEffect, useRef, useState } from "react";
import { CloudDownload, Copy, ListChecks, Loader2, Settings } from "lucide-react";
import type { ITorrent, TSite } from "@ptd/site";
import { createSiteInstanceForMatch } from "@ptd/site/genericSite.ts";
import { sendRuntimeMessage } from "@/messages.ts";
import { loadSettings, subscribeSettings, updateSettings } from "~/shared/storage.ts";
import type { ExtensionSettings, MatchedSiteInfo } from "~/shared/types.ts";
import { copyText, detectPageType, extractIdFromUrl, type PageType } from "./pageDetector.ts";
import { PushToQBModal } from "./components/PushToQBModal.tsx";
import { AdvancedListModal } from "./components/AdvancedListModal.tsx";
import { QuickPushPopover, type QuickPushTarget } from "./components/QuickPushPopover.tsx";
import { BatchPushBar } from "./components/BatchPushBar.tsx";
import {
  cloneCleanDocument,
  INLINE_CONTROL_ATTR,
  INLINE_STYLE_ID,
  matchTorrentsToLiveAnchors,
  type MatchedListRow,
} from "./listRowMatcher.ts";
import { ListRowEnhancer } from "./listRowEnhancer.ts";

const CUSTOM_DRAG_MIME = "text/json+ptqb";
const SIMPLE_URL_REGEX = /https?:\/\/[^\s]+/g;

interface ContentAppProps {
  siteMatch: MatchedSiteInfo;
  routeVersion: number;
}

interface ToastMessage {
  id: number;
  text: string;
  type: "success" | "error" | "warning" | "info";
}

function clampPosition(x: number, y: number): { x: number; y: number } {
  const w = document.documentElement.clientWidth || window.innerWidth;
  const h = document.documentElement.clientHeight || window.innerHeight;
  return {
    x: Math.max(12, Math.min(x, Math.max(12, w - 68))),
    y: Math.max(12, Math.min(y, Math.max(12, h - 68))),
  };
}

export const ContentApp: React.FC<ContentAppProps> = ({ siteMatch, routeVersion }) => {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pageType, setPageType] = useState<PageType>("other");
  const [pos, setPos] = useState<{ x: number; y: number }>(() =>
    clampPosition((document.documentElement.clientWidth || window.innerWidth) - 76, (document.documentElement.clientHeight || window.innerHeight) - 110),
  );
  const [isDragOver, setIsDragOver] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Modals
  const [pushTorrents, setPushTorrents] = useState<Partial<ITorrent>[]>([]);
  const [pendingModalRowKeys, setPendingModalRowKeys] = useState<string[]>([]);
  const [showPushModal, setShowPushModal] = useState(false);
  const [listTorrents, setListTorrents] = useState<ITorrent[]>([]);
  const [showAdvancedList, setShowAdvancedList] = useState(false);

  // List page inline enhancement
  const [siteReadyVersion, setSiteReadyVersion] = useState(0);
  const [matchedRows, setMatchedRows] = useState<MatchedListRow[]>([]);
  const [selectedRowKeys, setSelectedRowKeys] = useState<Set<string>>(() => new Set());
  const [pushedRowKeys, setPushedRowKeys] = useState<Set<string>>(() => new Set());
  const [pushingRowKeys, setPushingRowKeys] = useState<Set<string>>(() => new Set());
  const [quickPushTarget, setQuickPushTarget] = useState<QuickPushTarget | null>(null);

  // Toast
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const siteRef = useRef<TSite | null>(null);
  const enhancerRef = useRef<ListRowEnhancer | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const notify = useCallback((text: string, type: ToastMessage["type"] = "info") => {
    const id = Date.now();
    setToast({ id, text, type });
    window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3600);
  }, []);

  // Load settings & subscribe to changes
  useEffect(() => {
    let alive = true;
    loadSettings().then((s) => {
      if (!alive) return;
      setSettings(s);
      setMenuOpen(Boolean(s.ui.defaultOpenMenu));
      if (s.ui.floatingPosition) {
        setPos(clampPosition(s.ui.floatingPosition.x, s.ui.floatingPosition.y));
      }
    });
    const unsub = subscribeSettings((next) => {
      if (!alive) return;
      setSettings(next);
      if (!next.ui.floatingPosition) {
        setPos(
          clampPosition(
            (document.documentElement.clientWidth || window.innerWidth) - 76,
            (document.documentElement.clientHeight || window.innerHeight) - 110,
          ),
        );
      }
    });
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  const siteOverrideKey = JSON.stringify(settings?.siteOverrides[siteMatch.siteId] ?? null);

  // Build site instance & detect page type on mount and SPA route changes
  const refreshSiteAndPageType = useCallback(async () => {
    try {
      const currentSettings = await loadSettings();
      const override = currentSettings.siteOverrides[siteMatch.siteId];
      const instance = await createSiteInstanceForMatch(siteMatch, override);
      siteRef.current = instance;
      setPageType(detectPageType(instance, window.location.href));
      setSiteReadyVersion((v) => v + 1);
    } catch (err) {
      console.warn("[PT-QB] Failed to init site instance:", err);
      setPageType("other");
    }
  }, [siteMatch, siteOverrideKey]);

  useEffect(() => {
    refreshSiteAndPageType();
  }, [routeVersion, refreshSiteAndPageType]);

  // 路由切换时清空旧页面的勾选与快捷浮层
  useEffect(() => {
    setSelectedRowKeys(new Set());
    setQuickPushTarget(null);
  }, [routeVersion]);

  const handleToggleRowSelect = useCallback((key: string) => {
    setSelectedRowKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const handleQuickPushClick = useCallback((row: MatchedListRow, anchorRect: DOMRect) => {
    setQuickPushTarget((prev) =>
      prev && prev.key === row.key ? null : { key: row.key, torrent: row.torrent, anchorRect },
    );
  }, []);

  const handleCopyRowTitle = useCallback(
    async (_row: MatchedListRow, extractedTitle: string): Promise<boolean> => {
      if (!extractedTitle) {
        notify("未能从标题中提取到剧名", "warning");
        return false;
      }
      const ok = await copyText(extractedTitle);
      notify(ok ? `已复制剧名：${extractedTitle}` : "复制剧名失败", ok ? "success" : "error");
      return ok;
    },
    [notify],
  );

  const markKeysPushing = useCallback((keys: string[], pushing: boolean) => {
    setPushingRowKeys((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (pushing) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  }, []);

  const markKeysPushed = useCallback((keys: string[]) => {
    if (keys.length === 0) return;
    setPushedRowKeys((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
  }, []);

  // 种子列表页行内快捷推送按钮与勾选框注入（支持 SPA 异步加载和翻页）
  const enableListEnhancement = settings ? settings.ui.enableListEnhancement !== false : false;

  useEffect(() => {
    if (!enableListEnhancement || pageType !== "list" || !siteRef.current) {
      enhancerRef.current?.destroy();
      enhancerRef.current = null;
      setMatchedRows([]);
      setSelectedRowKeys(new Set());
      setQuickPushTarget(null);
      return;
    }

    const instance = siteRef.current;
    if (!enhancerRef.current) {
      enhancerRef.current = new ListRowEnhancer(document, {
        onToggleSelect: handleToggleRowSelect,
        onQuickPushClick: handleQuickPushClick,
        onCopyTitleClick: handleCopyRowTitle,
      });
    } else {
      enhancerRef.current.setCallbacks({
        onToggleSelect: handleToggleRowSelect,
        onQuickPushClick: handleQuickPushClick,
        onCopyTitleClick: handleCopyRowTitle,
      });
    }

    let cancelled = false;
    let scanning = false;
    let rerunRequested = false;
    let debounceTimer: number | null = null;

    const isOwnNode = (node: Node): boolean => {
      if (!(node instanceof Element)) return false;
      if (node.id === "pt-qb-push-shadow-host" || node.id === INLINE_STYLE_ID) return true;
      if (node.hasAttribute(INLINE_CONTROL_ATTR)) return true;
      return Boolean(node.closest(`[${INLINE_CONTROL_ATTR}]`));
    };

    const runScan = async () => {
      if (cancelled) return;
      if (scanning) {
        rerunRequested = true;
        return;
      }
      scanning = true;
      try {
        const cleanDoc = cloneCleanDocument(document);
        const parsed = await instance.transformListPage(cleanDoc);
        if (cancelled) return;

        const torrents = parsed?.torrents ?? [];
        const matches = matchTorrentsToLiveAnchors(document, instance, torrents, window.location.href);
        if (cancelled) return;

        enhancerRef.current?.reconcile(matches);
        setMatchedRows(matches);

        const validKeys = new Set(matches.map((m) => m.key));
        setSelectedRowKeys((prev) => {
          if (prev.size === 0) return prev;
          let changed = false;
          const next = new Set<string>();
          prev.forEach((k) => {
            if (validKeys.has(k)) next.add(k);
            else changed = true;
          });
          return changed ? next : prev;
        });
      } catch (err) {
        console.warn("[PT-QB] List enhancement scan skipped:", err);
      } finally {
        scanning = false;
        if (rerunRequested && !cancelled) {
          rerunRequested = false;
          scheduleScan(240);
        }
      }
    };

    const scheduleScan = (delayMs = 260) => {
      if (cancelled) return;
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        runScan();
      }, delayMs);
    };

    // 首次扫描
    runScan();

    // 监听 SPA 异步加载、翻页与筛选后的列表刷新
    const observer = new MutationObserver((mutations) => {
      let hasExternalChange = false;
      for (const m of mutations) {
        if (m.target instanceof Element && isOwnNode(m.target)) continue;
        for (const n of m.addedNodes) {
          if (!isOwnNode(n)) {
            hasExternalChange = true;
            break;
          }
        }
        if (hasExternalChange) break;
        for (const n of m.removedNodes) {
          if (!isOwnNode(n)) {
            hasExternalChange = true;
            break;
          }
        }
        if (hasExternalChange) break;
      }
      if (hasExternalChange) {
        scheduleScan(280);
      }
    });

    const observeTarget = document.body || document.documentElement;
    if (observeTarget) {
      observer.observe(observeTarget, { childList: true, subtree: true });
    }

    return () => {
      cancelled = true;
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      observer.disconnect();
    };
  }, [
    enableListEnhancement,
    pageType,
    routeVersion,
    siteReadyVersion,
    handleToggleRowSelect,
    handleQuickPushClick,
    handleCopyRowTitle,
  ]);

  // 组件卸载时彻底移除注入的行内控件与样式
  useEffect(() => {
    return () => {
      enhancerRef.current?.destroy();
      enhancerRef.current = null;
    };
  }, []);

  // 将选中/推送中/已推送状态同步到行内控件 DOM
  useEffect(() => {
    enhancerRef.current?.syncStates(selectedRowKeys, pushedRowKeys, pushingRowKeys);
  }, [selectedRowKeys, pushedRowKeys, pushingRowKeys, matchedRows]);

  // Keep floating button inside viewport on window resize
  useEffect(() => {
    const onResize = () => {
      setPos((curr) => clampPosition(curr.x, curr.y));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // 接收后台右键推送的结果提示，即使系统通知被静音也能在页面右下角看到明确反馈
  useEffect(() => {
    const onMsg = (msg: any) => {
      if (msg && typeof msg === "object" && msg.__ptqbToast__ === true && typeof msg.text === "string") {
        notify(msg.text, msg.type || "info");
      }
    };
    chrome.runtime.onMessage.addListener(onMsg);
    return () => chrome.runtime.onMessage.removeListener(onMsg);
  }, [notify]);

  // Capture page link dragstart so dragging any torrent link onto FAB preserves title & URL
  useEffect(() => {
    const onDragStart = (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || !anchor.href) return;
      try {
        const absUrl = anchor.href.startsWith("magnet:")
          ? anchor.href
          : new URL(anchor.href, window.location.href).href;
        const item: Partial<ITorrent> = {
          site: siteMatch.siteId,
          link: absUrl,
          url: window.location.href,
          title: anchor.getAttribute("title") || anchor.innerText?.trim() || "",
          id: extractIdFromUrl(absUrl),
        };
        e.dataTransfer?.setData(CUSTOM_DRAG_MIME, JSON.stringify([item]));
      } catch {
        // ignore
      }
    };
    document.addEventListener("dragstart", onDragStart);
    return () => document.removeEventListener("dragstart", onDragStart);
  }, [siteMatch.siteId]);

  const parseListPage = useCallback(async (): Promise<ITorrent[]> => {
    if (!siteRef.current) await refreshSiteAndPageType();
    const instance = siteRef.current;
    if (!instance) {
      notify("当前站点解析器未就绪", "error");
      return [];
    }
    const result = await instance.transformListPage(cloneCleanDocument(document));
    const items = result?.torrents ?? [];
    if (items.length === 0) {
      notify("未能从当前页面解析到任何种子", "warning");
    }
    return items;
  }, [notify, refreshSiteAndPageType]);

  const parseDetailPage = useCallback(async (): Promise<ITorrent | null> => {
    if (!siteRef.current) await refreshSiteAndPageType();
    const instance = siteRef.current;
    if (!instance) {
      notify("当前站点解析器未就绪", "error");
      return null;
    }
    const torrent = await instance.transformDetailPage(document);
    if (!torrent || (typeof torrent.link === "undefined" && !torrent.id)) {
      notify("无法解析当前详情页的种子信息", "error");
      return null;
    }
    return torrent;
  }, [notify, refreshSiteAndPageType]);

  const handleOpenPush = async () => {
    setBusyAction("push");
    try {
      if (pageType === "detail") {
        const torrent = await parseDetailPage();
        if (torrent) {
          setPendingModalRowKeys([]);
          setPushTorrents([torrent]);
          setShowPushModal(true);
        }
      } else {
        const torrents = await parseListPage();
        if (torrents.length > 0) {
          setPendingModalRowKeys([]);
          setPushTorrents(torrents);
          setShowPushModal(true);
        }
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenAdvancedList = async () => {
    setBusyAction("list");
    try {
      const torrents = await parseListPage();
      if (torrents.length > 0) {
        setListTorrents(torrents);
        setShowAdvancedList(true);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyLinks = async () => {
    setBusyAction("copy");
    try {
      let targets: Partial<ITorrent>[] = [];
      if (pageType === "detail") {
        const t = await parseDetailPage();
        if (t) targets = [t];
      } else {
        targets = await parseListPage();
      }
      if (targets.length === 0) return;

      const links: string[] = [];
      for (const torrent of targets) {
        const res = await sendRuntimeMessage("getTorrentDownloadLink", { torrent, siteMatch });
        if (res.needSiteConfig) {
          notify(res.message || `${res.needSiteConfig.siteName} 需要先配置凭证`, "error");
          return;
        }
        if (res.success && res.link) {
          links.push(res.link);
        }
      }
      if (links.length === 0) {
        notify("未获取到有效下载链接", "error");
        return;
      }
      const ok = await copyText(links.join("\n"));
      notify(ok ? `已复制 ${links.length} 条下载链接` : "复制链接失败", ok ? "success" : "error");
    } catch (err) {
      notify(`复制失败：${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setBusyAction(null);
    }
  };

  // Drag FAB movement
  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    if (!st?.active) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.moved && Math.hypot(dx, dy) > 5) {
      st.moved = true;
    }
    if (st.moved) {
      setPos(clampPosition(st.origX + dx, st.origY + dy));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    dragStateRef.current = null;
    if (!st) return;
    if (st.moved) {
      const finalPos = clampPosition(st.origX + (e.clientX - st.startX), st.origY + (e.clientY - st.startY));
      setPos(finalPos);
      updateSettings((curr) => ({
        ...curr,
        ui: { ...curr.ui, floatingPosition: finalPos },
      })).catch(() => {});
    } else {
      refreshSiteAndPageType().catch(() => {});
      setMenuOpen((prev) => !prev);
    }
  };

  // Drag link onto FAB -> open Push modal
  const enableDragDrop = settings?.ui.enableDragDrop ?? true;

  const handleDropOnFab = (e: React.DragEvent) => {
    if (!enableDragDrop) return;
    e.preventDefault();
    setIsDragOver(false);
    const dt = e.dataTransfer;
    if (!dt) return;

    let droppedTorrents: Partial<ITorrent>[] = [];
    if (Array.from(dt.types).includes(CUSTOM_DRAG_MIME)) {
      try {
        droppedTorrents = JSON.parse(dt.getData(CUSTOM_DRAG_MIME));
      } catch {
        // fallback below
      }
    }
    if (droppedTorrents.length === 0) {
      const links: string[] = [];
      if (dt.types.includes("text/uri-list")) {
        links.push(
          ...dt
            .getData("text/uri-list")
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l && !l.startsWith("#") && /^(https?:|magnet:)/i.test(l)),
        );
      } else if (dt.types.includes("text/plain")) {
        const text = dt.getData("text/plain");
        const matches = text.match(SIMPLE_URL_REGEX) ?? [];
        links.push(...matches);
      }
      droppedTorrents = links.map((link) => ({
        site: siteMatch.siteId,
        link,
        url: window.location.href,
        id: extractIdFromUrl(link),
        title: "",
      }));
    }

    if (droppedTorrents.length > 0) {
      setPendingModalRowKeys([]);
      setPushTorrents(droppedTorrents);
      setShowPushModal(true);
    } else {
      notify("拖入的内容中未检测到有效链接", "warning");
    }
  };

  const iconUrl = chrome.runtime.getURL("icons/48.png");
  const isNearTop = pos.y < 240;
  const isNearLeft = pos.x < 160;
  const alignClass = isNearLeft ? "items-start" : "items-end";

  return (
    <>
      {/* Floating Speed Dial Container (fixed strictly to 48x48 FAB box so expanding never pushes items off-screen) */}
      <div
        style={{
          position: "fixed",
          left: `${pos.x}px`,
          top: `${pos.y}px`,
          width: "48px",
          height: "48px",
          zIndex: 2147483640,
        }}
        className="select-none"
      >
        {/* Expanded Action Buttons */}
        {menuOpen && (
          <div
            style={{
              position: "absolute",
              ...(isNearTop ? { top: "calc(100% + 10px)" } : { bottom: "calc(100% + 10px)" }),
              ...(isNearLeft ? { left: "0px" } : { right: "0px" }),
            }}
            className={`flex w-max flex-col ${alignClass} gap-2`}
          >
            {(pageType === "list" || pageType === "other") && (
              <button
                type="button"
                disabled={!!busyAction}
                onClick={handleOpenAdvancedList}
                title="以表格形式筛选并批量推送当前页种子"
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg transition hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
              >
                {busyAction === "list" ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                ) : (
                  <ListChecks className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>高级列表</span>
              </button>
            )}

            <button
              type="button"
              disabled={!!busyAction}
              onClick={handleOpenPush}
              title={pageType === "detail" ? "推送当前种子到 QB" : "推送当前页全部种子到 QB"}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg transition hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
            >
              {busyAction === "push" ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <CloudDownload className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>推送到 QB</span>
            </button>

            <button
              type="button"
              disabled={!!busyAction}
              onClick={handleCopyLinks}
              title="复制下载链接"
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg transition hover:bg-sky-700 disabled:opacity-60 cursor-pointer"
            >
              {busyAction === "copy" ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <Copy className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>复制链接</span>
            </button>

            <button
              type="button"
              onClick={() => sendRuntimeMessage("openOptionsPage", { tab: "downloaders" })}
              title="打开 PT-QB 助手配置页"
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white shadow-lg transition hover:bg-slate-900 cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5 shrink-0" />
              <span>插件配置</span>
            </button>
          </div>
        )}

        {/* Main Draggable FAB */}
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onDragOver={(e) => {
            if (!enableDragDrop) return;
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragEnter={(e) => {
            if (!enableDragDrop) return;
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDropOnFab}
          title={`PT-QB 助手 (${siteMatch.siteName}) · 点击展开菜单 / 拖动移动位置${enableDragDrop ? " / 拖入链接直接推送" : ""}`}
          className={`flex h-12 w-12 items-center justify-center rounded-full border-2 border-white bg-gradient-to-br from-blue-600 to-indigo-600 shadow-xl transition hover:scale-105 active:scale-95 cursor-grab active:cursor-grabbing ${
            isDragOver ? "ptqb-drop-active scale-110 ring-4 ring-blue-400/60" : ""
          }`}
        >
          <img src={iconUrl} alt="PT-QB" draggable={false} className="h-7 w-7 rounded-md pointer-events-none" />
        </button>
      </div>

      {/* Quick Push Popover (anchored next to inline row push button) */}
      <QuickPushPopover
        target={quickPushTarget}
        isPushed={quickPushTarget ? pushedRowKeys.has(quickPushTarget.key) : false}
        downloaders={settings?.downloaders ?? []}
        lastDownloaderId={settings?.ui.lastDownloaderId}
        lastDirectoryByDownloader={settings?.ui.lastDirectoryByDownloader}
        siteMatch={siteMatch}
        onClose={() => setQuickPushTarget(null)}
        onPushingChange={(key, pushing) => markKeysPushing([key], pushing)}
        onPushed={(key) => markKeysPushed([key])}
        onOpenAdvanced={(torrent, key) => {
          setPendingModalRowKeys([key]);
          setPushTorrents([torrent]);
          setShowPushModal(true);
        }}
        onNotify={notify}
      />

      {/* Sticky Bottom Batch Push Bar (visible when >= 1 list row checkbox is checked) */}
      <BatchPushBar
        matchedRows={matchedRows}
        selectedKeys={selectedRowKeys}
        downloaders={settings?.downloaders ?? []}
        lastDownloaderId={settings?.ui.lastDownloaderId}
        lastDirectoryByDownloader={settings?.ui.lastDirectoryByDownloader}
        siteMatch={siteMatch}
        onSelectKeys={setSelectedRowKeys}
        onClearSelection={() => setSelectedRowKeys(new Set())}
        onPushingChange={markKeysPushing}
        onPushed={markKeysPushed}
        onOpenAdvancedPush={(torrents, keys) => {
          setPendingModalRowKeys(keys);
          setPushTorrents(torrents);
          setShowPushModal(true);
        }}
        onNotify={notify}
      />

      {/* Push to QB Modal */}
      <PushToQBModal
        open={showPushModal}
        torrents={pushTorrents}
        downloaders={settings?.downloaders ?? []}
        lastDownloaderId={settings?.ui.lastDownloaderId}
        lastDirectoryByDownloader={settings?.ui.lastDirectoryByDownloader}
        siteMatch={siteMatch}
        onClose={() => {
          setShowPushModal(false);
          setPendingModalRowKeys([]);
        }}
        onPushSuccess={() => {
          if (pendingModalRowKeys.length > 0) {
            markKeysPushed(pendingModalRowKeys);
            setSelectedRowKeys((prev) => {
              if (prev.size === 0) return prev;
              const next = new Set(prev);
              for (const k of pendingModalRowKeys) next.delete(k);
              return next;
            });
          }
        }}
        onNotify={notify}
      />

      {/* Advanced List Modal */}
      <AdvancedListModal
        open={showAdvancedList}
        torrents={listTorrents}
        downloaders={settings?.downloaders ?? []}
        lastDownloaderId={settings?.ui.lastDownloaderId}
        lastDirectoryByDownloader={settings?.ui.lastDirectoryByDownloader}
        siteMatch={siteMatch}
        onClose={() => setShowAdvancedList(false)}
        onNotify={notify}
      />

      {/* Global Toast */}
      {toast && (
        <div
          style={{ position: "fixed", right: "20px", bottom: "20px", zIndex: 2147483647 }}
          className={`max-w-sm rounded-xl px-4 py-2.5 text-xs font-medium text-white shadow-2xl ${
            toast.type === "success"
              ? "bg-emerald-600"
              : toast.type === "error"
                ? "bg-red-600"
                : toast.type === "warning"
                  ? "bg-amber-600"
                  : "bg-slate-800"
          }`}
        >
          {toast.text}
        </div>
      )}
    </>
  );
};
