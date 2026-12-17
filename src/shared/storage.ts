import { DEFAULT_EXTENSION_SETTINGS, type ExtensionSettings, type SiteOverrideConfig } from "./types.ts";

export const SETTINGS_STORAGE_KEY = "pt_qb_push_settings";

function hasDirectChromeStorage(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.storage?.local);
}

async function proxyStorageMessage<T>(type: "getSettings" | "setSettings", data?: unknown): Promise<T> {
  const reply = (await chrome.runtime.sendMessage({
    __ptqb__: true,
    target: "background",
    type,
    data,
  })) as { ok: boolean; data?: T; error?: string } | undefined;

  if (!reply || !reply.ok) {
    throw new Error(reply?.error || `Failed to proxy storage message "${type}"`);
  }
  return reply.data as T;
}

export function mergeWithDefaultSettings(raw?: Partial<ExtensionSettings> | null): ExtensionSettings {
  const input = raw ?? {};
  return {
    version: input.version ?? DEFAULT_EXTENSION_SETTINGS.version,
    downloaders: Array.isArray(input.downloaders) ? input.downloaders : [],
    siteOverrides: input.siteOverrides && typeof input.siteOverrides === "object" ? input.siteOverrides : {},
    customDomains: Array.isArray(input.customDomains) ? input.customDomains : [],
    disabledHosts: Array.isArray(input.disabledHosts) ? input.disabledHosts : [],
    ui: {
      ...DEFAULT_EXTENSION_SETTINGS.ui,
      ...(input.ui ?? {}),
    },
  };
}

export async function loadSettings(): Promise<ExtensionSettings> {
  if (hasDirectChromeStorage()) {
    const res = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    return mergeWithDefaultSettings(res?.[SETTINGS_STORAGE_KEY] as Partial<ExtensionSettings> | undefined);
  }
  // Chrome MV3 Offscreen Document 中没有 chrome.storage API，需要通过 background 代理读取
  const remote = await proxyStorageMessage<Partial<ExtensionSettings>>("getSettings");
  return mergeWithDefaultSettings(remote);
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  if (hasDirectChromeStorage()) {
    await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: settings });
    return;
  }
  await proxyStorageMessage<void>("setSettings", { settings });
}

export async function updateSettings(
  updater: (current: ExtensionSettings) => ExtensionSettings,
): Promise<ExtensionSettings> {
  const current = await loadSettings();
  const next = updater(current);
  await saveSettings(next);
  return next;
}

export async function getSiteOverride(siteId: string): Promise<SiteOverrideConfig> {
  const settings = await loadSettings();
  return settings.siteOverrides[siteId] ?? { inputSetting: {} };
}

export async function patchSiteRuntimeSetting(siteId: string, key: string, value: any): Promise<void> {
  await updateSettings((current) => {
    const existing = current.siteOverrides[siteId] ?? { inputSetting: {} };
    return {
      ...current,
      siteOverrides: {
        ...current.siteOverrides,
        [siteId]: {
          ...existing,
          runtimeSettings: {
            ...(existing.runtimeSettings ?? {}),
            [key]: value,
          },
        },
      },
    };
  });
}

export function normalizeHost(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return "";
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withProto).hostname.toLowerCase();
  } catch {
    return trimmed.replace(/^https?:\/\//i, "").split(/[/?#:]/)[0].toLowerCase();
  }
}

export function subscribeSettings(listener: (settings: ExtensionSettings) => void): () => void {
  if (typeof chrome === "undefined" || !chrome.storage?.onChanged) {
    return () => {};
  }
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName === "local" && changes[SETTINGS_STORAGE_KEY]) {
      listener(mergeWithDefaultSettings(changes[SETTINGS_STORAGE_KEY].newValue as Partial<ExtensionSettings>));
    }
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}
