/** Lazy-loaded @khmyznikov/pwa-install helper. Import only from a click handler. */
import type { PWAInstallElement } from "@khmyznikov/pwa-install";

export type InstallPromptEvent = Event & { prompt: () => Promise<void> };

const THEME: Record<string, string> = {
  "--tint-color": "#ef622d",
  "--background-color": "#000000",
  "--background-color-primary": "#ef622d",
  "--background-color-button": "#ef622d",
  "--background-color-button-active": "#d45524",
  "--background-color-ripple": "#ef622d33",
  "--text-color-button": "#ffffff",
  "--text-color-normal": "#e7e9ea",
  "--text-color-primary": "#ffffff",
  "--text-color-secondary": "#71767b",
  "--text-color-description": "#71767b",
  "--border-bottom-color": "#2f3336",
  "--divider-buttons-color": "#2f3336",
};

let host: PWAInstallElement | null = null;

export async function openPwaInstall(prompt?: InstallPromptEvent | null) {
  await import("@khmyznikov/pwa-install");
  await customElements.whenDefined("pwa-install");
  if (!host) {
    host = document.createElement("pwa-install") as PWAInstallElement;
    host.setAttribute("manifest-url", "/manifest.webmanifest");
    host.manifestUrl = "/manifest.webmanifest";
    host.setAttribute("manual-chrome", "");
    host.setAttribute("manual-apple", "");
    host.manualChrome = true;
    host.manualApple = true;
    host.setAttribute("styles", JSON.stringify(THEME));
    host.styles = THEME;
    for (const [name, value] of Object.entries(THEME)) host.style.setProperty(name, value);
    document.body.appendChild(host);
  }
  if (prompt) host.externalPromptEvent = prompt as PWAInstallElement["externalPromptEvent"];
  await host.updateComplete;
  const chromium = !host.isAppleMobilePlatform && !host.isAppleDesktopPlatform;
  if (chromium && (host.isInstallAvailable || host.isWebInstallSupported || prompt)) {
    try {
      await host.install();
      return;
    } catch { /* Fall through to the library dialog (iOS/other instructions). */ }
  }
  host.showDialog(true);
}
