/** Android supplies system bars; WKWebView keeps using CSS safe-area env(). */
interface InsetsBridge { snapshot(): string }
const EDGES = ["top", "right", "bottom", "left"] as const;

export function syncSystemInsets(): void {
  const bridge = (window as unknown as { RdSystemInsets?: InsetsBridge }).RdSystemInsets;
  if (!bridge) return;
  try {
    const value = JSON.parse(bridge.snapshot()) as Record<string, unknown>;
    const dpr = window.devicePixelRatio || 1;
    // Reject malformed native data as a whole; never insert arbitrary CSS.
    if (!EDGES.every(edge => typeof value[edge] === "number" && Number.isFinite(value[edge]) && (value[edge] as number) >= 0)) return;
    for (const edge of EDGES) document.documentElement.style.setProperty(`--rd-system-inset-${edge}`, `${(value[edge] as number) / dpr}px`);
  } catch { /* The browser/iOS path continues using env() insets. */ }
}

export function installSystemInsets(): () => void {
  syncSystemInsets();
  window.addEventListener("rd:system-insets", syncSystemInsets);
  window.addEventListener("resize", syncSystemInsets);
  return () => {
    window.removeEventListener("rd:system-insets", syncSystemInsets);
    window.removeEventListener("resize", syncSystemInsets);
  };
}
