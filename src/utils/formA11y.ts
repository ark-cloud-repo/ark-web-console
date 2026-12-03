let liveAnnouncer: HTMLDivElement | null = null;
let announceTimer: number | undefined;
let announcedEl: Element | null = null;
const flaggedElements = new WeakSet<Element>();
const announcedElements = new WeakSet<Element>();

function ensureAnnouncer(): HTMLDivElement {
  if (liveAnnouncer && document.body.contains(liveAnnouncer)) {
    return liveAnnouncer;
  }
  const el = document.createElement("div");
  el.setAttribute("aria-live", "polite");
  el.className = "visually-hidden";
  document.body.appendChild(el);
  liveAnnouncer = el;
  return el;
}

function linkError(el: HTMLElement, shown: boolean): void {
  const errorId = el.dataset.error;
  if (!errorId) return;
  const ids = (el.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter((id) => id && id !== errorId);
  if (shown) ids.push(errorId);
  if (ids.length > 0) {
    el.setAttribute("aria-describedby", ids.join(" "));
  } else {
    el.removeAttribute("aria-describedby");
  }
}

function announceError(el: HTMLElement): void {
  const errorId = el.dataset.error;
  if (!errorId) return;
  const errorEl = document.getElementById(errorId);
  if (!errorEl) return;
  const labelText = el.getAttribute("aria-label") ?? el.id;
  const announcer = ensureAnnouncer();
  window.clearTimeout(announceTimer);
  announcer.textContent = "";
  announcedEl = el;
  announceTimer = window.setTimeout(() => {
    announcer.textContent = `${labelText}: ${(errorEl.textContent ?? "").trim()}`;
  }, 450);
}

export function syncFieldAria(
  el: HTMLElement | null,
  announce = false,
  customInvalid = false
): void {
  if (!el || !el.matches("input, select, textarea")) return;
  const nativeInvalid = el.matches(":user-invalid");
  const invalid = nativeInvalid || customInvalid;
  if (invalid) {
    if (announce && !announcedElements.has(el)) {
      announceError(el);
      announcedElements.add(el);
    }
    el.setAttribute("aria-invalid", "true");
    linkError(el, true);
    flaggedElements.add(el);
  } else if (flaggedElements.has(el) || el.getAttribute("aria-invalid") !== "true") {
    el.setAttribute("aria-invalid", "false");
    linkError(el, false);
    flaggedElements.delete(el);
    announcedElements.delete(el);
    if (announcedEl === el && liveAnnouncer) {
      window.clearTimeout(announceTimer);
      liveAnnouncer.textContent = "";
    }
  }
}

export function setServerFieldError(el: HTMLElement | null, hasError: boolean): void {
  if (!el) return;
  el.setAttribute("aria-invalid", hasError ? "true" : "false");
  linkError(el, hasError);
  if (hasError) {
    flaggedElements.add(el);
    announceError(el);
  } else {
    flaggedElements.delete(el);
  }
}
