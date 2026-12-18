import { INLINE_CONTROL_ATTR, INLINE_STYLE_ID, type MatchedListRow } from "./listRowMatcher.ts";
import { extractTorrentMediaTitle } from "./mediaTitleExtractor.ts";

export interface InlineRowCallbacks {
  onToggleSelect: (key: string) => void;
  onQuickPushClick: (row: MatchedListRow, anchorRect: DOMRect) => void;
  onCopyTitleClick: (row: MatchedListRow, extractedTitle: string) => boolean | Promise<boolean>;
}

const CHECK_SVG = `<svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.2 6.3 4.8 8.9 9.8 3.3"/></svg>`;

const SEND_SVG = `<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.2 1.8 7.3 8.7"/><path d="M14.2 1.8 9.8 14.2 7.3 8.7 1.8 6.2 14.2 1.8Z"/></svg>`;

const COPY_SVG = `<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.6"/><path d="M3.5 10.5H3a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"/></svg>`;

const DONE_SVG = `<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4 6.5 11.7 12.8 4.8"/></svg>`;

const SPINNER_SVG = `<svg class="ptqb-row-spin" viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="8" cy="8" r="5.5" stroke-opacity="0.28"/><path d="M13.5 8a5.5 5.5 0 0 0-5.5-5.5" stroke-linecap="round"/></svg>`;

const INLINE_STYLES = `
@keyframes ptqb-inline-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.ptqb-row-ctl {
  all: initial;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  gap: 3px !important;
  margin: 0 5px 0 0 !important;
  padding: 0 !important;
  vertical-align: -3px !important;
  flex-shrink: 0 !important;
  line-height: 1 !important;
  text-decoration: none !important;
  user-select: none !important;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
}

.ptqb-row-chk,
.ptqb-row-push,
.ptqb-row-copy {
  all: initial;
  box-sizing: border-box !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  padding: 0 !important;
  margin: 0 !important;
  cursor: pointer !important;
  flex-shrink: 0 !important;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 120ms ease !important;
}

.ptqb-row-chk {
  width: 15px !important;
  height: 15px !important;
  border-radius: 4px !important;
  border: 1.5px solid #94a3b8 !important;
  background: rgba(255, 255, 255, 0.94) !important;
  color: transparent !important;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08) !important;
}

.ptqb-row-chk:hover {
  border-color: #2563eb !important;
  background: #eff6ff !important;
}

.ptqb-row-chk[aria-checked="true"] {
  border-color: #2563eb !important;
  background: #2563eb !important;
  color: #ffffff !important;
}

.ptqb-row-chk[aria-checked="true"]:hover {
  border-color: #1d4ed8 !important;
  background: #1d4ed8 !important;
}

.ptqb-row-push {
  width: 18px !important;
  height: 18px !important;
  border-radius: 5px !important;
  border: 1px solid #93c5fd !important;
  background: #eff6ff !important;
  color: #2563eb !important;
  box-shadow: 0 1px 2px rgba(37, 99, 235, 0.12) !important;
}

.ptqb-row-push:hover {
  border-color: #2563eb !important;
  background: #2563eb !important;
  color: #ffffff !important;
  transform: translateY(-0.5px) !important;
}

.ptqb-row-push[data-state="pushed"] {
  border-color: #6ee7b7 !important;
  background: #ecfdf5 !important;
  color: #059669 !important;
}

.ptqb-row-push[data-state="pushed"]:hover {
  border-color: #059669 !important;
  background: #059669 !important;
  color: #ffffff !important;
}

.ptqb-row-push[data-state="pushing"] {
  border-color: #93c5fd !important;
  background: #dbeafe !important;
  color: #1d4ed8 !important;
  cursor: wait !important;
}

.ptqb-row-copy {
  width: 18px !important;
  height: 18px !important;
  border-radius: 5px !important;
  border: 1px solid #cbd5e1 !important;
  background: #f8fafc !important;
  color: #475569 !important;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08) !important;
}

.ptqb-row-copy:hover {
  border-color: #334155 !important;
  background: #334155 !important;
  color: #ffffff !important;
  transform: translateY(-0.5px) !important;
}

.ptqb-row-copy[data-state="copied"] {
  border-color: #6ee7b7 !important;
  background: #ecfdf5 !important;
  color: #059669 !important;
}

.ptqb-row-copy[data-state="copied"]:hover {
  border-color: #059669 !important;
  background: #059669 !important;
  color: #ffffff !important;
}

.ptqb-row-ctl svg {
  display: block !important;
  pointer-events: none !important;
}

.ptqb-row-spin {
  animation: ptqb-inline-spin 0.8s linear infinite !important;
}
`;

