"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, WifiOff, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

declare global {
  interface Window {
    __sallyInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

function subscribeOnlineStatus(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export function PwaManager() {
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    () => navigator.onLine,
    () => true
  );
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(
    null
  );
  const [dismissedInstall, setDismissedInstall] = useState(false);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const evt = e as BeforeInstallPromptEvent;
      window.__sallyInstallPrompt = evt;
      setInstallPrompt(evt);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Service worker registration skipped if unsupported
      });
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setInstallPrompt(null);
      window.__sallyInstallPrompt = null;
    }
  };

  return (
    <>
      {!isOnline && (
        <div
          role="status"
          className="fixed top-0 inset-x-0 z-50 bg-[#ff3046]/95 text-white px-4 py-2 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 backdrop-blur-md shadow-lg"
        >
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            Offline mode — Voice recognition, Gemini AI, ElevenLabs speech, and Google integrations require an active internet connection.
          </span>
        </div>
      )}

      {installPrompt && !dismissedInstall && (
        <div className="fixed bottom-4 right-4 z-40 glass-panel-red rounded-2xl px-4 py-3 flex items-center gap-3 shadow-2xl max-w-xs">
          <div className="w-9 h-9 rounded-xl bg-[#ff3046]/20 border border-[#ff3046]/50 flex items-center justify-center shrink-0">
            <Download className="w-4 h-4 text-[#ff3046]" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-white">Install SALLY App</p>
            <p className="text-[11px] text-zinc-400 truncate">
              Launch full-screen on mobile or desktop
            </p>
          </div>
          <button
            type="button"
            onClick={handleInstall}
            className="px-2.5 py-1.5 rounded-lg bg-[#ff3046] hover:bg-[#ff495d] text-white text-xs font-semibold transition cursor-pointer"
          >
            Install
          </button>
          <button
            type="button"
            onClick={() => setDismissedInstall(true)}
            aria-label="Dismiss install prompt"
            className="text-zinc-400 hover:text-white p-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
