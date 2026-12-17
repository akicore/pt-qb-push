import React, { useMemo, useState } from "react";
import { nanoid } from "nanoid";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Plus,
  Search,
  ShieldBan,
  Trash2,
} from "lucide-react";
import { siteMetadataIndex } from "virtual:site-metadata-index";
import { normalizeHost } from "~/shared/storage.ts";
import type {
  CustomDomainMapping,
  GenericSiteSchema,
  SiteOverrideConfig,
} from "~/shared/types.ts";

interface SitesTabProps {
  siteOverrides: Record<string, SiteOverrideConfig>;
  customDomains: CustomDomainMapping[];
  disabledHosts: string[];
  highlightSiteId?: string;
  compact: boolean;
  onUpdateSiteOverride: (siteId: string, override: SiteOverrideConfig) => Promise<void>;
  onUpdateCustomDomains: (next: CustomDomainMapping[]) => Promise<void>;
  onUpdateDisabledHosts: (next: string[]) => Promise<void>;
  onToast: (msg: string, type?: "success" | "error" | "info") => void;
}

const PRIORITY_API_SITES = ["mteam", "piggo", "rousipro", "yemapt", "sunnypt", "hdbits", "gazellegames", "hdarea"];
const GENERIC_SCHEMAS: { value: GenericSiteSchema; label: string }[] = [
  { value: "NexusPHP", label: "NexusPHP（国内绝大多数 PT 站通用）" },
  { value: "Unit3D", label: "Unit3D（现代 Laravel PT 站）" },
  { value: "Gazelle", label: "Gazelle（音乐/综合站）" },
  { value: "Luminance", label: "Luminance" },
];