interface MountedControl {
  key: string;
  row: MatchedListRow;
  container: HTMLSpanElement;
  checkBtn: HTMLButtonElement;
  pushBtn: HTMLButtonElement;
  copyBtn: HTMLButtonElement;
  copyResetTimer?: number;
}

export class ListRowEnhancer {
  private doc: Document;
  private mounted = new Map<string, MountedControl>();
  private callbacks: InlineRowCallbacks;
  private selectedKeys = new Set<string>();
  private pushedKeys = new Set<string>();
  private pushingKeys = new Set<string>();

  constructor(doc: Document, callbacks: InlineRowCallbacks) {
    this.doc = doc;
    this.callbacks = callbacks;
  }

  public setCallbacks(callbacks: InlineRowCallbacks): void {
    this.callbacks = callbacks;
  }

  private ensureStyleInjected(): void {
    if (this.doc.getElementById(INLINE_STYLE_ID)) return;
    const style = this.doc.createElement("style");
    style.id = INLINE_STYLE_ID;
    style.textContent = INLINE_STYLES;
    (this.doc.head || this.doc.documentElement).appendChild(style);
  }

  private removeStyle(): void {
    this.doc.getElementById(INLINE_STYLE_ID)?.remove();
  }

  private resolveMediaTitle(row: MatchedListRow): string {
    const fallbackText = row.anchorEl.getAttribute("title") || row.anchorEl.textContent || "";
    return extractTorrentMediaTitle(row.torrent, fallbackText);
  }

  private updateCopyTooltip(ctrl: MountedControl): void {
    if (ctrl.copyBtn.dataset.state === "copied") return;
    const mediaTitle = this.resolveMediaTitle(ctrl.row);
    ctrl.copyBtn.title = mediaTitle ? `复制剧名：${mediaTitle}` : "提取并复制剧名";
  }

  private flashCopiedState(key: string, copiedTitle: string): void {
    const ctrl = this.mounted.get(key);
    if (!ctrl || !ctrl.copyBtn.isConnected) return;
    if (ctrl.copyResetTimer !== undefined) {
      window.clearTimeout(ctrl.copyResetTimer);
    }
    ctrl.copyBtn.dataset.state = "copied";
    ctrl.copyBtn.innerHTML = DONE_SVG;
    ctrl.copyBtn.title = copiedTitle ? `已复制：${copiedTitle}` : "已复制剧名";
    ctrl.copyResetTimer = window.setTimeout(() => {
      ctrl.copyResetTimer = undefined;
      if (!ctrl.copyBtn.isConnected) return;
      ctrl.copyBtn.dataset.state = "idle";
      ctrl.copyBtn.innerHTML = COPY_SVG;
      this.updateCopyTooltip(ctrl);
    }, 1800);
  }

