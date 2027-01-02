import { useState } from 'react';
import { Download, Monitor, Share, Smartphone, X } from 'lucide-react';
import { usePwaInstall } from '../hooks/usePwaInstall';

interface InstallAppButtonProps {
  variant?: 'portal' | 'sidebar';
}

export function InstallAppButton({ variant = 'sidebar' }: InstallAppButtonProps) {
  const { canNativeInstall, isInstalled, isIOS, isAndroid, promptInstall } = usePwaInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [busy, setBusy] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (canNativeInstall) {
      setBusy(true);
      try {
        const result = await promptInstall();
        if (result === 'unavailable') setShowGuide(true);
      } finally {
        setBusy(false);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'portal' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500 hover:bg-amber-400 text-slate-950 px-3.5 py-2 text-xs font-bold shadow-xs transition-colors disabled:opacity-60"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{busy ? 'Installing...' : 'Install App'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          disabled={busy}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold py-2 transition-colors disabled:opacity-60"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>{busy ? 'Installing...' : 'Download / Install App'}</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 shadow-2xl text-slate-900 dark:text-slate-100 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Ayush WMS Icon"
                  className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0"
                />
                <div>
                  <h3 className="text-base font-bold leading-tight">Install Ayush WMS App</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Works offline • Instant launch • No Play Store needed
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs leading-relaxed">
              {isIOS ? (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 space-y-1.5">
                  <p className="font-bold text-slate-900 dark:text-amber-300 flex items-center gap-1.5">
                    <Share className="w-3.5 h-3.5" /> iPhone / iPad (Safari)
                  </p>
                  <ol className="list-decimal list-inside space-y-1 text-slate-700 dark:text-slate-200">
                    <li>Tap the <strong>Share</strong> button at the bottom of Safari.</li>
                    <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                    <li>Tap <strong>Add</strong> at the top right corner.</li>
                  </ol>
                </div>
              ) : isAndroid ? (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 space-y-1.5">
                  <p className="font-bold text-slate-900 dark:text-amber-300 flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5" /> Android Phone (Chrome)
                  </p>
                  <ol className="list-decimal list-inside space-y-1 text-slate-700 dark:text-slate-200">
                    <li>Open this page in <strong>Google Chrome</strong>.</li>
                    <li>Tap the <strong>3 dots (⋮)</strong> menu at the top right.</li>
                    <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                  </ol>
                </div>
              ) : (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 space-y-1.5">
                  <p className="font-bold text-slate-900 dark:text-amber-300 flex items-center gap-1.5">
                    <Monitor className="w-3.5 h-3.5" /> Windows / Mac (Chrome or Edge)
                  </p>
                  <ol className="list-decimal list-inside space-y-1 text-slate-700 dark:text-slate-200">
                    <li>Look for the <strong>Install icon</strong> in the browser address bar.</li>
                    <li>Or open the browser menu (<strong>⋮</strong>) → <strong>Save and share / Apps → Install</strong>.</li>
                    <li>The app will be added to your Desktop / Start Menu.</li>
                  </ol>
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Tip: If you already installed it, open <strong>Ayush WMS</strong> directly from your home screen or desktop.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-bold text-xs py-2.5 transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