export const SitesTab: React.FC<SitesTabProps> = ({
  siteOverrides,
  customDomains,
  disabledHosts,
  highlightSiteId,
  compact,
  onUpdateSiteOverride,
  onUpdateCustomDomains,
  onUpdateDisabledHosts,
  onToast,
}) => {
  const [siteQuery, setSiteQuery] = useState("");
  const [expandedSiteId, setExpandedSiteId] = useState<string | null>(highlightSiteId || null);
  const [visibleSecrets, setVisibleSecrets] = useState<Record<string, boolean>>({});

  // Custom domain form state
  const [newHost, setNewHost] = useState("");
  const [newTargetType, setNewTargetType] = useState<"schema" | "site">("schema");
  const [newTargetId, setNewTargetId] = useState<string>("NexusPHP");
  const [newLabel, setNewLabel] = useState("");
  const [builtinSiteFilter, setBuiltinSiteFilter] = useState("");

  // Disabled host form state
  const [newDisabledHost, setNewDisabledHost] = useState("");

  // Active sites requiring userInputSettingMeta
  const apiSites = useMemo(() => {
    const entries = Object.entries(siteMetadataIndex)
      .filter(([, meta]) => !meta.isDead && (meta.userInputSettingMeta?.length ?? 0) > 0)
      .map(([id, meta]) => ({ id, meta }));

    entries.sort((a, b) => {
      if (a.id === highlightSiteId) return -1;
      if (b.id === highlightSiteId) return 1;
      const pa = PRIORITY_API_SITES.indexOf(a.id);
      const pb = PRIORITY_API_SITES.indexOf(b.id);
      if (pa !== -1 || pb !== -1) {
        return (pa === -1 ? 999 : pa) - (pb === -1 ? 999 : pb);
      }
      return a.meta.name.localeCompare(b.meta.name);
    });

    const q = siteQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      ({ id, meta }) =>
        id.toLowerCase().includes(q) ||
        meta.name.toLowerCase().includes(q) ||
        (meta.aka ?? []).some((a) => a.toLowerCase().includes(q)),
    );
  }, [siteQuery, highlightSiteId]);

  const builtinSiteChoices = useMemo(() => {
    const q = builtinSiteFilter.trim().toLowerCase();
    return Object.entries(siteMetadataIndex)
      .filter(([id, meta]) => {
        if (!q) return !meta.isDead;
        return (
          id.toLowerCase().includes(q) ||
          meta.name.toLowerCase().includes(q) ||
          (meta.aka ?? []).some((a) => a.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => a[1].name.localeCompare(b[1].name))
      .slice(0, 80);
  }, [builtinSiteFilter]);

  const isSiteConfigured = (siteId: string): boolean => {
    const meta = siteMetadataIndex[siteId];
    const inputs = siteOverrides[siteId]?.inputSetting ?? {};
    const fields = meta?.userInputSettingMeta ?? [];
    if (fields.length === 0) return false;
    return fields.some((f) => Boolean(inputs[f.name]?.trim()));
  };

  const handleFieldChange = async (siteId: string, fieldName: string, value: string) => {
    const existing = siteOverrides[siteId] ?? { inputSetting: {} };
    await onUpdateSiteOverride(siteId, {
      ...existing,
      inputSetting: {
        ...existing.inputSetting,
        [fieldName]: value,
      },
    });
  };

  const handleAddCustomDomain = async () => {
    const host = normalizeHost(newHost);
    if (!host) {
      onToast("请输入有效域名，例如 pt.example.com", "error");
      return;
    }
    if (!newTargetId) {
      onToast("请选择绑定的站点或通用架构模板", "error");
      return;
    }
    if (customDomains.some((d) => normalizeHost(d.host) === host)) {
      onToast(`域名 ${host} 已存在映射规则`, "error");
      return;
    }
    const next: CustomDomainMapping[] = [
      ...customDomains,
      {
        id: nanoid(8),
        host,
        targetType: newTargetType,
        targetId: newTargetId,
        label: newLabel.trim() || undefined,
      },
    ];
    await onUpdateCustomDomains(next);
    setNewHost("");
    setNewLabel("");
    onToast(`已添加域名映射：${host}`, "success");
  };

  const handleDeleteCustomDomain = async (id: string) => {
    await onUpdateCustomDomains(customDomains.filter((d) => d.id !== id));
  };

  const handleAddDisabledHost = async () => {
    const host = normalizeHost(newDisabledHost);
    if (!host) return;
    if (disabledHosts.includes(host)) {
      onToast("该域名已在屏蔽列表中", "info");
      return;
    }
    await onUpdateDisabledHosts([...disabledHosts, host]);
    setNewDisabledHost("");
    onToast(`已屏蔽 ${host} 的悬浮菜单`, "info");
  };

  const handleRemoveDisabledHost = async (host: string) => {
    await onUpdateDisabledHosts(disabledHosts.filter((h) => h !== host));
  };

  const totalActiveCount = useMemo(
    () => Object.values(siteMetadataIndex).filter((m) => !m.isDead).length,
    [],
  );

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-800">
        已内置 <strong>{totalActiveCount} 个活跃 PT/BT 站点</strong>的免配置支持——普通 NexusPHP / Unit3D / Gazelle 站点会自动复用浏览器登录 Cookies，无需任何设置。
        仅 <strong>M-Team / Piggo / Rousi Pro</strong> 等少数 API 站或更换新域名的站点需要在此按需补充。
      </div>

      {/* Section 1: API Sites requiring tokens */}
      <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <KeyRound className="h-4 w-4 text-amber-600" />
            <h3 className="text-xs font-semibold text-slate-800">特殊 API 站点凭证（按需填写）</h3>
          </div>
          <div className="relative w-44">
            <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={siteQuery}
              onChange={(e) => setSiteQuery(e.target.value)}
              placeholder="搜索站点（如 mteam）"
              className="w-full rounded-lg border border-slate-200 py-1 pr-2 pl-7 text-xs outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
          {apiSites.map(({ id, meta }) => {
            const configured = isSiteConfigured(id);
            const isOpen = expandedSiteId === id;
            const inputs = siteOverrides[id]?.inputSetting ?? {};

            return (
              <div
                key={id}
                className={`rounded-lg border transition ${
                  highlightSiteId === id
                    ? "border-amber-400 bg-amber-50/40"
                    : "border-slate-200/80 bg-slate-50/40"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setExpandedSiteId(isOpen ? null : id)}
                  className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-slate-800">{meta.name}</span>
                      <span className="text-[11px] text-slate-400">({id})</span>
                      {configured && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                          <CheckCircle2 className="h-2.5 w-2.5" /> 已配置
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] text-blue-600">{isOpen ? "收起" : "配置"}</span>
                </button>

                {isOpen && (
                  <div className="space-y-2 border-t border-slate-200/70 bg-white px-2.5 py-2.5">
                    {(meta.userInputSettingMeta ?? []).map((field) => {
                      const secretKey = `${id}:${field.name}`;
                      const show = !!visibleSecrets[secretKey];
                      return (
                        <div key={field.name}>
                          <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-700">
                            <span>
                              {field.label || field.name}
                              {field.required && <span className="ml-0.5 text-red-500">*</span>}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">{field.name}</span>
                          </label>
                          <div className="relative">
                            <input
                              type={show ? "text" : "password"}
                              value={inputs[field.name] ?? ""}
                              onChange={(e) => handleFieldChange(id, field.name, e.target.value)}
                              placeholder={field.hint || `请输入 ${field.label || field.name}`}
                              className="w-full rounded-md border border-slate-200 py-1.5 pr-8 pl-2.5 font-mono text-xs outline-none focus:border-blue-500"
                            />
                            <button
                              type="button"
                              onClick={() => setVisibleSecrets((p) => ({ ...p, [secretKey]: !p[secretKey] }))}
                              className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                              {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                          </div>
                          {field.hint && <p className="mt-1 text-[11px] text-slate-500">{field.hint}</p>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 2: Custom Domain / Mirror / Generic Schema */}
      <section className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex items-center gap-1.5">
          <Globe className="h-4 w-4 text-blue-600" />
          <h3 className="text-xs font-semibold text-slate-800">自定义域名 / 镜像域 / 新站适配</h3>
        </div>
        <p className="text-[11px] text-slate-500">
          如果某 PT 站更换了新域名、使用反代地址，或尚未收录在内置库中，可在此将其绑定到已有站点或通用架构模板。
        </p>

        <div className={`grid gap-2 ${compact ? "grid-cols-1" : "grid-cols-12"}`}>
          <input
            type="text"
            value={newHost}
            onChange={(e) => setNewHost(e.target.value)}
            placeholder="域名，如 pt.example.com"
            className={`${compact ? "" : "col-span-4"} rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500`}
          />
          <select
            value={newTargetType}
            onChange={(e) => {
              const t = e.target.value as "schema" | "site";
              setNewTargetType(t);
              setNewTargetId(t === "schema" ? "NexusPHP" : "mteam");
            }}
            className={`${compact ? "" : "col-span-3"} rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-blue-500`}
          >
            <option value="schema">按通用模板适配</option>
            <option value="site">映射到内置站点</option>
          </select>

          {newTargetType === "schema" ? (
            <select
              value={newTargetId}
              onChange={(e) => setNewTargetId(e.target.value)}
              className={`${compact ? "" : "col-span-3"} rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-blue-500`}
            >
              {GENERIC_SCHEMAS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          ) : (
            <div className={`${compact ? "" : "col-span-3"} space-y-1`}>
              <input
                type="text"
                value={builtinSiteFilter}
                onChange={(e) => setBuiltinSiteFilter(e.target.value)}
                placeholder="筛选内置站点..."
                className="w-full rounded-lg border border-slate-200 px-2 py-1 text-[11px] outline-none focus:border-blue-500"
              />
              <select
                value={newTargetId}
                onChange={(e) => setNewTargetId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500"
              >
                {builtinSiteChoices.map(([id, meta]) => (
                  <option key={id} value={id}>
                    {meta.name} ({id})
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={handleAddCustomDomain}
            className={`${compact ? "" : "col-span-2"} inline-flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-900 cursor-pointer`}
          >
            <Plus className="h-3.5 w-3.5" />
            添加
          </button>
        </div>

        {customDomains.length > 0 && (
          <div className="space-y-1 pt-1">
            {customDomains.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-xs"
              >
                <div className="min-w-0 truncate">
                  <span className="font-mono font-medium text-slate-800">{item.host}</span>
                  <span className="mx-1.5 text-slate-400">→</span>
                  <span className="text-blue-700">
                    {item.targetType === "schema"
                      ? `通用模板: ${item.targetId}`
                      : `内置站: ${siteMetadataIndex[item.targetId]?.name || item.targetId}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteCustomDomain(item.id)}
                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 3: Blacklist */}
      <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex items-center gap-1.5">
          <ShieldBan className="h-4 w-4 text-slate-500" />
          <h3 className="text-xs font-semibold text-slate-800">禁用悬浮菜单域名（黑名单）</h3>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={newDisabledHost}
            onChange={(e) => setNewDisabledHost(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAddDisabledHost()}
            placeholder="输入不想弹出右侧悬浮球的域名"
            className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
          />
          <button
            type="button"
            onClick={handleAddDisabledHost}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            添加屏蔽
          </button>
        </div>
        {disabledHosts.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {disabledHosts.map((host) => (
              <span
                key={host}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] text-slate-700"
              >
                {host}
                <button
                  type="button"
                  onClick={() => handleRemoveDisabledHost(host)}
                  className="text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
