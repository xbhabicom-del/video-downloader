import { createElement, type CSSProperties } from "react";

// Local replacements for the two hosted-runtime helpers the page
// uses. SafeAreaTopScrim is the same fixed top scrim over the
// status-bar inset the hosted SDK renders; the failure notice is a
// small bottom toast shown for mutations with no error handler.
const TOP_SAFE_AREA_SCRIM_HEIGHT =
  "calc(var(--twsa-safe-area-inset-top) + min(2rem, var(--twsa-safe-area-inset-top)))";
const TOP_SAFE_AREA_INSET_HEIGHT = "var(--twsa-safe-area-inset-top)";
const TOP_SAFE_AREA_GRADIENT_MASK =
  "linear-gradient(to bottom, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.99) 10%, rgba(0, 0, 0, 0.96) 20%, rgba(0, 0, 0, 0.90) 30%, rgba(0, 0, 0, 0.80) 40%, rgba(0, 0, 0, 0.67) 50%, rgba(0, 0, 0, 0.52) 60%, rgba(0, 0, 0, 0.36) 70%, rgba(0, 0, 0, 0.20) 80%, rgba(0, 0, 0, 0.08) 90%, rgba(0, 0, 0, 0) 100%)";

export function SafeAreaTopScrim({
  variant = "gradient",
  backgroundColor,
  zIndex = 40,
  className,
  style,
  ...props
}: {
  variant?: "gradient" | "inset" | "blur";
  backgroundColor?: string;
  zIndex?: number;
  className?: string;
  style?: CSSProperties;
  [k: string]: unknown;
}) {
  const resolvedBackgroundColor =
    backgroundColor ?? style?.backgroundColor ?? "var(--bg)";
  const managedStyle: CSSProperties = {
    ...style,
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    zIndex,
    pointerEvents: "none",
    height:
      variant === "gradient"
        ? TOP_SAFE_AREA_SCRIM_HEIGHT
        : TOP_SAFE_AREA_INSET_HEIGHT,
    backgroundColor: resolvedBackgroundColor as string,
  };
  if (variant === "gradient") {
    managedStyle.maskImage = TOP_SAFE_AREA_GRADIENT_MASK;
    (managedStyle as Record<string, string>).WebkitMaskImage =
      TOP_SAFE_AREA_GRADIENT_MASK;
  } else if (variant === "blur") {
    managedStyle.backdropFilter =
      (style as Record<string, string> | undefined)?.backdropFilter ??
      "blur(12px)";
    (managedStyle as Record<string, string>).WebkitBackdropFilter =
      (style as Record<string, string> | undefined)?.WebkitBackdropFilter ??
      "blur(12px)";
  }
  return createElement("div", {
    ...props,
    "aria-hidden": (props as Record<string, unknown>)["aria-hidden"] ?? true,
    className,
    style: managedStyle,
  });
}

let failureNoticeText = "Something went wrong — please try again.";

export function setFailureNoticeText(fn: () => string): void {
  try {
    failureNoticeText = fn();
  } catch {
    // keep the default
  }
}

export function showFailureNotice(error: unknown): void {
  if (typeof document === "undefined") return;
  const existing = document.getElementById("vd-failure-notice");
  if (existing) existing.remove();
  const el = document.createElement("div");
  el.id = "vd-failure-notice";
  el.textContent =
    error instanceof Error && error.message
      ? error.message
      : failureNoticeText;
  el.style.cssText =
    "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9999;background:#1f2937;color:#fff;padding:10px 16px;border-radius:10px;font-size:14px;max-width:90vw;box-shadow:0 4px 24px rgba(0,0,0,.3)";
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 4000);
}