  private createControlElement(row: MatchedListRow): MountedControl {
    const container = this.doc.createElement("span");
    container.className = "ptqb-row-ctl";
    container.setAttribute(INLINE_CONTROL_ATTR, "1");
    container.dataset.ptqbKey = row.key;
    container.draggable = false;

    const checkBtn = this.doc.createElement("button");
    checkBtn.type = "button";
    checkBtn.className = "ptqb-row-chk";
    checkBtn.setAttribute("role", "checkbox");
    checkBtn.setAttribute("aria-checked", "false");
    checkBtn.setAttribute("aria-label", "勾选种子用于批量推送到 QB");
    checkBtn.title = "勾选以批量推送到 QB";
    checkBtn.innerHTML = CHECK_SVG;

    const pushBtn = this.doc.createElement("button");
    pushBtn.type = "button";
    pushBtn.className = "ptqb-row-push";
    pushBtn.dataset.state = "idle";
    pushBtn.setAttribute("aria-label", "快捷推送到 QB");
    pushBtn.title = "快捷推送到 QB（点击选择目录直推）";
    pushBtn.innerHTML = SEND_SVG;

    const copyBtn = this.doc.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "ptqb-row-copy";
    copyBtn.dataset.state = "idle";
    copyBtn.setAttribute("aria-label", "复制剧名");
    const previewTitle = this.resolveMediaTitle(row);
    copyBtn.title = previewTitle ? `复制剧名：${previewTitle}` : "提取并复制剧名";
    copyBtn.innerHTML = COPY_SVG;

    const stopAndPrevent = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const stopOnly = (e: Event) => {
      e.stopPropagation();
    };

    container.addEventListener("click", stopAndPrevent);
    container.addEventListener("auxclick", stopAndPrevent);
    container.addEventListener("dragstart", stopAndPrevent);

    checkBtn.addEventListener("mousedown", stopOnly);
    checkBtn.addEventListener("auxclick", stopAndPrevent);
    checkBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onToggleSelect(row.key);
    });

    pushBtn.addEventListener("mousedown", stopOnly);
    pushBtn.addEventListener("auxclick", stopAndPrevent);
    pushBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const latest = this.mounted.get(row.key)?.row ?? row;
      this.callbacks.onQuickPushClick(latest, pushBtn.getBoundingClientRect());
    });

    copyBtn.addEventListener("mousedown", stopOnly);
    copyBtn.addEventListener("auxclick", stopAndPrevent);
    copyBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const latest = this.mounted.get(row.key)?.row ?? row;
      const extracted = this.resolveMediaTitle(latest);
      Promise.resolve(this.callbacks.onCopyTitleClick(latest, extracted))
        .then((copied) => {
          if (copied) {
            this.flashCopiedState(row.key, extracted);
          }
        })
        .catch(() => {});
    });

    container.appendChild(checkBtn);
    container.appendChild(pushBtn);
    container.appendChild(copyBtn);

    return { key: row.key, row, container, checkBtn, pushBtn, copyBtn };
  }

  /**
   * 判断在 anchorEl 之前插兄弟节点是否会被强制换行（例如父级是 flex-column / grid，
   * 或 anchorEl 自身是 block / flex / grid），若是则改为前置嵌入标题元素内部同行显示，
   * 避免像憨憨（HHanClub）等现代布局站点里单独多占一行、撑大行距。
   */
  private shouldInsertInsideAnchor(anchorEl: HTMLElement): boolean {
    if (typeof window === "undefined") return false;
    const tag = anchorEl.tagName.toLowerCase();
    if (["img", "input", "br", "hr", "svg"].includes(tag)) return false;

    const parent = anchorEl.parentElement;
    if (!parent) return false;

    try {
      const parentStyle = window.getComputedStyle(parent);
      const anchorStyle = window.getComputedStyle(anchorEl);

      const parentIsVerticalStack =
        (parentStyle.display.includes("flex") && parentStyle.flexDirection.startsWith("column")) ||
        parentStyle.display.includes("grid");

      const anchorIsBlockLevel =
        anchorStyle.display === "block" ||
        anchorStyle.display === "flex" ||
        anchorStyle.display === "grid" ||
        anchorStyle.display === "list-item";

      if (!parentIsVerticalStack && !anchorIsBlockLevel) {
        return false;
      }

      // 若 anchorEl 自身是垂直 flex/grid，不能直接插到它的顶部，否则仍会占一行
      const anchorIsVerticalStack =
        (anchorStyle.display.includes("flex") && anchorStyle.flexDirection.startsWith("column")) ||
        anchorStyle.display.includes("grid");
      return !anchorIsVerticalStack;
    } catch {
      return false;
    }
  }

  private findInlineTextContainer(el: HTMLElement): HTMLElement {
    if (typeof window === "undefined") return el;
    let current = el;
    // 最多向下探测 2 层：如 <a><div class="truncate">Title</div></a> 时直接嵌进内层标题块开头
    for (let depth = 0; depth < 2; depth++) {
      const firstChild = current.firstChild;
      // 只要开头已有非空文本节点，说明直接插在 current 开头就是同行
      if (firstChild && firstChild.nodeType === Node.TEXT_NODE && (firstChild.textContent || "").trim().length > 0) {
        return current;
      }
      const firstEl = current.firstElementChild as HTMLElement | null;
      if (!firstEl) return current;
      try {
        const cs = window.getComputedStyle(firstEl);
        const isBlock = cs.display === "block" || (cs.display === "flex" && !cs.flexDirection.startsWith("column"));
        if (isBlock) {
          current = firstEl;
          continue;
        }
      } catch {
        return current;
      }
      return current;
    }
    return current;
  }

  private insertControl(ctrl: MountedControl): boolean {
    const { anchorEl, placement } = ctrl.row;
    if (!anchorEl.isConnected) return false;

    if (placement === "before") {
      if (this.shouldInsertInsideAnchor(anchorEl)) {
        const target = this.findInlineTextContainer(anchorEl);
        target.insertBefore(ctrl.container, target.firstChild);
        return true;
      }
      const parent = anchorEl.parentElement;
      if (!parent) return false;
      parent.insertBefore(ctrl.container, anchorEl);
      return true;
    }

    anchorEl.insertBefore(ctrl.container, anchorEl.firstChild);
    return true;
  }

  private applyControlVisualState(ctrl: MountedControl): void {
    const isChecked = this.selectedKeys.has(ctrl.key);
    if (ctrl.checkBtn.getAttribute("aria-checked") !== String(isChecked)) {
      ctrl.checkBtn.setAttribute("aria-checked", String(isChecked));
      ctrl.checkBtn.title = isChecked ? "取消勾选" : "勾选以批量推送到 QB";
    }

    const nextState = this.pushingKeys.has(ctrl.key)
      ? "pushing"
      : this.pushedKeys.has(ctrl.key)
        ? "pushed"
        : "idle";

    if (ctrl.pushBtn.dataset.state !== nextState) {
      ctrl.pushBtn.dataset.state = nextState;
      if (nextState === "pushing") {
        ctrl.pushBtn.innerHTML = SPINNER_SVG;
        ctrl.pushBtn.title = "正在推送到 QB...";
      } else if (nextState === "pushed") {
        ctrl.pushBtn.innerHTML = DONE_SVG;
        ctrl.pushBtn.title = "已推送到 QB（点击可再次推送）";
      } else {
        ctrl.pushBtn.innerHTML = SEND_SVG;
        ctrl.pushBtn.title = "快捷推送到 QB（点击选择目录直推）";
      }
    }
  }

  public reconcile(matches: MatchedListRow[]): void {
    if (matches.length === 0) {
      this.clearControls();
      return;
    }

    this.ensureStyleInjected();

    const nextByKey = new Map<string, MatchedListRow>();
    for (const m of matches) {
      nextByKey.set(m.key, m);
    }

    // 清理已失效或不再匹配的控件
    for (const [key, ctrl] of this.mounted.entries()) {
      const next = nextByKey.get(key);
      if (!next || !ctrl.container.isConnected || next.anchorEl !== ctrl.row.anchorEl) {
        if (ctrl.copyResetTimer !== undefined) {
          window.clearTimeout(ctrl.copyResetTimer);
        }
        ctrl.container.remove();
        this.mounted.delete(key);
      } else {
        ctrl.row = next;
        this.updateCopyTooltip(ctrl);
      }
    }

    // 清理残留的孤儿控件（SPA 局部刷新可能产生）
    const activeContainers = new Set(Array.from(this.mounted.values()).map((c) => c.container));
    this.doc.querySelectorAll(`[${INLINE_CONTROL_ATTR}]`).forEach((el) => {
      if (!activeContainers.has(el as HTMLSpanElement)) {
        el.remove();
      }
    });

    // 为新行挂载控件
    for (const match of matches) {
      let ctrl = this.mounted.get(match.key);
      if (!ctrl) {
        ctrl = this.createControlElement(match);
        if (this.insertControl(ctrl)) {
          this.mounted.set(match.key, ctrl);
        }
      }
      if (ctrl) {
        this.applyControlVisualState(ctrl);
      }
    }
  }

  public syncStates(selectedKeys: Set<string>, pushedKeys: Set<string>, pushingKeys: Set<string>): void {
    this.selectedKeys = selectedKeys;
    this.pushedKeys = pushedKeys;
    this.pushingKeys = pushingKeys;
    for (const ctrl of this.mounted.values()) {
      this.applyControlVisualState(ctrl);
    }
  }

  public clearControls(): void {
    for (const ctrl of this.mounted.values()) {
      if (ctrl.copyResetTimer !== undefined) {
        window.clearTimeout(ctrl.copyResetTimer);
      }
      ctrl.container.remove();
    }
    this.mounted.clear();
    this.doc.querySelectorAll(`[${INLINE_CONTROL_ATTR}]`).forEach((el) => el.remove());
  }

  public destroy(): void {
    this.clearControls();
    this.removeStyle();
  }
}
