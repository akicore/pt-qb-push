import axiosRaw from "axios";
import { get } from "es-toolkit/compat";

import { sendRuntimeMessage } from "@/messages.ts";
import { setupReplaceUnsafeHeader } from "~/extends/axios/replaceUnsafeHeader.ts";
import { setupRetryWhenCloudflareBlock } from "~/extends/axios/retryWhenCloudflareBlock.ts";
import { getSiteOverride, loadSettings, patchSiteRuntimeSetting } from "~/shared/storage.ts";
import type { ISiteUserConfig } from "../types";

export { isCloudflareBlocked } from "~/extends/axios/retryWhenCloudflareBlock.ts";
export { sleep } from "~/helper.ts";

export const axios = setupRetryWhenCloudflareBlock(
  setupReplaceUnsafeHeader(axiosRaw.create({ withCredentials: true })),
);

export async function store(
  siteId: string,
  key: string,
  value: any,
  _field: keyof ISiteUserConfig = "runtimeSettings",
): Promise<void> {
  await patchSiteRuntimeSetting(siteId, key, value);
}

export async function retrieve<T>(
  siteId: string,
  key: string,
  _field: keyof ISiteUserConfig = "runtimeSettings",
): Promise<T | null> {
  const override = await getSiteOverride(siteId);
  return get(override.runtimeSettings ?? {}, key, null) as T | null;
}

export async function retrieveStore(_store: string, keyPath: string): Promise<any> {
  const settings = await loadSettings();
  return get(settings, keyPath, null);
}

export async function cookie(detail: chrome.cookies.CookieDetails): Promise<chrome.cookies.Cookie | null> {
  return await sendRuntimeMessage("getCookie", detail);
}
