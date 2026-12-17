import React from "react";
import ReactDOM from "react-dom/client";
import csAppCss from "./cs-app.css?inline";
import type { MatchedSiteInfo } from "~/shared/types.ts";
import { ContentApp } from "./ContentApp.tsx";
import { normalizeShadowCss } from "./shadowCss.ts";

const HOST_ID = "pt-qb-push-shadow-host";

export function mountApp(doc: Document, siteMatch: MatchedSiteInfo) {
  if (doc.getElementById(HOST_ID)) {
    return;
  }

  const host = doc.createElement("div");
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: "closed" });

  const styleEl = doc.createElement("style");
  styleEl.textContent = normalizeShadowCss(csAppCss);
  shadow.appendChild(styleEl);

  const mountEl = doc.createElement("div");
  mountEl.id = "pt-qb-push-root";
  shadow.appendChild(mountEl);

  (doc.body || doc.documentElement).appendChild(host);

  let routeVersion = 0;
  const root = ReactDOM.createRoot(mountEl);
  const render = () => {
    root.render(
      <React.StrictMode>
        <ContentApp siteMatch={siteMatch} routeVersion={routeVersion} />
      </React.StrictMode>,
    );
  };
  render();

  // 监听 SPA 路由切换与宿主站点动态替换 body 导致卸载
  let lastHref = doc.location.href;
  const observer = new MutationObserver(() => {
    if (doc.location.href !== lastHref) {
      lastHref = doc.location.href;
      routeVersion++;
      render();
    }
    if (doc.body && !doc.body.contains(host)) {
      root.unmount();
      observer.disconnect();
      mountApp(doc, siteMatch);
    }
  });
  observer.observe(doc.documentElement, { childList: true, subtree: true });
}
