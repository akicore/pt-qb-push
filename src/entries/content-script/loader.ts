import { sendRuntimeMessage } from "@/messages.ts";

// 仅在顶层文档运行，避免在 iframe 内重复挂载
if (window === window.top) {
  sendRuntimeMessage("matchSite", { url: window.location.href })
    .then(async (match) => {
      if (!match) return;
      const appUrl = chrome.runtime.getURL("assets/cs-app.js");
      const { mountApp } = (await import(/* @vite-ignore */ appUrl)) as typeof import("./app/init.tsx");
      mountApp(document, match);
    })
    .catch(() => {});
}
