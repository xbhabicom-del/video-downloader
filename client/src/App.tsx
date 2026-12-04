import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, setFailureNoticeText } from "./sdk-stubs";
import { FIELDS } from "./fields";
import { api, type ApiResponse } from "./api";

setFailureNoticeText(() => "Something went wrong — please try again.");


type Video = NonNullable<ApiResponse<typeof api, "getVideo">["video"]>;
type Format = Video["formats"][number];
type Download = Video["downloads"][number];
type Settings = ApiResponse<typeof api, "getSettings">;
type ExtensionPackage = ApiResponse<typeof api, "getExtensionPackage">;
type BlogPost = ApiResponse<typeof api, "listBlogPosts">["posts"][number];
type AdSlotData = Settings["adTop"];

const FEATURES: {
  title: string;
  text: string;
  icon: "bolt" | "shield" | "quality" | "globe";
}[] = [
  {
    title: "Blazing Fast Extraction",
    text: "Paste a link and your quality options are ready in seconds. No software to install, no waiting around.",
    icon: "bolt",
  },
  {
    title: "100% Safe & Private",
    text: "No account, no login, nothing to install. And no history — when a download finishes, this page clears itself and keeps nothing.",
    icon: "shield",
  },
  {
    title: "Multiple Quality Options",
    text: "Everything from 144p up to 4K Ultra HD with sound, plus MP3 audio extraction when you only want the sound.",
    icon: "quality",
  },
  {
    title: "Universal Compatibility",
    text: "YouTube, TikTok, Facebook, Instagram, X, Vimeo and 1,000+ more sites via yt-dlp — on any phone, tablet or computer.",
    icon: "globe",
  },
];

const WHY_POINTS = [
  "TikTok videos without the watermark — the clean original, every time",
  "Real 4K when the source is 4K, and honest labels when it isn't",
  "MP3 audio extraction built into the same box",
  "No login, no registration, no hidden fees — free to use",
  "No history, ever: the screen clears itself when a download finishes — nothing about it stays on this site",
];

const FAQS: { q: string; a: string }[] = [
  {
    q: "How do I download a video?",
    a: "Copy the video link from the app or site, paste it into the box above, tap Get Download Links, choose a quality and tap Download. The file downloads straight to your device — your browser itself shows the download.",
  },
  {
    q: "How do I download Facebook videos online for free?",
    a: "Open Facebook, copy the video's link (Share → Copy link), paste it into the box above and tap Get Download Links. Choose a quality — HD when the video has it — and tap Download. This is a free online Facebook video downloader: no account, no software, nothing to install, and it works on phone and computer.",
  },
  {
    q: "How do I download YouTube videos online for free?",
    a: "Copy the YouTube video or Shorts link, paste it into the box above and tap Get Download Links. Every quality the video really has is listed — up to 4K Ultra HD — plus an MP3 option when you only want the sound. Tap Download next to the one you want; it's free and needs no account.",
  },
  {
    q: "How do I download Instagram videos and Reels online for free?",
    a: "Copy the link to a public Instagram video or Reel, paste it into the box above and tap Get Download Links, then pick a quality or the MP3 option and tap Download. Private posts need the account's login to view, so no downloader can open those.",
  },
  {
    q: "How do I download X (Twitter) videos online for free?",
    a: "Copy the link to the X post (Share → Copy link), paste it into the box above and tap Get Download Links. Choose a quality or an MP3 and tap Download — free, in your browser, with no account.",
  },
  {
    q: "How do I convert a Facebook or YouTube video to MP3 online for free?",
    a: "Paste the video link into the box above, tap Get Download Links, open the MP3 (Audio) tab and tap Download next to the bitrate you want. Only the sound is saved, as an MP3 file — it works for YouTube, Facebook, TikTok, Instagram, X and the other supported sites.",
  },
  {
    q: "Do TikTok videos come with a watermark?",
    a: "No. TikTok downloads here use the clean original stream, so there is no TikTok logo or username burned into the video.",
  },
  {
    q: "Can I download in 4K?",
    a: "Yes — whenever the original video is 4K. If a video's best quality is 1080p, that is the highest that exists, and that's what you'll get. Files can be up to 1 GB.",
  },
  {
    q: "Can I save just the sound as MP3?",
    a: "Yes. Choose the MP3 Audio option in the quality list and only the audio is saved, as an MP3 file.",
  },
  {
    q: "Which sites are supported?",
    a: "This website is powered by yt-dlp, which supports more than 1,000 sites — including YouTube, TikTok, Facebook, Instagram, X (Twitter), Reddit, SoundCloud, Vimeo, Dailymotion, Bilibili, Pinterest and Streamable. That's much wider than the Android app, which covers the major platforms. It still isn't literally every website: private, login-only or DRM-protected videos can't be downloaded.",
  },
  {
    q: "Do I need an account or a login?",
    a: "No account, no registration and no login for public videos. A post that is private or needs a login to view — like a private Instagram post — can't be downloaded without that login.",
  },
  {
    q: "Is it really free and private?",
    a: "Completely free, and there is no history at all. When your download finishes, the file is already on your device, and the screen quietly clears itself back to the empty paste box while the server copy is deleted — usually within 30 seconds, and never kept longer than 1 hour. The only copy that remains is the file on your own device.",
  },
  {
    q: "Is there a Chrome extension?",
    a: "Yes — and it is free, right here on this site (no Chrome Web Store needed). Open the Download page and tap Download ZIP, then tap “How to use”: it opens our Blog guide “How to Install the Video Downloader Chrome Extension”, which shows every step with pictures (unzip, chrome://extensions, Developer mode, Load unpacked) and everything the extension does. Once installed, a green Download button appears on videos as you browse, with MP4 and MP3 rows and a % + speed progress card.",
  },
  {
    q: "Why did my link not work?",
    a: "Some links can't be downloaded: private posts, videos that need a login to view, and DRM-protected streams. Try a public link instead — YouTube, TikTok, Facebook, Instagram, X, Reddit, SoundCloud, Vimeo, Bilibili, Pinterest and Streamable links work best. If a public link fails, tap Try again — the app automatically retries through several different routes, so a blocked first attempt usually still gets through.",
  },
  {
    q: "Why did a download fail?",
    a: "The app retries automatically through several routes before giving up, so a blocked attempt usually still finishes. If it doesn't, tap Try again for another run.",
  },
];

// Per-platform downloader guides — the searches people actually
// type ("free online Facebook video downloader", "YouTube video
// downloader", …), each answered with what this one box honestly
// does for that platform. Rendered as its own section on the home
// page; every card's button jumps back to the paste box.
const PLATFORM_SEO: { platform: string; heading: string; text: string }[] = [
  {
    platform: "Facebook",
    heading: "Facebook Video Downloader — Free & Online",
    text: "Looking for a free online Facebook video downloader? Paste any public Facebook video or Watch link above and save it in HD when the video has it, or SD to keep the file small — no Facebook login, no app to install. It also works as a Facebook video to MP3 converter when you only want the audio.",
  },
  {
    platform: "YouTube",
    heading: "YouTube Video Downloader — HD, 4K & Shorts",
    text: "Download YouTube videos online for free in every quality the video really has — 144p up to 4K Ultra HD — including YouTube Shorts. Only want the music or a lecture? The same link gives you a YouTube to MP3 download in the MP3 (Audio) tab, at the exact bitrates the source can feed.",
  },
  {
    platform: "TikTok",
    heading: "TikTok Video Downloader — No Watermark",
    text: "Save TikTok videos without the watermark: downloads here come from TikTok's clean original stream, never the share copy with the logo and username burned in. Paste the TikTok link, pick up to 1080p, or grab just the sound as an MP3.",
  },
  {
    platform: "Instagram",
    heading: "Instagram Video & Reels Downloader",
    text: "Download public Instagram videos and Reels online for free, at every resolution the post really offers, or save a Reel's audio as MP3. Public posts only — a private post needs the account's login to view, and no downloader can open those.",
  },
  {
    platform: "X",
    heading: "X (Twitter) Video Downloader",
    text: "Paste the link to any public X post and download its video in the qualities X actually serves, or extract the audio as MP3. Free, in your browser, with no X account needed.",
  },
  {
    platform: "MP3",
    heading: "Video to MP3 Converter — Any Site",
    text: "Turn a video from YouTube, Facebook, TikTok, Instagram, X and 1,000+ more sites into an MP3: paste the link, open the MP3 (Audio) tab, and pick a bitrate. Sizes are exact — worked out from the bitrate and the video's real length — and nothing is ever upsampled past what the source audio can feed.",
  },
];

function formatDuration(sec: number | null): string {
  if (sec == null) return "";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatSize(bytes: number | null | undefined): string {
  if (!bytes) return "";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

// Pulls the first real link out of whatever is in the paste box —
// shared text ("Check this out! https://…") works, not just a bare
// link on its own.
function extractUrl(text: string): string {
  const m = /https?:\/\/[^\s<>"')\]]+/.exec(text);
  if (!m) return "";
  return m[0].replace(/[.,;!?]+$/, "");
}

function expiresIn(expiresAt: number | null): string {
  if (!expiresAt) return "";
  const mins = Math.round((expiresAt - Date.now()) / 60000);
  if (mins <= 0) return "Deleting soon…";
  if (mins < 60) return `Auto-deletes in ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `Auto-deletes in ${h}h ${m}m` : `Auto-deletes in ${h}h`;
}

function DownloadIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v11" />
      <path d="m7 10 5 5 5-5" />
      <path d="M4 21h16" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg width="44" height="44" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5.5v13l11-6.5z" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// PWA install: the site installs onto the phone's home screen like an
// app (the manifest + service worker live in client/pwa/ and are
// copied next to this page at build time). Chrome/Android fires
// `beforeinstallprompt` when the site is installable — the event can
// fire before React mounts, so it is captured here at module scope
// and handed to the banner through a tiny subscription. When the
// browser offers no prompt (iOS Safari, Firefox, an in-app webview),
// the banner's Install button opens step-by-step Add to Home Screen
// instructions for the visitor's browser instead.
// ---------------------------------------------------------------------------

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let installStateKnown = false;
let appInstalled = false;
const installListeners = new Set<() => void>();

function notifyInstallListeners() {
  installListeners.forEach((fn) => fn());
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    // Keep Chrome's own mini-infobar away — the site's banner is
    // the install entry point.
    event.preventDefault();
    deferredInstallPrompt = event as BeforeInstallPromptEvent;
    installStateKnown = true;
    notifyInstallListeners();
  });
  window.addEventListener("appinstalled", () => {
    appInstalled = true;
    deferredInstallPrompt = null;
    notifyInstallListeners();
  });
  // The service worker ships under non-.js names (a stray *.js
  // file in the build output would break the platform's
  // single-bundle client build), so try each candidate in turn —
  // root names first (their scope is the whole site), then the
  // assets/ copies — and keep whichever this host serves with a
  // JavaScript MIME type. Registration failing is not fatal: the
  // site keeps working, the banner just falls back to manual steps.
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      void (async () => {
        const candidates = ["./sw.JS", "./sw", "./assets/sw.JS", "./assets/sw"];
        for (const candidate of candidates) {
          try {
            await navigator.serviceWorker.register(candidate);
            return;
          } catch {
            // Not served (or not served as JavaScript) — try next.
          }
        }
      })();
    });
  }
}

function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    // iOS Safari's home-screen mode flag.
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
      true
  );
}

type InstallPlatform = "ios" | "android" | "desktop";

function detectInstallPlatform(): InstallPlatform {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  if (/android/i.test(ua)) return "android";
  return "desktop";
}

const INSTALL_DISMISS_KEY = "vd-install-dismissed-at";
const INSTALL_DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

function usePwaInstall() {
  const [, setTick] = useState(0);
  const [standalone, setStandalone] = useState(isStandaloneDisplay);
  const [dismissedAt, setDismissedAt] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(INSTALL_DISMISS_KEY) ?? 0) || 0;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    const onChange = () => {
      setTick((t) => t + 1);
      setStandalone(isStandaloneDisplay());
    };
    installListeners.add(onChange);
    const mq = window.matchMedia("(display-mode: standalone)");
    mq.addEventListener?.("change", onChange);
    return () => {
      installListeners.delete(onChange);
      mq.removeEventListener?.("change", onChange);
    };
  }, []);

  const dismiss = () => {
    const now = Date.now();
    setDismissedAt(now);
    try {
      localStorage.setItem(INSTALL_DISMISS_KEY, String(now));
    } catch {
      // Private mode — the banner just comes back next visit.
    }
  };

  const recentlyDismissed =
    dismissedAt > 0 && Date.now() - dismissedAt < INSTALL_DISMISS_MS;

  return {
    // The banner shows only in a browser tab (never inside the
    // installed app itself), until the app is installed, and not
    // again for a week after the visitor closes it.
    showBanner: !standalone && !appInstalled && !recentlyDismissed,
    // True when the site is running as the installed app — the
    // download progress card + download notifications are the
    // installed app's extra surface (the browser tab keeps the
    // site's existing behaviour, where the browser's own download
    // bar is the progress UI).
    standalone,
    canPrompt: deferredInstallPrompt != null,
    promptSeen: installStateKnown,
    platform: detectInstallPlatform(),
    dismiss,
    async promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
      const promptEvent = deferredInstallPrompt;
      if (!promptEvent) return "unavailable";
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") {
        deferredInstallPrompt = null;
        notifyInstallListeners();
      }
      return choice.outcome;
    },
  };
}

// ---------------------------------------------------------------------------
// Download notifications (installed app): while a file is being
// prepared, a notification carrying the app icon and the file name
// shows the live % and speed; when the file lands it is replaced by
// "Download complete — tap to open" (tapping focuses the app, where
// the Open button hands over the file). Shown through the service
// worker registration when there is one (that is what makes it an
// app notification), falling back to a page-level Notification.
// Permission is asked on the Download tap itself — a user gesture —
// and a denied permission simply means no notifications; the
// in-app progress card still shows everything.
// ---------------------------------------------------------------------------

async function requestNotificationPermission(): Promise<void> {
  try {
    if ("Notification" in window && Notification.permission === "default") {
      await Notification.requestPermission();
    }
  } catch {
    // Browser refused to ask — notifications stay off, nothing breaks.
  }
}

async function showAppNotification(
  title: string,
  body: string,
  tag: string,
  silent: boolean,
): Promise<void> {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  let icon = "./icons/icon-192.png";
  try {
    icon = new URL("./icons/icon-192.png", window.location.href).href;
  } catch {
    // Keep the relative path — the browser resolves it for us.
  }
  const options: NotificationOptions = { body, tag, silent, icon };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      await registration.showNotification(title, options);
      return;
    }
  } catch {
    // Fall through to the page-level Notification.
  }
  try {
    new Notification(title, options);
  } catch {
    // Notifications unavailable in this browser — the in-app
    // progress card still shows the download's live state.
  }
}

function AppLogoMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <path
        fill="#16a34a"
        d="M7.2 18.2a4.9 4.9 0 0 1-.6-9.74 6.1 6.1 0 0 1 11.83 1.28A4.3 4.3 0 0 1 17.6 18.2H7.2z"
      />
      <path
        d="M12 9.6v5M9.9 12.7 12 14.8l2.1-2.1M9.4 16.9h5.2"
        fill="none"
        stroke="#fff"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function InstallBanner({
  siteTitle,
  canPrompt,
  onInstall,
  onShowSteps,
  onDismiss,
}: {
  siteTitle: string;
  canPrompt: boolean;
  onInstall: () => void;
  onShowSteps: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      role="region"
      aria-label={`Install ${siteTitle} as an app`}
      className="toast-in fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-xl px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="card-hero flex items-center gap-3 rounded-3xl p-3.5">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)]">
          <AppLogoMark size={30} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-base font-extrabold leading-tight">
            Install the {siteTitle} app
          </p>
          <p className="mt-0.5 text-sm leading-snug text-[var(--dim)]">
            Add it to your home screen — opens like an app, always up to date.
          </p>
        </div>
        <button
          type="button"
          onClick={canPrompt ? onInstall : onShowSteps}
          className="btn-primary shrink-0 rounded-xl px-4 py-2.5 text-base font-extrabold"
        >
          Install
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss the install banner"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--dim)] transition hover:bg-[var(--accent-soft)]"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
            <path d="M5 5l14 14M19 5L5 19" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function InstallStepsModal({
  siteTitle,
  platform,
  onClose,
}: {
  siteTitle: string;
  platform: InstallPlatform;
  onClose: () => void;
}) {
  const steps: { title: string; text: string }[] =
    platform === "ios"
      ? [
          {
            title: "Tap the Share button",
            text: "In Safari, tap the Share icon (the square with an arrow pointing up) in the toolbar.",
          },
          {
            title: "Tap “Add to Home Screen”",
            text: "Scroll down the share sheet and tap Add to Home Screen.",
          },
          {
            title: "Tap “Add”",
            text: `${siteTitle} appears on your home screen with its green icon — tap it any time to open the downloader like an app.`,
          },
        ]
      : platform === "android"
        ? [
            {
              title: "Open the browser menu",
              text: "Tap the ⋮ menu button at the top-right of Chrome (or your browser).",
            },
            {
              title: "Tap “Install app” or “Add to Home screen”",
              text: "Both do the same thing — the wording depends on your browser.",
            },
            {
              title: "Confirm with “Install” / “Add”",
              text: `${siteTitle} lands on your home screen with its green icon and opens like a normal app.`,
            },
          ]
        : [
            {
              title: "Look for the install icon",
              text: "In Chrome or Edge, click the install icon at the right end of the address bar.",
            },
            {
              title: "Or open the browser menu",
              text: "Choose “Install Video Downloader” / “Add to Home screen” from the ⋮ menu.",
            },
            {
              title: "Confirm the install",
              text: `${siteTitle} gets its own icon and window, and stays up to date with the website automatically.`,
            },
          ];
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={`How to install ${siteTitle}`}
      onClick={onClose}
    >
      <div
        className="card-hero w-full max-w-md rounded-3xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)]">
            <AppLogoMark size={30} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg font-extrabold leading-tight">
              Install {siteTitle}
            </h2>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              Three quick steps — no app store, no APK file.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the install steps"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--dim)] transition hover:bg-[var(--accent-soft)]"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5l14 14M19 5L5 19" />
            </svg>
          </button>
        </div>
        <ol className="mt-4 space-y-3">
          {steps.map((step, i) => (
            <li key={step.title} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-sm font-extrabold text-white">
                {i + 1}
              </span>
              <div className="min-w-0">
                <p className="text-base font-bold leading-snug">{step.title}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-[var(--dim)]">
                  {step.text}
                </p>
              </div>
            </li>
          ))}
        </ol>
        <button
          type="button"
          onClick={onClose}
          className="btn-primary mt-5 w-full rounded-xl px-4 py-3 text-base font-extrabold"
        >
          Got it
        </button>
      </div>
    </div>
  );
}

// Download progress card — the installed app's in-app download
// surface (standalone mode only; the browser tab keeps the site's
// existing behaviour). One row per download in flight or just
// finished: the app logo mark, the file name, a live progress bar
// with % and speed while it is being prepared, and — once the file
// is ready — a green "Download complete" line with an Open button
// that hands the file to the device, next to the browser's own
// download notification.
function DownloadStatusCard({
  downloads,
  speeds,
  onOpen,
}: {
  downloads: Download[];
  speeds: Record<number, number>;
  onOpen: (downloadId: number) => void;
}) {
  const rows = downloads.filter(
    (d) =>
      d.status === "downloading" ||
      d.status === "storing" ||
      d.status === "done" ||
      d.status === "failed",
  );
  if (rows.length === 0) return null;
  return (
    <div
      role="region"
      aria-label="Download progress"
      className="fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-xl px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="card-hero space-y-3.5 rounded-3xl p-4">
        {rows.map((d) => {
          const active = d.status === "downloading" || d.status === "storing";
          const pct = Math.max(0, Math.min(100, d.progress));
          const speed = speeds[d.id] ?? 0;
          const name = d.fileName || d.label;
          return (
            <div key={d.id}>
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)]">
                  <AppLogoMark size={22} />
                </span>
                <p className="min-w-0 flex-1 truncate text-base font-bold">
                  {name}
                </p>
                {d.status === "done" && (
                  <a
                    href={d.downloadUrl}
                    download={d.fileName}
                    onClick={() => onOpen(d.id)}
                    aria-label={`Open ${name}`}
                    className="btn-primary shrink-0 rounded-xl px-4 py-2 text-base font-extrabold"
                  >
                    Open
                  </a>
                )}
              </div>
              {active && (
                <>
                  <div className="snap-progress-track mt-2.5 h-[6px] overflow-hidden rounded-full">
                    <div
                      className="snap-progress-fill h-full rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-sm tabular-nums text-[var(--dim)]">
                    Downloading… {pct}%
                    {speed > 0 ? ` · ${formatSize(speed)}/s` : ""}
                  </p>
                </>
              )}
              {d.status === "done" && (
                <p className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-[var(--accent-deep)]">
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white">
                    <CheckIcon />
                  </span>
                  Download complete — tap Open to get the file
                </p>
              )}
              {d.status === "failed" && (
                <p className="mt-1.5 text-sm font-medium text-[var(--accent-deep)]">
                  {d.error || "Download failed — try again from the list above."}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TrashIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" />
    </svg>
  );
}

function FeatureIcon({ kind }: { kind: (typeof FEATURES)[number]["icon"] }) {
  const common = {
    width: 24,
    height: 24,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2.1,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (kind) {
    case "bolt":
      return (
        <svg {...common} fill="currentColor" stroke="none">
          <path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z" />
        </svg>
      );
    case "shield":
      return (
        <svg {...common}>
          <path d="M12 3l7 2.8v5.4c0 4.6-3 7.7-7 9.3-4-1.6-7-4.7-7-9.3V5.8L12 3z" />
          <path d="m9 11.6 2.2 2.2L15.4 9.6" />
        </svg>
      );
    case "quality":
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="2.5" />
          <path d="M7.5 15.5v-7M7.5 12h3M10.5 8.5v7M14 15.5c1.8 0 3-1.5 3-3.5s-1.2-3.5-3-3.5v7z" />
        </svg>
      );
    case "globe":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18" />
          <path d="M12 3a15 15 0 0 1 0 18" />
          <path d="M12 3a15 15 0 0 0 0 18" />
        </svg>
      );
  }
}

// Processing hourglass — Apple Liquid Glass style: frosted glass
// bulbs with a specular highlight, and the sand REALLY moves: it
// drains from the top bulb, streams through the neck, and the pile
// in the bottom bulb rises as it fills; then the glass flips and
// the cycle repeats. Animations live in theme.css (.hg-* classes).
function Hourglass({ size = 26 }: { size?: number }) {
  return (
    <svg
      width={size * 0.75}
      height={size}
      viewBox="0 0 48 64"
      className="hourglass shrink-0 drop-shadow-[0_2px_6px_rgba(0,0,0,0.25)]"
      aria-hidden="true"
    >
      <defs>
        <clipPath id="hgTopClip">
          <path d="M17 9 H31 C31 19 26.5 24 24 31 C21.5 24 17 19 17 9 Z" />
        </clipPath>
        <clipPath id="hgBotClip">
          <path d="M17 55 H31 C31 45 26.5 40 24 33 C21.5 40 17 45 17 55 Z" />
        </clipPath>
        <linearGradient id="hgGlass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="rgba(255,255,255,0.55)" />
          <stop offset="55%" stopColor="rgba(255,255,255,0.14)" />
          <stop offset="100%" stopColor="rgba(255,255,255,0.32)" />
        </linearGradient>
        <linearGradient id="hgSand" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffe9a8" />
          <stop offset="100%" stopColor="#ffb62e" />
        </linearGradient>
      </defs>
      <g className="hg-flip">
        <rect x="11" y="3" width="26" height="4.5" rx="2.25" fill="rgba(255,255,255,0.9)" />
        <rect x="11" y="56.5" width="26" height="4.5" rx="2.25" fill="rgba(255,255,255,0.9)" />
        <path d="M17 9 H31 C31 19 26.5 24 24 31 C21.5 24 17 19 17 9 Z" fill="url(#hgGlass)" stroke="rgba(255,255,255,0.95)" strokeWidth="1.8" />
        <path d="M17 55 H31 C31 45 26.5 40 24 33 C21.5 40 17 45 17 55 Z" fill="url(#hgGlass)" stroke="rgba(255,255,255,0.95)" strokeWidth="1.8" />
        <g clipPath="url(#hgTopClip)">
          <rect className="hg-sand-top" x="15" y="7" width="18" height="24" fill="url(#hgSand)" />
        </g>
        <rect className="hg-stream" x="23.2" y="30" width="1.6" height="6" rx="0.8" fill="#ffb62e" />
        <g clipPath="url(#hgBotClip)">
          <rect className="hg-sand-bottom" x="15" y="39" width="18" height="17" fill="url(#hgSand)" />
        </g>
        <path d="M19.5 11.5 C20 16 21.3 19.3 22.8 22.3" stroke="rgba(255,255,255,0.85)" strokeWidth="1.4" fill="none" strokeLinecap="round" />
      </g>
    </svg>
  );
}

function FormatRow({
  format,
  download,
  onDownload,
  onSaveTap,
  busy,
  adGateActive,
  onAdRequest,
  localBusy,
  localDone,
}: {
  format: Format;
  download: Download | undefined;
  onDownload: (formatDbId: number) => void;
  onSaveTap: (downloadId: number) => void;
  busy: boolean;
  adGateActive: boolean;
  onAdRequest: () => void;
  // Local-way state for this row (see handleRowDownload): the tap
  // first tries the visitor's own browser/IP for single-file
  // formats and falls back to the server job on the same tap if
  // that fails — one tap, one Download button, never a
  // second-step fallback button (owner's rule).
  localBusy?: boolean;
  localDone?: boolean;
}) {
  const is4k = (format.height ?? 0) >= 2160;
  // Download-click ad gate: the first tap shows the ad (when the
  // owner has switched it on in Admin); every later tap on this row
  // goes straight to the real download — it can never block twice.
  const [adSeen, setAdSeen] = useState(false);
  const gatedDownload = () => {
    if (adGateActive && !adSeen) {
      setAdSeen(true);
      onAdRequest();
      return;
    }
    onDownload(format.id);
  };
  const sizeText = format.filesizeExact ? formatSize(format.filesizeExact) : "";
  // While THIS row's file is being prepared, the row itself sparkles
  // (owner's rule) — no progress bar, no "Starting" text anywhere.
  // A local-way fetch in flight sparkles exactly the same way.
  const preparing =
    download?.status === "downloading" ||
    download?.status === "storing" ||
    !!localBusy;
  return (
    <li
      className={`fmt-row card-pop mb-2.5 flex items-center gap-3 rounded-[var(--radius)] px-4 py-3 last:mb-0 ${
        preparing ? "fmt-row-active" : ""
      }`}
    >
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-lg font-bold leading-snug">
          {format.label}
          {is4k && (
            <span className="badge-4k rounded-md px-2 py-0.5 text-xs font-extrabold uppercase tracking-wide">
              Ultra HD
            </span>
          )}
          {format.kind === "video" && !format.hasAudio && (
            <span className="rounded-md bg-[var(--warn-bg)] px-2 py-0.5 text-xs font-extrabold uppercase tracking-wide text-[var(--warn)]">
              Video (No Sound)
            </span>
          )}
        </p>
        {download?.status === "failed" && (
          <p className="mt-0.5 text-sm font-medium text-[var(--accent-deep)]">{download.error}</p>
        )}
        {download?.status === "expired" && (
          <p className="mt-0.5 text-sm font-medium text-[var(--dim)]">
            Expired — files are temporary. Get it again any time.
          </p>
        )}
        {download?.status === "done" && (
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {formatSize(download.sizeBytes)} · Ready
            {download.expiresAt ? ` · ${expiresIn(download.expiresAt)}` : ""}
          </p>
        )}
        {!download && localDone && (
          <p className="mt-0.5 text-sm font-medium text-[var(--accent-deep)]">
            Saved to your device
          </p>
        )}
      </div>
      <div className="w-[5.5rem] shrink-0 text-right text-base font-bold tabular-nums">
        {sizeText}
      </div>
      <div className="shrink-0">
        {!download && !localBusy && (
          <button
            type="button"
            onClick={gatedDownload}
            disabled={busy}
            aria-label={`Download ${format.label}`}
            className="btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-base font-bold disabled:opacity-50"
          >
            <DownloadIcon />
            Download
          </button>
        )}
        {/* While preparing: nothing here at all — the row's own
            sparkle/glow (fmt-row-active) is the only signal. No
            progress bar, no "Starting", no "Saving" (owner's rule).
            When ready: a plain Download link — the file goes straight
            to the browser's own download, never a "Save" prompt. */}
        {download?.status === "done" && (
          <a
            href={download.downloadUrl}
            download={download.fileName}
            onClick={() => onSaveTap(download.id)}
            className="btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-base font-bold"
          >
            <DownloadIcon />
            Download
          </a>
        )}
        {download?.status === "expired" && (
          <button
            type="button"
            onClick={gatedDownload}
            disabled={busy}
            className="rounded-xl border-2 border-[var(--accent)] px-4 py-2 text-base font-bold text-[var(--accent)] disabled:opacity-50"
          >
            Download
          </button>
        )}
        {download?.status === "failed" && (
          <button
            type="button"
            onClick={gatedDownload}
            disabled={busy}
            className="rounded-xl border-2 border-[var(--accent)] px-4 py-2 text-base font-bold text-[var(--accent)] disabled:opacity-50"
          >
            Retry
          </button>
        )}
      </div>
    </li>
  );
}

function PlatformLogo({ name }: { name: string }) {
  const common = { width: 18, height: 18, viewBox: "0 0 24 24", "aria-hidden": true } as const;
  switch (name) {
    case "Facebook":
      return (
        <svg {...common} fill="#1877F2">
          <path d="M13.6 21v-6.9h2.3l.4-2.9h-2.7V9.3c0-.8.3-1.4 1.5-1.4h1.3V5.3c-.3 0-1.1-.1-2.1-.1-2.1 0-3.6 1.3-3.6 3.7v2.3H8.4v2.9h2.3V21h2.9z" />
        </svg>
      );
    case "Instagram":
      return (
        <svg {...common} fill="none" stroke="#E1306C" strokeWidth="2">
          <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" />
          <circle cx="12" cy="12" r="3.8" />
          <circle cx="17" cy="7" r="0.6" fill="#E1306C" stroke="none" />
        </svg>
      );
    case "YouTube":
      return (
        <svg {...common}>
          <rect x="2.5" y="5.5" width="19" height="13" rx="3.5" fill="#FF0000" />
          <path d="M10.2 9.3v5.4l4.8-2.7-4.8-2.7z" fill="#fff" />
        </svg>
      );
    case "TikTok":
      return (
        <svg {...common} fill="currentColor">
          <path d="M16.6 3c.4 2.1 1.8 3.6 3.9 3.9v3c-1.5 0-2.9-.5-3.9-1.3v6.6c0 3.4-2.6 5.8-5.9 5.8-3.2 0-5.7-2.4-5.7-5.5 0-3.2 2.7-5.7 6-5.5v3.1c-1.5-.3-2.9.7-2.9 2.4 0 1.3 1 2.4 2.4 2.4 1.5 0 2.6-1.1 2.6-2.7V3h3.5z" />
        </svg>
      );
    case "X":
    case "X (Twitter)":
      return (
        <svg {...common} fill="currentColor">
          <path d="M4 3.5 10.9 13 4.3 20.5h2.4l5-5.7 4 5.7H20l-7.2-9.9 6.2-7.1h-2.4l-4.4 5L8.3 3.5H4z" />
        </svg>
      );
    case "Reddit":
      return (
        <svg {...common}>
          <circle cx="12" cy="13" r="8" fill="#FF4500" />
          <circle cx="9" cy="12" r="1.3" fill="#fff" />
          <circle cx="15" cy="12" r="1.3" fill="#fff" />
          <path d="M8.5 15.5c1 .8 2.2 1.2 3.5 1.2s2.5-.4 3.5-1.2" stroke="#fff" strokeWidth="1.4" fill="none" strokeLinecap="round" />
          <path d="M13.5 5.5 16 4l.5 2.5" stroke="#FF4500" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          <circle cx="17" cy="4" r="1.2" fill="#FF4500" />
        </svg>
      );
    case "SoundCloud":
      return (
        <svg {...common} fill="#FF5500">
          <rect x="3" y="10" width="1.8" height="6" rx="0.9" />
          <rect x="5.8" y="8" width="1.8" height="8" rx="0.9" />
          <rect x="8.6" y="9.5" width="1.8" height="6.5" rx="0.9" />
          <path d="M12 16.5h7.2a3.4 3.4 0 0 0 .6-6.7 5.4 5.4 0 0 0-7.8-1.6v8.3z" />
        </svg>
      );
    case "Vimeo":
      return (
        <svg {...common} fill="#17B3E8">
          <path d="M2.5 5h3.6L12 15.4 17.9 5h3.6L13.2 19h-2.4L2.5 5z" />
        </svg>
      );
    case "Dailymotion":
      return (
        <svg {...common} fill="#0A0A0A">
          <path d="M12.8 4.5v4.2a5 5 0 1 0 0 6.6V4.5h2.7V19h-2.7v-1.6a7 7 0 1 1 0-12.9z" transform="translate(-2 1)" />
        </svg>
      );
    case "Twitch":
      return (
        <svg {...common} fill="#9146FF">
          <path d="M5 3 3.5 7v13h5v2.5h2.6L13.6 20h3.9L21 16.4V3H5zm14 12.4-2.9 2.9h-4.4l-2.4 2.4v-2.4H5.6V5H19v10.4zM16 8.2v5h-1.9v-5H16zm-5.2 0v5H8.9v-5h1.9z" />
        </svg>
      );
    case "Bilibili":
      return (
        <svg {...common} fill="#00A1D6">
          <path d="M8.2 3.2 12 6l3.8-2.8 1 1.4L13.9 7h3.6A3.5 3.5 0 0 1 21 10.5v6A3.5 3.5 0 0 1 17.5 20h-11A3.5 3.5 0 0 1 3 16.5v-6A3.5 3.5 0 0 1 6.5 7h3.6L7.2 4.6l1-1.4zM6.5 9A1.5 1.5 0 0 0 5 10.5v6A1.5 1.5 0 0 0 6.5 18h11a1.5 1.5 0 0 0 1.5-1.5v-6A1.5 1.5 0 0 0 17.5 9h-11zM8.8 11.2a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8zm6.4 0a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8z" />
        </svg>
      );
    case "Pinterest":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9.5" fill="#E60023" />
          <path d="M12 5.8c-3.3 0-5.4 2.4-5.4 5 0 1.5.6 2.8 1.8 3.4.2.1.3 0 .3-.1l.2-.9c0-.2 0-.2-.1-.4-.3-.4-.5-1-.5-1.8 0-2.3 1.7-4.3 4.5-4.3 2.4 0 4 1.5 4 3.6 0 2.7-1.2 5-3 5-1 0-1.7-.8-1.5-1.8.3-1.2.8-2.4.8-3.3 0-.8-.4-1.4-1.3-1.4-1 0-1.8.9-1.8 2 0 .7.2 1.2.2 1.2l-1 4.1c-.3 1.2-.2 2.7-.1 2.9.1.1.2.1.3 0 .1-.2 1.6-2 2.1-3.8l.6-2.3c.4.8 1.7 1.5 3 1.5 4 0 6.7-3.6 6.7-8.5 0-3.7-2.7-6.9-7.5-6.9z" fill="#fff" />
        </svg>
      );
    case "Streamable":
      return (
        <svg {...common}>
          <rect x="2.5" y="4.5" width="19" height="15" rx="4" fill="#3D8BFF" />
          <path d="M10 8.8v6.4l5.6-3.2L10 8.8z" fill="#fff" />
        </svg>
      );
    default:
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M10 8.8v6.4l5.4-3.2L10 8.8z" fill="currentColor" stroke="none" />
        </svg>
      );
  }
}

function PhoneIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
      <path d="M11 18.5h2" />
    </svg>
  );
}

function PlayIconSmall() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M6 4.8v14.4c0 .9 1 1.5 1.8 1L20 13a1.2 1.2 0 0 0 0-2L7.8 3.9C7 3.4 6 4 6 4.8z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m4.5 12.5 5 5 10-11" />
    </svg>
  );
}

function AdSlot({ slot, label }: { slot: AdSlotData; label: string }) {
  if (slot.enabled && slot.code.trim()) {
    return (
      <div
        className="overflow-hidden rounded-[var(--radius)]"
        aria-label={`Advertisement, ${label} slot`}
        dangerouslySetInnerHTML={{ __html: slot.code }}
      />
    );
  }
  return (
    <div
      className="ad-slot flex h-24 flex-col items-center justify-center rounded-[var(--radius)] px-4 text-center"
      aria-label={`Advertisement placeholder, ${label} slot, currently off`}
    >
      <span className="text-xs font-extrabold uppercase tracking-[0.22em]">Advertisement</span>
      <span className="mt-1 text-sm font-medium">
        {label} ad slot — placeholder, currently off
      </span>
    </div>
  );
}

// Headline with the "TikTok" keyword highlighted in our green
// (owner's rule: green used widely, including the headline).
function HeadlineText({ text }: { text: string }) {
  const parts = text.split("TikTok");
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && <span className="text-[var(--accent)]">TikTok</span>}
          {part}
        </span>
      ))}
    </>
  );
}

function detectPlatform(raw: string): string | null {
  const u = raw.toLowerCase();
  if (/youtube\.com|youtu\.be/.test(u)) return "YouTube";
  if (/tiktok\.com/.test(u)) return "TikTok";
  if (/facebook\.com|fb\.watch|fb\.com/.test(u)) return "Facebook";
  if (/instagram\.com/.test(u)) return "Instagram";
  if (/twitter\.com|x\.com/.test(u)) return "X";
  if (/vimeo\.com/.test(u)) return "Vimeo";
  if (/dailymotion\.com|dai\.ly/.test(u)) return "Dailymotion";
  if (/reddit\.com/.test(u)) return "Reddit";
  if (/soundcloud\.com/.test(u)) return "SoundCloud";
  if (/twitch\.tv/.test(u)) return "Twitch";
  if (/bilibili\.com|bilibili\.tv|biliintl\.com|b23\.tv/.test(u)) return "Bilibili";
  if (/pinterest\.|pin\.it/.test(u)) return "Pinterest";
  if (/streamable\.com/.test(u)) return "Streamable";
  return null;
}

// The install section (owner's call, supersedes the old Android
// APK promo that sat in this slot): this website installs itself
// as an app on the visitor's home screen through the PWA system —
// the browser's own install prompt when one is available, the
// manual Add to Home Screen steps when it isn't, and an "already
// installed" state when the site is already running as the app.
// The APK files themselves still live on the Download page; only
// this promo slot changed.
function InstallPromo({
  settings,
  canPrompt,
  standalone,
  onInstall,
  onShowSteps,
}: {
  settings: Settings;
  canPrompt: boolean;
  standalone: boolean;
  onInstall: () => void;
  onShowSteps: () => void;
}) {
  return (
    <section
      className="app-panel rise rise-4 mx-auto mt-10 max-w-2xl overflow-hidden rounded-[var(--radius)] p-6 text-left text-white sm:p-8"
      aria-label="Install the app"
    >
      <div className="flex items-start gap-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)] shadow-lg">
          <AppLogoMark size={34} />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-extrabold leading-tight">
            Install {settings.siteTitle} as an app
          </h2>
          <p className="mt-1.5 text-base leading-relaxed text-white/75">
            Put this site on your home screen — it opens full-screen like a
            real app, with its own icon and download notifications. No app
            store, no big download, and it's always the latest version.
          </p>
        </div>
      </div>
      <ul className="mt-5 grid grid-cols-1 gap-2 text-base font-semibold sm:grid-cols-3">
        {["Home-screen icon", "Opens like an app", "Always up to date"].map((t) => (
          <li key={t} className="flex items-center gap-2">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white">
              <CheckIcon />
            </span>
            {t}
          </li>
        ))}
      </ul>
      <div className="mt-6">
        {standalone ? (
          <p className="flex items-center gap-2.5 rounded-xl border border-white/25 px-5 py-3.5 text-base font-bold">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white">
              <CheckIcon />
            </span>
            You're using the installed app right now — find it on your home
            screen any time.
          </p>
        ) : (
          <button
            type="button"
            onClick={canPrompt ? onInstall : onShowSteps}
            className="btn-primary flex w-full items-center justify-center gap-3 rounded-xl px-5 py-3"
          >
            <DownloadIcon />
            <span className="text-left leading-tight">
              <span className="block text-xs font-semibold uppercase tracking-wide opacity-85">
                Add to Home Screen — free
              </span>
              <span className="block text-lg font-extrabold">Install the app</span>
            </span>
          </button>
        )}
      </div>
      <p className="mt-4 text-sm text-white/55">
        Prefer the Android APK file instead? It's still available on the
        Download page.
      </p>
    </section>
  );
}

const SUPPORTED_MAJOR = [
  "YouTube",
  "TikTok",
  "Instagram",
  "Facebook",
  "X (Twitter)",
  "Reddit",
  "SoundCloud",
  "Vimeo",
  "Dailymotion",
  "Twitch",
  "Bilibili",
  "Pinterest",
  "Streamable",
];

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${
        checked ? "bg-[var(--accent)]" : "bg-[var(--border)]"
      }`}
    >
      <span
        className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${
          checked ? "left-7" : "left-1"
        }`}
      />
    </button>
  );
}

function AdminPanel({
  settings,
  onClose,
}: {
  settings: Settings;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem("vd-admin-token") ?? "";
    } catch {
      return "";
    }
  });
  const [authError, setAuthError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwMessage, setPwMessage] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [form, setForm] = useState({
    siteTitle: settings.siteTitle,
    siteDescription: settings.siteDescription,
    homepageHeadline: settings.homepageHeadline,
    appButtonText: settings.appButtonText,
    apkUrl: settings.apkUrl,
    playStoreUrl: settings.playStoreUrl,
    donateUrl: settings.donateUrl,
    seoTitle: settings.seoTitle,
    seoDescription: settings.seoDescription,
    seoKeywords: settings.seoKeywords,
    adTopEnabled: settings.adTop.enabled,
    adTopCode: settings.adTop.code,
    adMiddleEnabled: settings.adMiddle.enabled,
    adMiddleCode: settings.adMiddle.code,
    adBottomEnabled: settings.adBottom.enabled,
    adBottomCode: settings.adBottom.code,
    adDownloadEnabled: settings.adDownload.enabled,
    adDownloadCode: settings.adDownload.code,
    adminPath: settings.adminPath,
  });

  useEffect(() => {
    setForm({
      siteTitle: settings.siteTitle,
      siteDescription: settings.siteDescription,
      homepageHeadline: settings.homepageHeadline,
      appButtonText: settings.appButtonText,
      apkUrl: settings.apkUrl,
      playStoreUrl: settings.playStoreUrl,
      donateUrl: settings.donateUrl,
      seoTitle: settings.seoTitle,
      seoDescription: settings.seoDescription,
      seoKeywords: settings.seoKeywords,
      adTopEnabled: settings.adTop.enabled,
      adTopCode: settings.adTop.code,
      adMiddleEnabled: settings.adMiddle.enabled,
      adMiddleCode: settings.adMiddle.code,
      adBottomEnabled: settings.adBottom.enabled,
      adBottomCode: settings.adBottom.code,
      adDownloadEnabled: settings.adDownload.enabled,
      adDownloadCode: settings.adDownload.code,
      adminPath: settings.adminPath,
    });
  }, [settings]);

  const storeToken = (t: string) => {
    setToken(t);
    try {
      if (t) sessionStorage.setItem("vd-admin-token", t);
      else sessionStorage.removeItem("vd-admin-token");
    } catch {
      // Session storage unavailable; the token still works for this view.
    }
  };

  const setupMut = useMutation({
    mutationFn: (pw: string) => api.setupAdminPassword({ password: pw }),
    onSuccess: (data) => {
      if (!data.ok) {
        setAuthError(data.error);
        return;
      }
      setAuthError("");
      setPassword("");
      setConfirmPassword("");
      storeToken(data.token);
      void queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: () => setAuthError("Something went wrong — please try again."),
  });

  const loginMut = useMutation({
    mutationFn: (pw: string) => api.adminLogin({ password: pw }),
    onSuccess: (data) => {
      if (!data.ok) {
        setAuthError(data.error);
        return;
      }
      setAuthError("");
      setPassword("");
      storeToken(data.token);
    },
    onError: () => setAuthError("Something went wrong — please try again."),
  });

  const saveMut = useMutation({
    mutationFn: () => api.updateSettings({ token, ...form }),
    onSuccess: (data) => {
      if (!data.ok) {
        setSaveMessage(data.error);
        if (data.error.includes("log in")) storeToken("");
        return;
      }
      setSaveMessage("Saved — the website is updated now.");
      // If the admin address was renamed while it is open in the
      // address bar, move the bar to the new name so it keeps
      // pointing at this page (the old name stops working).
      const h = window.location.hash;
      if (h.startsWith("#/") && !h.startsWith("#/blog")) {
        window.history.replaceState(
          null,
          "",
          `#/${form.adminPath.trim().toLowerCase()}`,
        );
      }
      void queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: () => setSaveMessage("Couldn't save — please try again."),
  });

  const pwMut = useMutation({
    mutationFn: (pw: string) =>
      api.changeAdminPassword({ token, newPassword: pw }),
    onSuccess: (data) => {
      if (!data.ok) {
        setPwMessage(data.error);
        if (data.error.includes("log in")) storeToken("");
        return;
      }
      setNewPassword("");
      storeToken(data.token);
      setPwMessage("Password changed.");
    },
    onError: () => setPwMessage("Couldn't change the password — try again."),
  });

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const adSlotEditor = (
    label: string,
    enabledKey: "adTopEnabled" | "adMiddleEnabled" | "adBottomEnabled" | "adDownloadEnabled",
    codeKey: "adTopCode" | "adMiddleCode" | "adBottomCode" | "adDownloadCode",
    codeField:
      | typeof FIELDS.updateSettings.adTopCode
      | typeof FIELDS.updateSettings.adMiddleCode
      | typeof FIELDS.updateSettings.adBottomCode
      | typeof FIELDS.updateSettings.adDownloadCode,
  ) => (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-base font-bold">{label} ad slot</p>
        <Toggle
          checked={form[enabledKey]}
          onChange={(v) => set(enabledKey, v)}
          label={`${label} ad slot on or off`}
        />
      </div>
      <label className="mt-3 block text-sm font-semibold text-[var(--dim)]" htmlFor={`ad-${codeKey}`}>
        Ad code / unit ID
      </label>
      <textarea
        id={`ad-${codeKey}`}
        {...codeField}
        rows={3}
        value={form[codeKey]}
        onChange={(e) => set(codeKey, e.target.value)}
        placeholder="Paste the ad code or unit ID here"
        className="field mt-1 font-mono text-sm"
      />
      <p className="mt-1.5 text-sm text-[var(--dim)]">
        {form[enabledKey]
          ? "On — the code above shows on the website."
          : "Off — the website shows a labelled placeholder instead."}
      </p>
    </div>
  );

  return (
    <main className="relative mx-auto w-full max-w-2xl px-4 pb-16 pt-10">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-extrabold">Admin</h1>
        <button
          type="button"
          onClick={onClose}
          className="btn-glass rounded-xl px-4 py-2.5 text-base font-bold"
        >
          ← Back to site
        </button>
      </div>

      {!settings.adminConfigured && (
        <section className="card-hero mt-6 rounded-[var(--radius)] p-6">
          <h2 className="font-display text-xl font-bold">Set your admin password</h2>
          <p className="mt-1.5 text-base leading-relaxed text-[var(--dim)]">
            This is the first time the Admin page is opened. Choose a password
            — it is stored securely on the server, and you'll use it to log in
            here from now on.
          </p>
          <label className="mt-4 block text-sm font-semibold text-[var(--dim)]" htmlFor="admin-new-password">
            New password (at least 6 characters)
          </label>
          <input
            id="admin-new-password"
            type="password"
            autoComplete="new-password"
            {...FIELDS.setupAdminPassword.password}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="field mt-1"
          />
          <label className="mt-3 block text-sm font-semibold text-[var(--dim)]" htmlFor="admin-confirm-password">
            Type it again
          </label>
          <input
            id="admin-confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="field mt-1"
          />
          {authError && (
            <p role="alert" className="mt-3 text-base font-medium text-[var(--accent)]">
              {authError}
            </p>
          )}
          <button
            type="button"
            disabled={setupMut.isPending}
            onClick={() => {
              if (password.length < 6) {
                setAuthError("Password needs at least 6 characters.");
                return;
              }
              if (password !== confirmPassword) {
                setAuthError("The two passwords don't match.");
                return;
              }
              setAuthError("");
              setupMut.mutate(password);
            }}
            className="btn-primary mt-4 rounded-xl px-6 py-3 text-base font-bold disabled:opacity-60"
          >
            {setupMut.isPending ? "Saving…" : "Set password & log in"}
          </button>
        </section>
      )}

      {settings.adminConfigured && !token && (
        <section className="card-hero mt-6 rounded-[var(--radius)] p-6">
          <h2 className="font-display text-xl font-bold">Log in</h2>
          <p className="mt-1.5 text-base text-[var(--dim)]">
            Enter the admin password to edit the site.
          </p>
          <label className="mt-4 block text-sm font-semibold text-[var(--dim)]" htmlFor="admin-login-password">
            Admin password
          </label>
          <input
            id="admin-login-password"
            type="password"
            autoComplete="current-password"
            {...FIELDS.adminLogin.password}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && password) loginMut.mutate(password);
            }}
            className="field mt-1"
          />
          {authError && (
            <p role="alert" className="mt-3 text-base font-medium text-[var(--accent)]">
              {authError}
            </p>
          )}
          <button
            type="button"
            disabled={loginMut.isPending || !password}
            onClick={() => loginMut.mutate(password)}
            className="btn-primary mt-4 rounded-xl px-6 py-3 text-base font-bold disabled:opacity-60"
          >
            {loginMut.isPending ? "Checking…" : "Log in"}
          </button>
        </section>
      )}

      {settings.adminConfigured && token && (
        <>
          <section className="card-hero mt-6 rounded-[var(--radius)] p-6">
            <h2 className="font-display text-xl font-bold">Site & app</h2>
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="set-title">
                  Site / app title
                </label>
                <input
                  id="set-title"
                  type="text"
                  {...FIELDS.updateSettings.siteTitle}
                  value={form.siteTitle}
                  onChange={(e) => set("siteTitle", e.target.value)}
                  className="field mt-1"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="set-desc">
                  Description / tagline
                </label>
                <textarea
                  id="set-desc"
                  {...FIELDS.updateSettings.siteDescription}
                  rows={3}
                  value={form.siteDescription}
                  onChange={(e) => set("siteDescription", e.target.value)}
                  className="field mt-1"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="set-headline">
                  Homepage headline
                </label>
                <input
                  id="set-headline"
                  type="text"
                  {...FIELDS.updateSettings.homepageHeadline}
                  value={form.homepageHeadline}
                  onChange={(e) => set("homepageHeadline", e.target.value)}
                  className="field mt-1"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="set-appbtn">
                  App download button text
                </label>
                <input
                  id="set-appbtn"
                  type="text"
                  {...FIELDS.updateSettings.appButtonText}
                  value={form.appButtonText}
                  onChange={(e) => set("appButtonText", e.target.value)}
                  className="field mt-1"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="set-apk">
                  APK download link
                </label>
                <input
                  id="set-apk"
                  type="text"
                  inputMode="url"
                  {...FIELDS.updateSettings.apkUrl}
                  value={form.apkUrl}
                  onChange={(e) => set("apkUrl", e.target.value)}
                  placeholder="VideoDownloader-1.1.0-release.apk or a full https:// link"
                  className="field mt-1"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="set-play">
                  Play Store link
                </label>
                <input
                  id="set-play"
                  type="text"
                  inputMode="url"
                  {...FIELDS.updateSettings.playStoreUrl}
                  value={form.playStoreUrl}
                  onChange={(e) => set("playStoreUrl", e.target.value)}
                  placeholder="Leave empty to show “Coming soon on Google Play”"
                  className="field mt-1"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="set-donate">
                  Donation link (Donate page button)
                </label>
                <input
                  id="set-donate"
                  type="text"
                  inputMode="url"
                  {...FIELDS.updateSettings.donateUrl}
                  value={form.donateUrl}
                  onChange={(e) => set("donateUrl", e.target.value)}
                  placeholder="Leave empty to show “coming soon” on the Donate page"
                  className="field mt-1"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="set-adminpath">
                  Admin URL name
                </label>
                <input
                  id="set-adminpath"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  {...FIELDS.updateSettings.adminPath}
                  value={form.adminPath}
                  onChange={(e) => set("adminPath", e.target.value)}
                  placeholder="admin"
                  className="field mt-1"
                />
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
                  The Admin page opens at your site address +{" "}
                  <span className="font-semibold text-[var(--text)]">
                    /{form.adminPath.trim().toLowerCase() || "admin"}
                  </span>{" "}
                  — for example yoursite.com/
                  {form.adminPath.trim().toLowerCase() || "admin"}. Pick a
                  name only you know: after you save, the old name stops
                  working and only the new one opens Admin. Letters,
                  numbers and dashes, 2–40 characters. Your password is
                  still asked for on the page, exactly as before.
                </p>
              </div>
            </div>

            <h3 className="font-display mt-7 text-lg font-bold">Search &amp; SEO (Google)</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
              These are what Google shows for this site in search results
              and what appears when the link is shared. They are written
              for the searches people type — free online Facebook video
              downloader, YouTube video downloader, and the same for the
              other platforms. Edit them here and they apply to the site
              as soon as you save.
            </p>
            <div className="mt-3 space-y-4">
              <div>
                <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="set-seo-title">
                  Search result title (page title)
                </label>
                <input
                  id="set-seo-title"
                  type="text"
                  {...FIELDS.updateSettings.seoTitle}
                  value={form.seoTitle}
                  onChange={(e) => set("seoTitle", e.target.value)}
                  className="field mt-1"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="set-seo-desc">
                  Search result description (meta description)
                </label>
                <textarea
                  id="set-seo-desc"
                  {...FIELDS.updateSettings.seoDescription}
                  rows={3}
                  value={form.seoDescription}
                  onChange={(e) => set("seoDescription", e.target.value)}
                  className="field mt-1"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="set-seo-keywords">
                  Keywords (comma-separated)
                </label>
                <textarea
                  id="set-seo-keywords"
                  {...FIELDS.updateSettings.seoKeywords}
                  rows={3}
                  value={form.seoKeywords}
                  onChange={(e) => set("seoKeywords", e.target.value)}
                  className="field mt-1"
                />
              </div>
            </div>

            <h3 className="font-display mt-7 text-lg font-bold">Ad slots</h3>
            <div className="mt-3 space-y-3">
              {adSlotEditor("Top", "adTopEnabled", "adTopCode", FIELDS.updateSettings.adTopCode)}
              {adSlotEditor("Middle", "adMiddleEnabled", "adMiddleCode", FIELDS.updateSettings.adMiddleCode)}
              {adSlotEditor("Bottom", "adBottomEnabled", "adBottomCode", FIELDS.updateSettings.adBottomCode)}
              {adSlotEditor("Download-click", "adDownloadEnabled", "adDownloadCode", FIELDS.updateSettings.adDownloadCode)}
              <p className="text-sm leading-relaxed text-[var(--dim)]">
                Download-click ad: when on, the first tap on any Download
                button shows this ad; the visitor goes back and taps Download
                again to start the real download. Off by default — it only
                appears once you switch it on and paste ad code.
              </p>
            </div>

            {saveMessage && (
              <p role="status" className="mt-4 text-base font-medium text-[var(--accent-deep)]">
                {saveMessage}
              </p>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={saveMut.isPending}
                onClick={() => {
                  setSaveMessage("");
                  saveMut.mutate();
                }}
                className="btn-primary rounded-xl px-6 py-3 text-base font-bold disabled:opacity-60"
              >
                {saveMut.isPending ? "Saving…" : "Save changes"}
              </button>
              <button
                type="button"
                onClick={() => storeToken("")}
                className="btn-glass rounded-xl px-5 py-3 text-base font-bold"
              >
                Log out
              </button>
            </div>
          </section>

          <AdminBlogSection token={token} />

          <section className="card-pop mt-5 rounded-[var(--radius)] p-6">
            <h2 className="font-display text-xl font-bold">Change password</h2>
            <label className="mt-3 block text-sm font-semibold text-[var(--dim)]" htmlFor="admin-change-password">
              New password (at least 6 characters)
            </label>
            <input
              id="admin-change-password"
              type="password"
              autoComplete="new-password"
              {...FIELDS.changeAdminPassword.newPassword}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="field mt-1"
            />
            {pwMessage && (
              <p role="status" className="mt-3 text-base font-medium text-[var(--accent-deep)]">
                {pwMessage}
              </p>
            )}
            <button
              type="button"
              disabled={pwMut.isPending || newPassword.length < 6}
              onClick={() => {
                setPwMessage("");
                pwMut.mutate(newPassword);
              }}
              className="mt-4 rounded-xl border-2 border-[var(--accent)] px-5 py-2.5 text-base font-bold text-[var(--accent)] disabled:opacity-50"
            >
              {pwMut.isPending ? "Changing…" : "Change password"}
            </button>
          </section>
        </>
      )}
    </main>
  );
}

// Blog publisher inside the Admin page: write a post (e.g. for each
// site update) and it appears on the public Blog page immediately.
// Existing posts are listed with a delete button.
function AdminBlogSection({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [tag, setTag] = useState("Update");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [message, setMessage] = useState("");
  const [formError, setFormError] = useState("");

  const postsQuery = useQuery({
    queryKey: ["blogPosts"],
    queryFn: () => api.listBlogPosts({}),
  });
  const posts = postsQuery.data?.posts ?? [];

  const publishMut = useMutation({
    mutationFn: () =>
      api.createBlogPost({ token, tag: tag.trim(), title: title.trim(), body: body.trim() }),
    onSuccess: (data) => {
      if (!data.ok) {
        setMessage(data.error);
        return;
      }
      setTitle("");
      setBody("");
      setMessage("Published — the post is live on the Blog now, on its own page.");
      void queryClient.invalidateQueries({ queryKey: ["blogPosts"] });
    },
    onError: () => setMessage("Couldn't publish — please try again."),
  });

  const deleteMut = useMutation({
    mutationFn: (postId: number) => api.deleteBlogPost({ token, postId }),
    onSuccess: (data) => {
      if (!data.ok) {
        setMessage(data.error);
        return;
      }
      setMessage("Post deleted.");
      void queryClient.invalidateQueries({ queryKey: ["blogPosts"] });
    },
    onError: () => setMessage("Couldn't delete — please try again."),
  });

  return (
    <section className="card-pop mt-5 rounded-[var(--radius)] p-6">
      <h2 className="font-display text-xl font-bold">Blog posts</h2>
      <p className="mt-1.5 text-base leading-relaxed text-[var(--dim)]">
        Post every update here — it appears on the Blog right away as
        its own post page, with its own title and address, and
        visitors can reply under it.
      </p>
      <div className="mt-4 space-y-4">
        <div>
          <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="blog-title">
            Post title
          </label>
          <input
            id="blog-title"
            type="text"
            {...FIELDS.createBlogPost.title}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="What's new?"
            className="field mt-1"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="blog-body">
            Post text
          </label>
          <textarea
            id="blog-body"
            {...FIELDS.createBlogPost.body}
            rows={6}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={"Write the update here.\n\nLeave a blank line between paragraphs."}
            className="field mt-1"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor="blog-tag">
            Label (optional — “Update” is fine)
          </label>
          <input
            id="blog-tag"
            type="text"
            {...FIELDS.createBlogPost.tag}
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            className="field mt-1"
          />
        </div>
      </div>
      {formError && (
        <p role="alert" className="mt-3 text-base font-medium text-[var(--accent)]">
          {formError}
        </p>
      )}
      {message && (
        <p role="status" className="mt-3 text-base font-medium text-[var(--accent-deep)]">
          {message}
        </p>
      )}
      <button
        type="button"
        disabled={publishMut.isPending}
        onClick={() => {
          if (!title.trim()) {
            setFormError("Give the post a title first.");
            return;
          }
          if (!body.trim()) {
            setFormError("Write the post text first.");
            return;
          }
          setFormError("");
          setMessage("");
          publishMut.mutate();
        }}
        className="btn-primary mt-4 rounded-xl px-6 py-3 text-base font-bold disabled:opacity-60"
      >
        {publishMut.isPending ? "Publishing…" : "Publish post"}
      </button>

      {posts.length > 0 && (
        <div className="mt-6 border-t border-[var(--border)] pt-4">
          <h3 className="font-display text-lg font-bold">Published posts</h3>
          <ul className="mt-3 space-y-2.5">
            {posts.map((post) => (
              <li
                key={post.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3"
              >
                <span className="min-w-0">
                  <span className="block truncate text-base font-bold">{post.title}</span>
                  <span className="block text-sm text-[var(--dim)]">
                    {post.tag} ·{" "}
                    {new Date(post.createdAt).toLocaleDateString(undefined, {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={deleteMut.isPending}
                  onClick={() => {
                    setMessage("");
                    deleteMut.mutate(post.id);
                  }}
                  aria-label={`Delete blog post “${post.title}”`}
                  className="shrink-0 rounded-lg border-2 border-[var(--accent)] px-3.5 py-1.5 text-sm font-bold text-[var(--accent)] disabled:opacity-50"
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// Reply thread under one blog article: anyone can reply with a name
// and a message — no account. Replies render straight from the
// query, so a new reply shows as soon as it is saved.
function BlogReplies({ postKey }: { postKey: string }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [formError, setFormError] = useState("");

  const repliesQuery = useQuery({
    queryKey: ["blogReplies", postKey],
    queryFn: () => api.listBlogReplies({ postKey }),
  });
  const replies = repliesQuery.data?.replies ?? [];

  const replyMut = useMutation({
    mutationFn: () =>
      api.addBlogReply({ postKey, name: name.trim(), body: text.trim() }),
    onSuccess: (data) => {
      if (!data.ok) {
        setFormError(data.error);
        return;
      }
      setText("");
      setFormError("");
      void queryClient.invalidateQueries({ queryKey: ["blogReplies", postKey] });
    },
    onError: () => setFormError("Couldn't post your reply — please try again."),
  });

  const formId = `reply-${postKey}`;
  return (
    <div className="mt-5 border-t border-[var(--border)] pt-4">
      <h3 className="font-display text-lg font-bold">
        Replies{replies.length > 0 ? ` (${replies.length})` : ""}
      </h3>
      {replies.length === 0 ? (
        <p className="mt-2 text-base text-[var(--dim)]">
          No replies yet — be the first to reply.
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {replies.map((reply) => (
            <li
              key={reply.id}
              className="rounded-xl bg-[var(--surface-2)] px-4 py-3"
            >
              <p className="text-sm font-bold">
                {reply.name}
                <span className="ml-2 font-semibold text-[var(--dim)]">
                  {new Date(reply.createdAt).toLocaleDateString(undefined, {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                </span>
              </p>
              <p className="mt-1 whitespace-pre-wrap text-base leading-relaxed text-[var(--text)]">
                {reply.body}
              </p>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 space-y-3">
        <div>
          <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor={`${formId}-name`}>
            Your name
          </label>
          <input
            id={`${formId}-name`}
            type="text"
            {...FIELDS.addBlogReply.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="How should your reply be signed?"
            className="field mt-1"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-[var(--dim)]" htmlFor={`${formId}-text`}>
            Your reply
          </label>
          <textarea
            id={`${formId}-text`}
            {...FIELDS.addBlogReply.body}
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Write your reply…"
            className="field mt-1"
          />
        </div>
        {formError && (
          <p role="alert" className="text-base font-medium text-[var(--accent)]">
            {formError}
          </p>
        )}
        <button
          type="button"
          disabled={replyMut.isPending}
          onClick={() => {
            if (!name.trim()) {
              setFormError("Add your name so the reply can be signed.");
              return;
            }
            if (!text.trim()) {
              setFormError("Write your reply first.");
              return;
            }
            setFormError("");
            replyMut.mutate();
          }}
          className="btn-primary rounded-xl px-5 py-2.5 text-base font-bold disabled:opacity-60"
        >
          {replyMut.isPending ? "Posting…" : "Post reply"}
        </button>
      </div>
    </div>
  );
}

// ---------------- Blog: per-post pages + SEO head ----------------
// Every blog post (Admin-published or built-in guide) has its OWN
// page: the Blog index lists posts as cards, and each card opens
// that post alone — its own address (#/blog/<slug>), its own
// document title / meta description / BlogPosting structured data
// while it is open. One long page holding every post gives search
// engines nothing per-post to index; separate post pages are the
// structure that can rank per topic.

function slugifyTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90)
    .replace(/-+$/g, "");
  return slug || "post";
}

function excerptOf(text: string, max = 180): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > 40 ? lastSpace : max).trimEnd()}…`;
}

function setMetaTag(
  attr: "name" | "property",
  key: string,
  content: string,
) {
  if (!content) return;
  let el = document.head.querySelector<HTMLMetaElement>(
    `meta[${attr}="${key}"]`,
  );
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

// The site-wide head, from the owner-editable SEO settings (Admin →
// Search & SEO). The static copies in index.html carry the same
// defaults for the first paint.
function applySiteHead(settings: Settings | null) {
  document.getElementById("blog-post-jsonld")?.remove();
  const title =
    settings?.seoTitle.trim() ||
    (settings
      ? `${settings.siteTitle} — Free Online Video Downloader`
      : "Free Online Video Downloader — Facebook, YouTube, TikTok & Instagram Videos in HD and 4K");
  const description =
    settings?.seoDescription ||
    "Free online video downloader: download Facebook, YouTube, TikTok, Instagram, X and 1,000+ site videos in HD and 4K, or save just the sound as MP3. TikTok without the watermark. No account, no software, no fees.";
  document.title = title;
  setMetaTag("name", "description", description);
  if (settings?.seoKeywords) setMetaTag("name", "keywords", settings.seoKeywords);
  setMetaTag("property", "og:type", "website");
  setMetaTag("property", "og:title", title);
  setMetaTag("property", "og:description", description);
  if (settings) setMetaTag("property", "og:site_name", settings.siteTitle);
  setMetaTag("name", "twitter:title", title);
  setMetaTag("name", "twitter:description", description);
}

// One blog post's own head: its title becomes the document title,
// its first paragraph the meta description, and a BlogPosting
// structured-data block describes the article while it is open.
function applyPostHead(
  entry: { title: string; excerpt: string; tag: string; date: Date | null },
  siteName: string,
) {
  document.title = `${entry.title} — ${siteName}`;
  setMetaTag("name", "description", entry.excerpt);
  setMetaTag("property", "og:type", "article");
  setMetaTag("property", "og:title", entry.title);
  setMetaTag("property", "og:description", entry.excerpt);
  setMetaTag("name", "twitter:title", entry.title);
  setMetaTag("name", "twitter:description", entry.excerpt);
  document.getElementById("blog-post-jsonld")?.remove();
  const script = document.createElement("script");
  script.type = "application/ld+json";
  script.id = "blog-post-jsonld";
  script.textContent = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: entry.title,
    description: entry.excerpt,
    articleSection: entry.tag,
    ...(entry.date
      ? { datePublished: entry.date.toISOString() }
      : {}),
    publisher: { "@type": "Organization", name: siteName },
  });
  document.head.appendChild(script);
}

// ---------------- Top-menu pages (Blog / Donate / Support / Download) ----------------

type BlogBlock =
  | { h: string }
  | { p: string }
  | { list: string[] }
  | { pic: ArticlePicKind };

const BLOG_POSTS: {
  tag: string;
  title: string;
  body: string[];
  blocks?: BlogBlock[];
  anchorId?: string;
}[] = [
  {
    // Full step-by-step article (blocks, like the extension
    // guide). Kept FIRST in the list: this entry's position is
    // its reply key (guide-0), so it must never move.
    tag: "Guide",
    title: "How to download Facebook videos online for free",
    body: [],
    blocks: [
      {
        p: "This is a free online Facebook video downloader — no app, no account, nothing to install. It works in the browser on any phone, tablet or computer: copy a Facebook video link, paste it here, and save the video in HD when the video has it, or SD to keep the file small. This guide walks through every step, which quality to pick, how to save just the sound as an MP3, and what to do when a link won't work.",
      },
      { h: "What you can download from Facebook" },
      {
        list: [
          "Public videos posted on profiles and Pages.",
          "Facebook Watch videos and Facebook Reels.",
          "Recordings of finished live videos (the replay a Page or profile keeps after the live ends).",
          "Just the sound of any of those, as an MP3 — songs, talks and clips.",
        ],
      },
      {
        p: "One condition runs through all of it: the video has to be public. A post set to friends-only, or a video inside a private group, needs that account's login to view — and no online downloader, this one included, can open it.",
      },
      { h: "How to download a Facebook video — step by step" },
      {
        p: "Step 1 — Copy the video's link. In the Facebook app, open the video, tap Share and choose Copy link. On a computer, open the video and copy the address from the browser's address bar — or click Share on the post and choose Copy link there.",
      },
      {
        p: "Step 2 — Paste the link here. Go to this site's home page, paste the link into the big box and tap Get Download Links. The video's title, picture and length appear, with every quality the video really has underneath.",
      },
      {
        p: "Step 3 — Pick a quality and tap Download. Each row shows its exact file size, so you know what you are getting before it starts. HD is the sharper copy when Facebook serves one; SD is the smaller, faster file.",
      },
      {
        p: "Step 4 — Save the file. When the file is ready, tap Save and it lands on your device like any other download — in the Downloads folder on a computer, or in your browser's downloads on a phone. Nothing is kept on this site afterwards: the screen clears itself and the server copy is deleted.",
      },
      { h: "HD or SD — which Facebook quality should you pick?" },
      {
        p: "Pick HD (720p or 1080p) when you will watch on a TV, a laptop or a big phone screen, or when you are keeping the video. Pick SD (360p or 480p) when you just want to watch once, share it quickly, or your connection or storage is tight — the file is much smaller and looks fine on a phone screen. The list only ever shows qualities that really exist for that video: if it was uploaded in SD, no site can honestly give you an HD copy of it.",
      },
      { h: "How to save a Facebook video as MP3" },
      {
        p: "Only want the sound — a song from a video, a lecture, a waz? Paste the same Facebook link, tap Get Download Links, then open the MP3 (Audio) tab above the quality list and tap Download next to the bitrate you want. The same link works as a Facebook video to MP3 converter; the size shown is exact, worked out from the bitrate and the video's length.",
      },
      { h: "Downloading Facebook videos on a phone" },
      {
        p: "You don't need the Facebook app or any downloader app. Copy the link in Facebook (Share → Copy link), open this site in your phone's browser, paste and download — the steps are exactly the same as on a computer, and the file saves to your phone like any browser download.",
      },
      { h: "When a Facebook link won't work" },
      {
        list: [
          "The video is private or friends-only — only public videos can be downloaded.",
          "The video sits inside a private group, which needs a login to view.",
          "The link is to a profile or a photo post, not to the video itself — open the video first, then copy its link.",
          "The video was deleted by its owner or by Facebook.",
        ],
      },
      {
        p: "If a public link fails once, tap Try again — the downloader automatically retries through several different routes, so a blocked first attempt usually still gets through. Still stuck, or downloading for a different site? The other guides on this Blog cover YouTube, TikTok, Instagram, X and more — and you can reply under this post with your question, no account needed.",
      },
    ],
  },
  {
    tag: "Guide",
    title: "How to download YouTube videos online for free — HD, 4K & Shorts",
    body: [],
    blocks: [
      {
        p: "This is a free online YouTube video downloader: copy a link, paste it here, and save the video in any quality it really has — from 144p up to 4K Ultra HD — or save just the sound as an MP3. No account, no software, nothing to install, and it works on phone and computer. This guide covers regular videos, YouTube Shorts, 4K, and the problems that can stop a link from working.",
      },
      { h: "What you can download from YouTube" },
      {
        list: [
          "Regular YouTube videos, in every quality the video really has, up to 4K.",
          "YouTube Shorts — the same steps work; a Short's link works like any video link.",
          "Replays of finished live streams.",
          "Just the audio as an MP3 — music, lectures, podcasts and talks.",
        ],
      },
      { h: "How to download a YouTube video — step by step" },
      {
        p: "Step 1 — Copy the video's link. In the YouTube app, tap Share under the video and choose Copy link. On a computer, copy the address from the browser's address bar while the video is open.",
      },
      {
        p: "Step 2 — Paste the link here. On this site's home page, paste the link into the box and tap Get Download Links. The quality list appears under the video's title and picture.",
      },
      {
        p: "Step 3 — Pick a quality and tap Download. Every row shows its exact file size. The list only shows versions that actually exist for that video — if the original was uploaded in 720p, that is the top of the list, and a note under the list tells you when a video has no 4K version.",
      },
      {
        p: "Step 4 — Save the file. Tap Save when the file is ready and it lands on your device. Nothing is kept on this site afterwards — the screen clears itself when your download finishes and the server copy is deleted.",
      },
      { h: "How to download YouTube Shorts" },
      {
        p: "A Short is just a short vertical video, and it downloads exactly like a normal one: in the YouTube app open the Short, tap Share → Copy link, paste the link here and pick a quality. The saved file keeps the vertical shape, ready to watch or repost from your phone.",
      },
      { h: "4K, 1080p or 720p — which quality should you pick?" },
      {
        p: "4K is worth it for a big TV or an archive copy, but the file is several times larger than HD. 1080p looks sharp on a phone or laptop and is the sensible default for most videos. 720p and below download fastest and are fine for a quick watch or share. One thing to know: YouTube's very highest quality streams sometimes arrive as video with no sound track of their own — if a row is labelled “Video (No Sound)”, pick the row below it for the version with sound merged in.",
      },
      { h: "How to convert a YouTube video to MP3" },
      {
        p: "Paste the same YouTube link, tap Get Download Links, open the MP3 (Audio) tab and tap Download next to a bitrate. You get every bitrate the source audio can really feed, with exact sizes — the MP3 is made from the video's own audio track, never upsampled past what the source can give.",
      },
      { h: "When a YouTube link won't work" },
      {
        list: [
          "The video is private — only its owner can view it, so it can't be downloaded.",
          "The video needs a sign-in to view (for example an age check) — a public downloader can't log in for you.",
          "The video was removed, or the link is to a channel or playlist page instead of a single video — open the video itself and copy its link.",
        ],
      },
      {
        p: "If a public video fails once, tap Try again — several routes are tried automatically before the downloader gives up. Questions? Reply under this post, no account needed.",
      },
    ],
  },
  {
    tag: "Guide",
    title: "How to download Instagram videos and Reels online for free",
    body: [],
    blocks: [
      {
        p: "This is a free online Instagram video downloader: save public Instagram videos and Reels in your browser, at the full resolution the post really offers — no Instagram login, no app to install. This guide shows the steps for Reels and feed videos, how to save just a Reel's sound as an MP3, and the one limit every Instagram downloader has.",
      },
      { h: "What you can download from Instagram" },
      {
        list: [
          "Reels — saved at the full resolution Instagram itself plays, including the DASH versions.",
          "Video posts from public profiles and Pages.",
          "Just the sound of a Reel or video, as an MP3.",
        ],
      },
      { h: "How to download an Instagram video or Reel — step by step" },
      {
        p: "Step 1 — Copy the post's link. In the Instagram app, open the video or Reel, tap the share (paper plane) icon and choose Copy link. On a computer, open the post and copy the address from the browser's address bar.",
      },
      {
        p: "Step 2 — Paste the link here. On this site's home page, paste the link into the box and tap Get Download Links.",
      },
      {
        p: "Step 3 — Pick a resolution and tap Download. Every resolution the post really offers is listed with its exact size — including the full-resolution versions Instagram plays in its own app, not a small preview copy.",
      },
      {
        p: "Step 4 — Save the file. Tap Save when it's ready and the video lands on your device. Nothing is kept on this site afterwards: the screen clears itself and the server copy is deleted.",
      },
      { h: "How to save a Reel's sound as MP3" },
      {
        p: "Heard a song or a voice-over in a Reel that you want on its own? Paste the same Reel link, open the MP3 (Audio) tab above the quality list and pick a bitrate — only the sound is saved, as an MP3 file.",
      },
      { h: "When an Instagram link won't work" },
      {
        list: [
          "The account is private — its posts need that account's login and followers to view, so no downloader can open them.",
          "The link is to a profile, a photo or a story highlight rather than a video post — open the video itself and copy its link.",
          "The post was deleted or the account was removed.",
        ],
      },
      {
        p: "Public posts that fail once are worth a second try — tap Try again and the downloader retries through several routes automatically. Questions? Reply under this post, no account needed.",
      },
    ],
  },
  {
    tag: "Guide",
    title: "How to download a TikTok video without the watermark",
    body: [],
    blocks: [
      {
        p: "This is a free online TikTok video downloader with no watermark: the file you save is TikTok's clean original video — no logo bouncing around the picture, no creator username burned in. This guide shows the three steps, how to save just a TikTok sound as an MP3, and why the watermark disappears here.",
      },
      { h: "Why TikTok videos usually have a watermark" },
      {
        p: "When TikTok itself saves or shares a video, it stamps the TikTok logo and the creator's name onto the picture — that stamped copy is the only one the app hands out. But it is not the only copy that exists: TikTok also keeps the clean original stream the video was uploaded as. This site never uses the stamped share copy — the quality list is built from the clean original streams, so what you save is the video itself. The green “No watermark” badge on the result confirms you are getting the clean stream.",
      },
      { h: "How to download a TikTok video without the watermark — step by step" },
      {
        p: "Step 1 — Copy the video's link. In the TikTok app, open the video, tap Share and choose Copy link. On a computer, open the video on TikTok's site and copy the address from the address bar.",
      },
      {
        p: "Step 2 — Paste the link here. On this site's home page, paste the link into the box and tap Get Download Links. The video appears with its caption — and the green “No watermark” badge on its picture.",
      },
      {
        p: "Step 3 — Tap Download next to the quality you want. Every quality the video really has is listed with its exact size, up to the full resolution of the original. Tap Save when the file is ready and it lands on your device — clean, with no watermark anywhere on it.",
      },
      { h: "How to save just a TikTok sound as MP3" },
      {
        p: "TikTok sounds travel far beyond the app. To keep one: paste the same video link, open the MP3 (Audio) tab above the quality list and tap Download next to a bitrate. Only the sound is saved, as an MP3.",
      },
      { h: "When a TikTok link won't work" },
      {
        list: [
          "The video is private or the creator's account is private — only followers who can view it could save it, and a public downloader can't.",
          "The video was deleted, or the link is to a profile page instead of a video — open the video and copy its own link.",
          "A link copied from a message sometimes arrives cut in half — copy it again from the TikTok app with Share → Copy link.",
        ],
      },
      {
        p: "If a public video fails once, tap Try again — several routes are tried automatically. Questions? Reply under this post, no account needed.",
      },
    ],
  },
  {
    tag: "Guide",
    title: "How to save just the sound as an MP3",
    body: [],
    blocks: [
      {
        p: "This is a free online video to MP3 converter: paste a video link from YouTube, Facebook, TikTok, Instagram, X and 1,000+ more sites, and save only the sound as an MP3 file. No account, no software, nothing to install. This guide shows the steps and how to pick the right bitrate.",
      },
      { h: "When an MP3 is the right choice" },
      {
        list: [
          "A song you heard inside a video, Short or Reel.",
          "Lectures, talks, sermons and podcast clips you want to listen to offline.",
          "Voice notes and speeches where the picture adds nothing.",
          "Saving space — an MP3 is a small fraction of the video's size.",
        ],
      },
      { h: "How to convert a video to MP3 — step by step" },
      {
        p: "Step 1 — Copy the video's link from its app or site (Share → Copy link works on YouTube, Facebook, TikTok, Instagram and X alike).",
      },
      {
        p: "Step 2 — Paste the link on this site's home page and tap Get Download Links, exactly as you would for a video.",
      },
      {
        p: "Step 3 — Open the MP3 (Audio) tab above the quality list. Every MP3 bitrate the source can really feed is listed there, each with its exact file size.",
      },
      {
        p: "Step 4 — Tap Download next to the bitrate you want, then Save. Only the sound is saved, as an MP3 that plays in any music player, car stereo or phone.",
      },
      { h: "Which MP3 bitrate should you pick?" },
      {
        p: "Higher bitrate means clearer sound and a bigger file. Pick the top option for music and the best sound; pick a lower one for speech — lectures and talks stay perfectly clear — or to save space on your phone. The size shown next to each option is exact, worked out from the bitrate and the video's real length, so there are no surprises mid-download.",
      },
      {
        p: "One honest point: the MP3 is encoded from the video's own audio track, and nothing is ever upsampled past what that track can feed — if a video's sound is modest, the list simply won't offer bitrates it can't honestly fill. What you hear in the video is exactly what lands in the file.",
      },
      { h: "Which sites does the MP3 converter work with?" },
      {
        p: "Any site the downloader supports: YouTube, Facebook, TikTok, Instagram, X (Twitter), Reddit, Vimeo, Dailymotion, SoundCloud and 1,000+ more. The steps never change — paste the link, open the MP3 (Audio) tab, pick a bitrate. The per-platform guides on this Blog cover each site's link-copying steps in detail.",
      },
      {
        p: "And as with video downloads, nothing is kept on this site afterwards: when your MP3 finishes, the screen clears itself and the server copy is deleted. Questions? Reply under this post, no account needed.",
      },
    ],
  },
  {
    tag: "Guide",
    title: "4K, 1080p, 720p — which quality should you pick?",
    body: [],
    blocks: [
      {
        p: "Every download on this site starts with the same question: a list of qualities — 4K, 1080p, 720p, sometimes lower — each with its own file size. This guide explains what those numbers mean, which one to pick for your screen and connection, and why the list sometimes stops at 720p.",
      },
      { h: "The rule this site follows" },
      {
        p: "The quality list only ever shows versions that actually exist for that video. If the original was uploaded in 720p, no site can honestly give you a 4K copy of it, and this one won't pretend to — a made-up “4K” would just be the same 720p picture in a bigger file. When a video has no 4K version, a note under the list says so plainly.",
      },
      { h: "A simple guide to each quality" },
      {
        list: [
          "4K (2160p) — the sharpest copy there is. Worth it for a big TV or for keeping an archive copy; the file is several times larger than HD, so it needs a decent connection.",
          "1080p (Full HD) — sharp on a phone, tablet or laptop, and the sensible default for most downloads.",
          "720p (HD) — still clearly HD; a good balance when storage or data is limited.",
          "480p / 360p — fine for a quick watch or a share, smallest and fastest on a slow connection.",
          "144p / 240p — very small; only worth it when the connection is barely there and you just need the content.",
        ],
      },
      { h: "What does “Video (No Sound)” mean?" },
      {
        p: "On some sites the highest-quality video streams are stored separately from their sound. A row labelled “Video (No Sound)” is exactly that: picture only, nothing merged in. Every other video row includes sound. If you download a no-sound row by mistake, just come back and take the row below it — that is the same picture with the audio included.",
      },
      { h: "File size — no surprises" },
      {
        p: "Every row shows the file's exact size before you tap Download, so you can match the quality to the space on your device and the speed of your connection. As a rough feel: each step up in quality roughly doubles the size, and 4K can be several times the 1080p file. Files here are capped at 1 GB each.",
      },
      {
        p: "Still not sure? Take 1080p when it's offered — it is the quality most people are happy with on every screen — and drop to 720p when the download feels slow. Questions? Reply under this post, no account needed.",
      },
    ],
  },
  {
    // The Chrome extension article: the Download page's “How to
    // use” link lands here. Written as an SEO guide (search title,
    // keyword headings) and rendered rich — headings, a benefits
    // list and the picture mocks — via `blocks`. Its position in
    // this list is its reply key (guide-6), so it must never
    // move; the per-platform guides added after it keep their own
    // later indices.
    tag: "Chrome Extension",
    anchorId: "extension-article",
    title:
      "How to Install the Video Downloader Chrome Extension — Free Step-by-Step Guide with Pictures",
    body: [],
    blocks: [
      {
        p: "The Video Downloader Chrome extension puts this website's downloader inside your browser: a green Download button appears right on the video you are watching, and one tap saves the MP4 — or just the MP3 — straight to your computer. This guide shows how to install the Video Downloader Chrome extension step by step, with pictures, and everything the extension can do once it is in Chrome.",
      },
      {
        p: "The extension is free, needs no account and no login, and it is downloaded from this website — not the Chrome Web Store — so the install takes about a minute by hand. You need a computer with Google Chrome (it also works in Chromium browsers such as Brave and Edge). One thing it cannot do: Chrome for Android and iPhone does not support extensions, so on a phone this website itself is the downloader.",
      },
      { h: "What you get — the facilities of the extension" },
      {
        list: [
          "A download button on the video itself — no copying and pasting links while you browse.",
          "A structured MP4 list: one row per real quality the page offers, each row with its exact file size and its own Download button.",
          "An MP3 (Audio) tab that saves just the sound of the video as an audio file.",
          "A progress card on the page showing %, download speed and how much is left, with a Cancel button.",
          "A second way to download: click the toolbar icon and paste any video link to get the same MP4 / MP3 list.",
          "Copy video link and Copy page link buttons, for videos the extension cannot save directly.",
          "Completely free, no account, no login — and the extension collects no data.",
        ],
      },
      { h: "How to install the Video Downloader Chrome extension — step by step" },
      {
        p: "Step 1 — Download the ZIP. On this site's Download page, tap Download ZIP in the Chrome Extension section. Your browser saves one small file, video-downloader-chrome-extension.zip, into your Downloads folder — that one folder is where the extension lives until you install it.",
      },
      { pic: "zip" },
      {
        p: "Step 2 — Unzip it. Right-click the ZIP and choose “Extract All…” on Windows, or double-click it on a Mac. Inside you get one folder named extension — that folder is the extension itself. Leave it where it is afterwards: Chrome loads the extension from that folder, so don't delete or move it.",
      },
      { pic: "folder" },
      {
        p: "Step 3 — Open Chrome's extensions page. Type chrome://extensions into Chrome's address bar and press Enter. At the top-right of that page, turn on Developer mode — installing an extension from a folder needs it.",
      },
      { pic: "extensions" },
      {
        p: "Step 4 — Click “Load unpacked”. With Developer mode on, a Load unpacked button appears at the top-left of the page. Click it, and in the folder picker select the extension folder from Step 2 — the folder, not the ZIP file.",
      },
      { pic: "load" },
      {
        p: "Step 5 — Done. The Video Downloader card now sits on the extensions page, switched on. Click the puzzle-piece icon in Chrome's toolbar and pin the green ⬇, so the extension is always one tap away.",
      },
      { pic: "installed" },
      { h: "How to use the extension — two ways to download a video" },
      {
        p: "Way 1 — the button on the video. Open any page with a video and press play: a round green ⬇ button appears on the video itself, top-right — the same green as this website.",
      },
      { pic: "videobtn" },
      {
        p: "Tap it and a neat panel opens, structured like this website: Video and MP3 (Audio) tabs, one row per quality with its real file size, and a green Download button on every row. Only the files the page really has are listed — the panel never invents a quality the source doesn't have.",
      },
      { pic: "panel" },
      {
        p: "Tap a row's Download and the file downloads directly in your browser. A progress card shows the %, the speed and how much is left while it comes down, and the finished file lands in your Downloads folder, like any browser download.",
      },
      { pic: "progress" },
      {
        p: "Way 2 — paste a link in the toolbar popup. Click the ⬇ toolbar icon instead: at the top there is a paste-a-link box. Paste a video link (or the page link), tap Get options, and the same Video / MP3 rows appear underneath — Download on a row saves the file. The popup also lists the videos it found on the tab you are on.",
      },
      { pic: "popup" },
      { h: "Why the extension is not on the Chrome Web Store" },
      {
        p: "Listing an extension on the Chrome Web Store costs a developer fee. Rather than charge anyone, the extension is given away from this website instead — it is the same extension, installed in the same Chrome, and new versions are posted on the Download page as new ZIPs. If you ever want it gone, just switch it off or remove it on the chrome://extensions page.",
      },
      { h: "One honest limit" },
      {
        p: "The extension saves videos that a page serves as a direct file (MP4, WebM and similar). YouTube and Facebook play video as a stream with no direct file behind it, so no Chrome extension can save those directly. For those, the panel offers Copy video link — paste that link into this website and it downloads the video here, in every quality up to 4K, or as MP3.",
      },
      {
        p: "That's it: download the ZIP from the Download page, load the folder once, and the green button is on your videos from then on. Questions, or a step that looks different on your computer? Reply under this post — no account needed.",
      },
    ],
  },
  {
    tag: "Guide",
    title: "How to download X (Twitter) videos online for free",
    body: [],
    blocks: [
      {
        p: "This is a free online X (Twitter) video downloader: paste the link to any public post and save its video in the qualities X actually serves — no X account, no app to install, nothing to pay. This guide shows the steps, how to save just the sound, and which posts can't be downloaded.",
      },
      { h: "What you can download from X" },
      {
        list: [
          "Videos attached to public posts, in every quality X serves for that post.",
          "GIF posts — on X a GIF is really a short video file, and it downloads as one.",
          "Just the sound of a post's video, as an MP3.",
        ],
      },
      { h: "How to download an X (Twitter) video — step by step" },
      {
        p: "Step 1 — Copy the post's link. In the X app, open the post, tap the share icon and choose Copy link. On a computer, open the post and copy the address from the browser's address bar — the link must point at the post itself, not at the profile.",
      },
      {
        p: "Step 2 — Paste the link here. On this site's home page, paste it into the box and tap Get Download Links.",
      },
      {
        p: "Step 3 — Pick a quality and tap Download. X stores each video at a few resolutions; the list shows the ones that really exist for that post, each with its exact file size.",
      },
      {
        p: "Step 4 — Save the file. Tap Save when it's ready and the video lands on your device. Nothing is kept on this site afterwards — the screen clears itself and the server copy is deleted.",
      },
      { h: "How to save an X video's sound as MP3" },
      {
        p: "Paste the same post link, open the MP3 (Audio) tab above the quality list and pick a bitrate — handy for a speech, an interview clip or a song posted as a video.",
      },
      { h: "When an X link won't work" },
      {
        list: [
          "The account is protected — its posts are visible only to approved followers, so a public downloader can't open them.",
          "The link points to a profile or a photo post with no video in it.",
          "The post was deleted, or the video in it was removed.",
        ],
      },
      {
        p: "If a public post fails once, tap Try again — the downloader retries through several routes automatically. Questions? Reply under this post, no account needed.",
      },
    ],
  },
  {
    tag: "Guide",
    title: "How to download Reddit videos online for free",
    body: [],
    blocks: [
      {
        p: "This is a free online Reddit video downloader: paste a Reddit post link and save the video — with its sound included. No Reddit account, no app to install. This guide shows the steps and explains the one thing that makes Reddit videos different from every other site's.",
      },
      { h: "Why Reddit videos are different" },
      {
        p: "Videos uploaded to Reddit itself are stored in two separate pieces — a video stream with no sound, and a separate audio stream — which is why Reddit downloads from many places arrive silent. Here the two are put back together for you: the quality rows include the sound, and any row that genuinely has no audio is labelled “Video (No Sound)” so you know before you download.",
      },
      { h: "How to download a Reddit video — step by step" },
      {
        p: "Step 1 — Copy the post's link. In the Reddit app, open the post, tap Share and choose Copy link. On a computer, copy the address from the browser's address bar while the post is open.",
      },
      {
        p: "Step 2 — Paste the link here. On this site's home page, paste it into the box and tap Get Download Links.",
      },
      {
        p: "Step 3 — Pick a quality and tap Download. Every resolution Reddit really hosts for that video is listed, each with its exact file size and its sound merged in.",
      },
      {
        p: "Step 4 — Save the file. Tap Save when it's ready. Nothing is kept on this site afterwards — the screen clears itself and the server copy is deleted.",
      },
      {
        p: "A useful extra: many Reddit posts don't host the video themselves — they link out to YouTube, TikTok, Instagram and other sites. Those links work here too, exactly the same way, because the downloader supports 1,000+ sites. And if you only want a Reddit video's sound, the MP3 (Audio) tab saves it as an MP3.",
      },
      { h: "When a Reddit link won't work" },
      {
        list: [
          "The subreddit is private, or the post sits behind a login wall — a public downloader can't sign in.",
          "The post was removed by its author, the moderators or Reddit.",
          "The link is to a subreddit or a user page rather than a single post — open the post itself and copy its link.",
        ],
      },
      {
        p: "If a public post fails once, tap Try again — several routes are tried automatically before the downloader gives up. Questions? Reply under this post, no account needed.",
      },
    ],
  },
  {
    tag: "Guide",
    title: "How to download Vimeo videos online for free",
    body: [],
    blocks: [
      {
        p: "This is a free online Vimeo video downloader: paste a Vimeo link and save the video in the best quality the uploader makes available — no Vimeo account, no software to install. This guide shows the steps, and the Vimeo privacy settings that decide whether a video can be downloaded at all.",
      },
      { h: "What you can download from Vimeo" },
      {
        list: [
          "Public Vimeo videos, up to the highest quality the uploader's settings allow — Vimeo originals are often 1080p or higher.",
          "Talks, classes and presentations as MP3 audio, through the MP3 (Audio) tab.",
        ],
      },
      { h: "How to download a Vimeo video — step by step" },
      {
        p: "Step 1 — Copy the video's link. Open the video on Vimeo, click the Share (paper plane) icon and copy the link — or copy the address from the browser's address bar.",
      },
      {
        p: "Step 2 — Paste the link here. On this site's home page, paste it into the box and tap Get Download Links.",
      },
      {
        p: "Step 3 — Pick a quality and tap Download. The list shows the versions Vimeo really serves for that video, each with its exact file size.",
      },
      {
        p: "Step 4 — Save the file. Tap Save when it's ready and the video lands on your device. Nothing is kept on this site afterwards — the screen clears itself and the server copy is deleted.",
      },
      { h: "When a Vimeo link won't work" },
      {
        p: "Vimeo gives uploaders strong privacy controls, and they decide what a downloader can reach:",
      },
      {
        list: [
          "Password-protected videos — only someone with the password can view them.",
          "Private or unlisted-behind-login videos, and videos restricted to playing on certain websites only.",
          "Videos whose owner has turned off every form of downloading and file access.",
        ],
      },
      {
        p: "If the video plays publicly for anyone in a browser, it will normally download here — and if it fails once, tap Try again, as several routes are tried automatically. Questions? Reply under this post, no account needed.",
      },
    ],
  },
  {
    tag: "Guide",
    title: "How to download Dailymotion videos online for free",
    body: [],
    blocks: [
      {
        p: "This is a free online Dailymotion video downloader: paste a Dailymotion link and save the video in your browser — no account, no app to install. This guide shows the steps, which quality to pick, and how to save just the sound.",
      },
      { h: "How to download a Dailymotion video — step by step" },
      {
        p: "Step 1 — Copy the video's link. Open the video on Dailymotion, click the Share button and copy the link — or copy the address from the browser's address bar while the video is open.",
      },
      {
        p: "Step 2 — Paste the link here. On this site's home page, paste it into the box and tap Get Download Links. The video's title and picture appear, with its quality list underneath.",
      },
      {
        p: "Step 3 — Pick a quality and tap Download. Dailymotion serves most videos at several resolutions, up to HD when the upload has it; the list shows only the versions that really exist, each with its exact file size.",
      },
      {
        p: "Step 4 — Save the file. Tap Save when it's ready and the video lands on your device. Nothing is kept on this site afterwards — the screen clears itself and the server copy is deleted.",
      },
      { h: "How to save a Dailymotion video as MP3" },
      {
        p: "For music clips, interviews and talks, the picture is optional: paste the same link, open the MP3 (Audio) tab above the quality list and tap Download next to a bitrate. Only the sound is saved, as an MP3 with its exact size shown before you start.",
      },
      { h: "When a Dailymotion link won't work" },
      {
        list: [
          "The video is private or was removed by its uploader or by Dailymotion.",
          "The video is restricted in some countries and the route the downloader takes is one of them — tapping Try again often takes a different route.",
          "The link is to a channel or a playlist page instead of a single video — open the video itself and copy its link.",
        ],
      },
      {
        p: "Questions? Reply under this post, no account needed — and the other guides on this Blog cover Facebook, YouTube, TikTok, Instagram, X, Reddit and Vimeo the same way.",
      },
    ],
  },
  {
    // Support articles (appended after the platform guides;
    // positions are reply keys, so these stay at the end).
    tag: "Support",
    title: "How the link system works — from paste to saved file",
    body: [],
    blocks: [
      {
        p: "Every download on this site follows the same path: you paste a link, the site fetches the video, and the file ends up on your device. This article explains what happens at each step — including why some downloads start instantly, why others take a short while, and why nothing of yours is ever kept here.",
      },
      { h: "The four steps, behind the scenes" },
      {
        p: "Step 1 — The link is read. When you paste a link and tap Get Download Links, the site works out which platform it belongs to and asks that platform for the video's real details — its title, picture, length and every format it actually exists in. The engine behind this supports more than 1,000 sites, which is why one box works for YouTube, TikTok, Facebook, Instagram, X, Reddit, Vimeo, Dailymotion and so many more.",
      },
      {
        p: "Step 2 — The quality list is built honestly. Each row in the list is a real file the platform serves, with its exact size worked out before you download. If a quality doesn't exist for that video, it isn't shown — and when a video has no 4K version, a note under the list says so.",
      },
      {
        p: "Step 3 — The file is fetched. Some qualities are a single complete file on the platform's own servers: those download straight from the source into your browser the moment you tap, with no waiting. Others — most 4K versions, and videos whose picture and sound are stored separately — are fetched and joined together by this site first. That fetching tries several different routes automatically, so if one route is blocked, the next one usually gets through without you doing anything.",
      },
      {
        p: "Step 4 — You save it, and it's gone from here. The finished file waits briefly so you can tap Save. Once your download finishes, this screen clears itself — usually within 30 seconds — and the server copy is deleted, never kept longer than 1 hour. There is no history list and no copy kept anywhere: the only copy that remains is the file on your own device.",
      },
      { h: "Why did one download start instantly and another take a moment?" },
      {
        p: "Instant ones are single files coming straight from the platform's servers to your browser. The ones that take a moment are being fetched and joined on this side first — high resolutions and split picture/sound streams need that step. The row you tapped sparkles while its file is being prepared, so you can see exactly which download is in progress.",
      },
      { h: "What the link has to be" },
      {
        p: "The link must point at one video or post, and that video must be publicly viewable. A link to a channel, a profile or a playlist page has no single video behind it, and a private post hides its video behind the owner's login — the “Link not working?” article on this Blog goes through every case and its fix.",
      },
      {
        p: "That's the whole system: one box, the video's real formats, a short fetch, and a file that is yours alone. Questions? Reply under this post, no account needed.",
      },
    ],
  },
  {
    tag: "Support",
    title: "Download failed? What to do, step by step",
    body: [],
    blocks: [
      {
        p: "A download failed — don't worry, most failures here fix themselves or take one small change. Work through this list in order; the step that fixes it is usually one of the first two.",
      },
      { h: "1. Tap Try again first" },
      {
        p: "The downloader already retries on its own through several different routes before it shows you a failure, and tapping Try again starts a fresh run. Platforms limit downloads from time to time, and a route that was blocked a minute ago is often open again now — a second attempt succeeds surprisingly often.",
      },
      { h: "2. Check the link is the video's own link" },
      {
        p: "Open the link yourself: it should land on the video playing, not on a profile, a channel page or a feed. If you copied it from a message, it may have arrived cut short — go back to the app, use Share → Copy link on the video itself, and paste the fresh link.",
      },
      { h: "3. Try a smaller quality" },
      {
        p: "Very large files are the most fragile on a slow or dropping connection, and files here are capped at 1 GB each. Pick the next quality down — 1080p instead of 4K, for example — and the download is smaller, faster and much more likely to finish in one go. On a phone, staying on Wi-Fi for a big file helps too.",
      },
      { h: "4. Wait a few minutes and try once more" },
      {
        p: "If a platform is limiting downloads right now, every route can fail for a short while. That limit is on the platform's side, not yours — give it a few minutes, then tap Try again. Trying a different public video in the meantime is a good test: if that one works, the first video or its platform is the problem, not your phone or this site.",
      },
      { h: "5. Only the sound matters? Take the MP3" },
      {
        p: "If a video file keeps failing and you mainly wanted to listen, open the MP3 (Audio) tab and download the sound instead — it is a much smaller file and almost always succeeds where a big video couldn't.",
      },
      { h: "Still failing?" },
      {
        p: "Reply under this post with the link you tried and what the screen said — no account needed — and it can be looked into. It also helps to say which step above you reached, and whether other videos download fine.",
      },
    ],
  },
  {
    tag: "Support",
    title: "Link not working? Every reason — and the fix for each",
    body: [],
    blocks: [
      {
        p: "You pasted a link and got nothing — or an error. There are only a handful of reasons a link can't be downloaded, and each one has a clear fix or a clear explanation. Find yours below.",
      },
      { h: "The video is private" },
      {
        p: "Friends-only Facebook posts, private Instagram accounts, protected X accounts, private subreddits: all of them show their videos only to people logged in and allowed to follow. A public downloader has no login and no follow, so it sees the same wall you would see signed out. There is no fix for this one — only public videos can be downloaded, by any downloader, not just this one.",
      },
      { h: "The video needs a sign-in to view" },
      {
        p: "Some videos sit behind an age check or a membership. If the platform itself asks a viewer to sign in before playing, the video can't be fetched from here either. Public videos on the same platform work fine.",
      },
      { h: "The link points at the wrong thing" },
      {
        p: "A link to a profile, a channel, a playlist, a photo post or a homepage has no single video behind it. The fix: open the actual video or post, then copy its link — Share → Copy link inside the app is the reliable way on YouTube, Facebook, TikTok, Instagram, X and Reddit.",
      },
      { h: "The link arrived broken" },
      {
        p: "Links copied out of chats and comments sometimes arrive shortened or cut in half, and a half link points nowhere. Copy it again directly from the app or the browser's address bar and paste the full thing.",
      },
      { h: "The video is gone, or blocked where the download comes from" },
      {
        p: "A deleted video can't be downloaded by anyone. A few videos are also restricted to certain countries; the downloader tries several routes automatically, so tap Try again — a different route often reaches a video the first one couldn't.",
      },
      { h: "The video is protected (DRM)" },
      {
        p: "Films and paid streams on subscription services are locked with DRM protection. Those are built to be impossible to copy, and this site doesn't try — it is for ordinary public videos on social and video sites.",
      },
      {
        p: "None of these match? Paste the link once more and tap Try again, then reply under this post with the link and the message you saw — no account needed.",
      },
    ],
  },
  {
    tag: "Support",
    title: "TikTok watermark questions, answered",
    body: [],
    blocks: [
      {
        p: "The most-asked questions about this downloader are all about one thing: the TikTok watermark. Here are the answers, including the one case where a watermark can still appear — and why no downloader can do anything about that one.",
      },
      { h: "Why do videos downloaded here have no watermark?" },
      {
        p: "TikTok keeps two copies of every video: the clean original that was uploaded, and a stamped share copy with the TikTok logo and the creator's name burned into the picture — the stamped one is what the TikTok app gives you when you save from inside it. This site never uses the stamped copy: the quality list is built from the clean original streams, so the file you save is the video itself. The green “No watermark” badge on the result confirms which stream you are getting.",
      },
      { h: "I downloaded a TikTok and it still shows a name on it — why?" },
      {
        p: "Look closely at where the mark sits. If it is part of the picture itself — the same in every frame position, or it's a logo from a different app (a video first made for Instagram or YouTube, then reposted to TikTok) — then the creator uploaded it already stamped. That mark is inside the original file, so every downloader on earth would give you the same thing; it can only be removed by editing the video, not by downloading it differently.",
      },
      {
        p: "If instead the video you saved came from somewhere else — saved inside the TikTok app, or from another site — that copy is TikTok's stamped share copy. Download the same link here and compare: the badge on the result tells you the clean stream is the one being used.",
      },
      { h: "Does “no watermark” change the video's quality?" },
      {
        p: "No — the clean stream is the original upload, so it is the best quality that exists for that video, up to its full resolution. Nothing is blurred, cropped or covered to hide a mark; the stamped copy is simply never used.",
      },
      { h: "What about the sound — can I keep just the TikTok audio?" },
      {
        p: "Yes: paste the same TikTok link, open the MP3 (Audio) tab and pick a bitrate. The full step-by-step is in this Blog's TikTok guide. Questions? Reply under this post, no account needed.",
      },
    ],
  },
  {
    tag: "Support",
    title: "Where did my download go? How to find your saved file",
    body: [],
    blocks: [
      {
        p: "The download finished — but where is the file? It is on your device, in the place your browser puts every download. This article shows where that is on a phone and on a computer, and what to do if the screen cleared before you tapped Save.",
      },
      { h: "On an Android phone" },
      {
        p: "Open your browser's menu and tap Downloads — the file is listed there. It also lives in the Files (or My Files) app, in the Download folder, and videos usually appear in your gallery app as well, in a Downloads album.",
      },
      { h: "On an iPhone" },
      {
        p: "In Safari, tap the address bar's download icon (or the “Aa” button → Downloads) to see the file. Saved files live in the Files app, in the Downloads folder — open Files → Browse → Downloads. From there you can move a video into Photos if you want it in your camera roll.",
      },
      { h: "On a computer" },
      {
        p: "Press Ctrl+J (Windows) or Cmd+J (Mac) in Chrome to open the downloads list, or open your file manager's Downloads folder — the folder every browser saves to unless you changed it.",
      },
      { h: "The screen cleared before I tapped Save — is my file gone?" },
      {
        p: "This site keeps nothing and shows no history: when a download finishes, the screen clears itself and the server copy is deleted shortly after. If you never tapped Save, the file was never written to your device — but getting it again takes seconds: paste the same link, tap Get Download Links, pick the quality and Save it this time. Next time, tap Save as soon as the file is ready.",
      },
      { h: "The file has a strange name" },
      {
        p: "Files are named from the video itself, and some platforms give their files plain numbered names. You can rename the file on your device like any other — renaming it changes nothing about how it plays.",
      },
      {
        p: "Still can't find it? Reply under this post with your phone or computer type and which browser you used — no account needed.",
      },
    ],
  },
  {
    tag: "Support",
    title: "Is it really free? Privacy, safety and other common questions",
    body: [],
    blocks: [
      {
        p: "Short answers to the questions people ask before trusting a downloader with their links: what it costs, what is kept, and what the limits are.",
      },
      { h: "Is it really free? Is there a catch?" },
      {
        p: "Yes, free — no account, no sign-up, no download credits, no software to install. The site is supported by the Donate page and the optional app, not by charging for downloads.",
      },
      { h: "Do I need an account or a login?" },
      {
        p: "No. You never log in here, and you never give this site your password for any platform — be suspicious of any downloader that asks for one. All you ever paste is a public video link.",
      },
      { h: "What is kept about me or my downloads?" },
      {
        p: "Nothing is kept. There is no history list: when your download finishes, the screen clears itself and the server copy of the file is deleted — usually within 30 seconds, never kept longer than 1 hour. The only copy that remains is the file on your own device.",
      },
      { h: "Is there a size or count limit?" },
      {
        p: "Each file is capped at 1 GB — big enough for the overwhelming majority of social videos, including long HD ones. There is no daily count limit on downloads.",
      },
      { h: "Why does a quality I saw on another site not appear here?" },
      {
        p: "Because it doesn't exist. The quality list shows only the files the platform really serves for that video, with exact sizes — no invented “4K” versions of videos that were uploaded in 720p. The quality guide on this Blog explains how to pick between the real ones.",
      },
      { h: "Should I download any video I can?" },
      {
        p: "Download videos you own, or ones you have the creator's permission to keep, and respect each platform's rules — a downloader is a tool for saving what is yours or shared with you, like your own posts, family videos and clips sent to you. When in doubt, ask the creator; most say yes.",
      },
      {
        p: "A question that isn't answered here or in the other Support articles? Reply under this post — no account needed.",
      },
    ],
  },
];

// The extension guide's own address — the Download page's
// “How to use” link opens this post's page directly.
const EXTENSION_GUIDE_SLUG = slugifyTitle(
  BLOG_POSTS.find((p) => p.anchorId === "extension-article")?.title ?? "",
);

// One row of the Blog index / one post page. Admin posts and the
// built-in guides share the shape; the reply thread keeps its
// existing key ("post-<id>" / "guide-<index>").
type BlogEntry = {
  key: string;
  slug: string;
  tag: string;
  title: string;
  excerpt: string;
  date: Date | null;
  adminPost: BlogPost | null;
  guideIndex: number | null;
};

// Admin posts (newest first, as the action returns them) followed
// by the built-in guides — one list for the Blog index, the post
// pages and the Sitemap.
function buildBlogEntries(posts: BlogPost[]): BlogEntry[] {
  return [
    ...posts.map((post) => {
      const firstPara =
        post.body
          .split(/\n\s*\n/)
          .map((para) => para.trim())
          .find(Boolean) ?? "";
      return {
        key: `post-${post.id}`,
        slug: `${slugifyTitle(post.title)}-${post.id}`,
        tag: post.tag,
        title: post.title,
        excerpt: excerptOf(firstPara),
        date: new Date(post.createdAt),
        adminPost: post,
        guideIndex: null,
      } satisfies BlogEntry;
    }),
    ...BLOG_POSTS.map((post, index) => {
      const firstText =
        post.blocks?.find((b): b is { p: string } => "p" in b)?.p ??
        post.body[0] ??
        "";
      return {
        key: `guide-${index}`,
        slug: slugifyTitle(post.title),
        tag: post.tag,
        title: post.title,
        excerpt: excerptOf(firstText),
        date: null,
        adminPost: null,
        guideIndex: index,
      } satisfies BlogEntry;
    }),
  ];
}

function GuideBody({ post }: { post: (typeof BLOG_POSTS)[number] }) {
  if (post.blocks) {
    return (
      <>
        {post.blocks.map((block, i) =>
          "h" in block ? (
            <h2
              key={i}
              className="font-display mt-6 text-xl font-extrabold leading-snug text-[var(--text)]"
            >
              {block.h}
            </h2>
          ) : "list" in block ? (
            <ul
              key={i}
              className="mt-3 list-disc space-y-2 pl-5 text-base leading-relaxed text-[var(--dim)]"
            >
              {block.list.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : "pic" in block ? (
            <ArticlePic key={i} kind={block.pic} />
          ) : (
            <p key={i} className="mt-3 text-base leading-relaxed text-[var(--dim)]">
              {block.p}
            </p>
          ),
        )}
      </>
    );
  }
  return (
    <>
      {post.body.map((para, i) => (
        <p key={i} className="mt-3 text-base leading-relaxed text-[var(--dim)]">
          {para}
        </p>
      ))}
    </>
  );
}

// A single blog post on its own page: its own heading, its own
// document head (title / description / BlogPosting data) while it
// is open, its reply thread, and links onward to the other posts.
function BlogPostPage({
  entry,
  entries,
  onOpenPost,
  settings,
}: {
  entry: BlogEntry;
  entries: BlogEntry[];
  onOpenPost: (slug: string | null) => void;
  settings: Settings | null;
}) {
  const siteName = settings?.siteTitle ?? "Video Downloader";
  useEffect(() => {
    applyPostHead(entry, siteName);
    // "instant": the page CSS sets smooth scrolling, which would
    // leave the reader mid-article while the glide finishes.
    window.scrollTo({ top: 0, behavior: "instant" });
    return () => applySiteHead(settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.key]);
  const guide =
    entry.guideIndex != null ? BLOG_POSTS[entry.guideIndex] : undefined;
  const others = entries.filter((e) => e.key !== entry.key).slice(0, 3);
  return (
    <main className="relative mx-auto w-full max-w-3xl px-4 pb-10 pt-8 sm:pt-10">
      <button
        type="button"
        onClick={() => onOpenPost(null)}
        aria-label="Back to all blog posts"
        className="text-base font-extrabold text-[var(--accent-deep)] underline decoration-2 underline-offset-4 hover:text-[var(--accent)]"
      >
        ← All posts
      </button>
      <article className="card-pop mt-5 rounded-[24px] p-6 text-left">
        <span className="chip rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wide">
          {entry.tag}
        </span>
        {entry.date && (
          <span className="ml-2 text-sm font-semibold text-[var(--dim)]">
            {entry.date.toLocaleDateString(undefined, {
              year: "numeric",
              month: "short",
              day: "numeric",
            })}
          </span>
        )}
        <h1 className="font-display mt-3 text-3xl font-extrabold leading-snug">
          {entry.title}
        </h1>
        {entry.adminPost
          ? entry.adminPost.body
              .split(/\n\s*\n/)
              .map((para) => para.trim())
              .filter(Boolean)
              .map((para, i) => (
                <p key={i} className="mt-3 whitespace-pre-wrap text-base leading-relaxed text-[var(--dim)]">
                  {para}
                </p>
              ))
          : guide && <GuideBody post={guide} />}
        <BlogReplies postKey={entry.key} />
      </article>
      {others.length > 0 && (
        <section className="mt-8 text-left" aria-label="More from the Blog">
          <h2 className="font-display text-2xl font-extrabold">More from the Blog</h2>
          <div className="mt-4 space-y-3">
            {others.map((other) => (
              <button
                key={other.key}
                type="button"
                onClick={() => onOpenPost(other.slug)}
                aria-label={`Read: ${other.title}`}
                className="card-pop block w-full rounded-[20px] p-5 text-left"
              >
                <span className="chip rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wide">
                  {other.tag}
                </span>
                <span className="font-display mt-2 block text-lg font-extrabold leading-snug">
                  {other.title}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

// The Blog index: one card per post — tag, date, title, a short
// excerpt and a Read more button that opens that post's own page.
function BlogView({
  openSlug,
  onOpenPost,
  onSitemap,
  settings,
}: {
  openSlug: string | null;
  onOpenPost: (slug: string | null) => void;
  onSitemap: () => void;
  settings: Settings | null;
}) {
  const postsQuery = useQuery({
    queryKey: ["blogPosts"],
    queryFn: () => api.listBlogPosts({}),
  });
  const posts: BlogPost[] = postsQuery.data?.posts ?? [];
  const entries = buildBlogEntries(posts);
  const open = openSlug
    ? entries.find((e) => e.slug === openSlug)
    : undefined;
  if (openSlug && !open && postsQuery.isLoading) {
    return (
      <main className="relative mx-auto w-full max-w-3xl px-4 pb-10 pt-8 sm:pt-10">
        <p className="text-center text-lg text-[var(--dim)]">Loading the post…</p>
      </main>
    );
  }
  if (open) {
    return (
      <BlogPostPage
        key={open.key}
        entry={open}
        entries={entries}
        onOpenPost={onOpenPost}
        settings={settings}
      />
    );
  }
  return (
    <main className="relative mx-auto w-full max-w-3xl px-4 pb-10 pt-8 sm:pt-10">
      <div className="rise text-center">
        <h1 className="font-display text-4xl font-extrabold">Blog</h1>
        <p className="mx-auto mt-3 max-w-xl text-lg text-[var(--text)]/80">
          Site updates and short guides on getting the most out of the
          downloader. Every post has its own page — open one to read it
          and reply, no account needed.
        </p>
        <button
          type="button"
          onClick={onSitemap}
          aria-label="Open the sitemap — every page and post in one list"
          className="mt-3 text-base font-extrabold text-[var(--accent-deep)] underline decoration-2 underline-offset-4 hover:text-[var(--accent)]"
        >
          Sitemap — every page and post in one list →
        </button>
      </div>
      <div className="mt-8 space-y-5">
        {entries.map((entry) => (
          <article key={entry.key} className="card-pop rounded-[24px] p-6 text-left">
            <span className="chip rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wide">
              {entry.tag}
            </span>
            {entry.date && (
              <span className="ml-2 text-sm font-semibold text-[var(--dim)]">
                {entry.date.toLocaleDateString(undefined, {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              </span>
            )}
            <h2 className="font-display mt-3 text-2xl font-extrabold leading-snug">
              <button
                type="button"
                onClick={() => onOpenPost(entry.slug)}
                aria-label={`Read: ${entry.title}`}
                className="text-left transition hover:text-[var(--accent-deep)]"
              >
                {entry.title}
              </button>
            </h2>
            {entry.excerpt && (
              <p className="mt-3 text-base leading-relaxed text-[var(--dim)]">
                {entry.excerpt}
              </p>
            )}
            <button
              type="button"
              onClick={() => onOpenPost(entry.slug)}
              aria-label={`Read more: ${entry.title}`}
              className="btn-primary mt-4 rounded-xl px-5 py-2.5 text-base font-bold"
            >
              Read more →
            </button>
          </article>
        ))}
      </div>
    </main>
  );
}

// The Sitemap: one simple list of everything on the site — the
// main pages, then every blog post with its own address — so a
// reader (or a search engine following the links) can find every
// page and post from one place. Linked from the footer and the
// Blog index.
function SitemapView({
  onOpenPage,
  onOpenPost,
}: {
  onOpenPage: (page: "home" | "blog" | "donate" | "support" | "apps") => void;
  onOpenPost: (slug: string) => void;
}) {
  const postsQuery = useQuery({
    queryKey: ["blogPosts"],
    queryFn: () => api.listBlogPosts({}),
  });
  const entries = buildBlogEntries(postsQuery.data?.posts ?? []);
  const pages: {
    key: "home" | "blog" | "donate" | "support" | "apps";
    label: string;
    note: string;
  }[] = [
    { key: "home", label: "Video Downloader — home", note: "Paste a link, get download links" },
    { key: "blog", label: "Blog", note: "All posts and guides" },
    { key: "apps", label: "Download", note: "Android app, web app and the Chrome extension" },
    { key: "support", label: "Support", note: "Help and frequently asked questions" },
    { key: "donate", label: "Donate", note: "Help keep the downloader free" },
  ];
  return (
    <main className="relative mx-auto w-full max-w-3xl px-4 pb-10 pt-8 sm:pt-10">
      <div className="rise text-center">
        <h1 className="font-display text-4xl font-extrabold">Sitemap</h1>
        <p className="mx-auto mt-3 max-w-xl text-lg text-[var(--text)]/80">
          Every page and every blog post on this site, in one list.
          Each post has its own address — tap one to open it.
        </p>
      </div>
      <section className="mt-8 text-left" aria-label="Pages">
        <h2 className="font-display text-2xl font-extrabold">Pages</h2>
        <div className="card-pop mt-4 divide-y divide-[var(--border)] rounded-[24px] px-6">
          {pages.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => onOpenPage(p.key)}
              aria-label={`Open ${p.label}`}
              className="block w-full py-4 text-left"
            >
              <span className="font-display block text-lg font-extrabold leading-snug text-[var(--accent-deep)]">
                {p.label}
              </span>
              <span className="mt-0.5 block text-base text-[var(--dim)]">{p.note}</span>
            </button>
          ))}
        </div>
      </section>
      <section className="mt-8 text-left" aria-label="Blog posts">
        <h2 className="font-display text-2xl font-extrabold">Blog posts</h2>
        <div className="card-pop mt-4 divide-y divide-[var(--border)] rounded-[24px] px-6">
          {entries.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => onOpenPost(entry.slug)}
              aria-label={`Open the post: ${entry.title}`}
              className="block w-full py-4 text-left"
            >
              <span className="font-display block text-lg font-extrabold leading-snug text-[var(--accent-deep)]">
                {entry.title}
              </span>
              <span className="mt-0.5 block break-all text-sm font-semibold text-[var(--dim)]">
                #/blog/{entry.slug}
              </span>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}

function DonateView({ settings }: { settings: Settings | null }) {
  const donateUrl = settings?.donateUrl ?? "";
  return (
    <main className="relative mx-auto w-full max-w-3xl px-4 pb-10 pt-8 sm:pt-10">
      <div className="rise mx-auto max-w-xl text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[var(--accent-soft)]">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="#16a34a" aria-hidden="true">
            <path d="M12 20.7C6.4 17 3 13.6 3 9.9 3 7.2 5 5 7.6 5c1.7 0 3.4.9 4.4 2.4C13 5.9 14.7 5 16.4 5 19 5 21 7.2 21 9.9c0 3.7-3.4 7.1-9 10.8z" />
          </svg>
        </span>
        <h1 className="font-display mt-4 text-4xl font-extrabold">Donate</h1>
        <p className="mt-3 text-lg leading-relaxed text-[var(--text)]/80">
          This downloader is completely free — no accounts, no fees, no
          locked qualities. Running it isn't free, though: every lookup and
          download uses server time. If the site saved you time and you'd
          like to help keep it online and free for everyone, a small
          donation makes a real difference.
        </p>
        <p className="mt-3 text-base leading-relaxed text-[var(--dim)]">
          Donating is entirely optional. Every feature stays free whether
          you donate or not.
        </p>
        <div className="mt-7">
          {donateUrl ? (
            <a
              href={donateUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-primary inline-flex items-center gap-2 rounded-xl px-7 py-3.5 text-lg font-extrabold"
            >
              Donate now
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex cursor-not-allowed items-center gap-2 rounded-xl bg-[var(--chip)] px-7 py-3.5 text-lg font-extrabold text-[var(--dim)] opacity-80"
              aria-label="Donation link coming soon"
            >
              Donation link coming soon
            </button>
          )}
        </div>
        {!donateUrl && (
          <p className="mt-4 text-sm text-[var(--dim)]">
            The donation page is being set up. Please check back soon —
            and thank you for thinking of it.
          </p>
        )}
      </div>
    </main>
  );
}

function SupportView() {
  const steps: { title: string; body: string }[] = [
    {
      title: "A link says it couldn't be fetched",
      body: "Make sure the post is public — private posts and posts that need a login to view can't be downloaded without that login. Then tap Try again: the site automatically retries through several different routes, so a blocked first attempt usually still gets through.",
    },
    {
      title: "A download failed part-way",
      body: "Tap Retry on that quality row. Finished files are stored temporarily, and a failed transfer is retried from the completed file on the server — you don't start from zero unless every route has been tried.",
    },
    {
      title: "A finished file says “Expired”",
      body: "Files are temporary on purpose: they are kept for up to an hour, and for 10 minutes after you save one. Tap Download on the same quality row to fetch it again — it only takes a moment.",
    },
    {
      title: "A quality you expected isn't listed",
      body: "Only versions that actually exist for that video are listed. If the original has no 4K version, there is no 4K row — a note under the list tells you when that's the case. Rows labelled “Video (No Sound)” are picture-only streams with nothing merged in.",
    },
    {
      title: "TikTok watermark questions",
      body: "TikTok downloads here always come from the clean original stream, never the watermarked share copy — look for the green “No watermark” badge on the result card.",
    },
  ];
  return (
    <main className="relative mx-auto w-full max-w-3xl px-4 pb-10 pt-8 sm:pt-10">
      <div className="rise text-center">
        <h1 className="font-display text-4xl font-extrabold">Support</h1>
        <p className="mx-auto mt-3 max-w-xl text-lg text-[var(--text)]/80">
          Quick fixes for the problems people run into most.
        </p>
      </div>
      <div className="mt-8 space-y-4">
        {steps.map((s) => (
          <section key={s.title} className="card-pop rounded-[24px] p-6 text-left">
            <h2 className="font-display text-xl font-extrabold">{s.title}</h2>
            <p className="mt-2 text-base leading-relaxed text-[var(--dim)]">{s.body}</p>
          </section>
        ))}
      </div>
      <h2 className="font-display mt-10 text-center text-2xl font-extrabold">
        Frequently asked questions
      </h2>
      <div className="card-pop mt-5 divide-y divide-[#edf0f4] rounded-[24px] px-2">
        {FAQS.map((f) => (
          <details key={f.q} className="group px-4 py-4">
            <summary className="cursor-pointer list-none text-base font-bold marker:hidden">
              <span className="flex items-center justify-between gap-3">
                {f.q}
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="shrink-0 text-[var(--accent)] transition group-open:rotate-180"
                >
                  <path d="m5 9 7 7 7-7" />
                </svg>
              </span>
            </summary>
            <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{f.a}</p>
          </details>
        ))}
      </div>
    </main>
  );
}

function AppCard({
  icon,
  name,
  whatFor,
  status,
  children,
}: {
  icon: ReactNode;
  name: string;
  whatFor: string;
  status: "now" | "soon";
  children?: ReactNode;
}) {
  return (
    <section className="card-pop flex flex-col rounded-[24px] p-6 text-left">
      <div className="flex items-start gap-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-deep)]">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="font-display flex flex-wrap items-center gap-2 text-xl font-extrabold">
            {name}
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase tracking-wide ${
                status === "now"
                  ? "bg-[var(--accent)] text-white"
                  : "bg-[var(--chip)] text-[var(--dim)]"
              }`}
            >
              {status === "now" ? "Available now" : "Coming soon"}
            </span>
          </h2>
          <p className="mt-1.5 text-base leading-relaxed text-[var(--dim)]">{whatFor}</p>
        </div>
      </div>
      {children && <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">{children}</div>}
    </section>
  );
}

/* ---------- Chrome extension guide: picture steps ----------
   The "pictures" are faithful mock-ups drawn from the real
   extension's own UI (its content.css / popup): the round green
   button on the video, the black-header panel with Video / MP3
   tabs and per-quality Download rows, the progress card, and the
   toolbar popup. Same black / green / white as the extension. */

function MockBrowser({
  url,
  children,
}: {
  url: string;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-[#dfe5ea] bg-white text-left shadow-[0_10px_24px_-12px_rgba(12,29,19,0.25)]">
      <div className="flex items-center gap-2 border-b border-[#edf0f4] bg-[#f4f6f4] px-3 py-2">
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-[#e2e8f0]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#e2e8f0]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#16a34a]" />
        </span>
        <span className="min-w-0 flex-1 truncate rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-[var(--dim)] ring-1 ring-[#e6ebf1]">
          {url}
        </span>
      </div>
      <div className="relative">{children}</div>
    </div>
  );
}

function ExtPanelMock() {
  const rows = [
    { q: "720p", note: "MP4 · video + sound", size: "8.4 MB" },
    { q: "480p", note: "MP4 · video + sound", size: "4.1 MB" },
    { q: "360p", note: "MP4 · video + sound", size: "2.3 MB" },
  ];
  return (
    <div className="w-full overflow-hidden rounded-2xl border border-[#e5e7eb] bg-[#f6f7f6] text-left shadow-[0_12px_32px_-10px_rgba(0,0,0,0.35)]">
      <div className="flex items-center justify-between bg-[#111] px-3.5 py-2.5 text-sm font-bold text-white">
        <span>Video Downloader</span>
        <span aria-hidden="true" className="text-white/70">✕</span>
      </div>
      <p className="px-3.5 pb-0.5 pt-2.5 text-[13px] font-bold text-[#111]">
        My favourite video.mp4
      </p>
      <p className="px-3.5 pb-2 text-[11px] text-[#666]">Direct video file on this page</p>
      <div className="mx-3.5 mb-2.5 flex gap-1 rounded-full bg-[#e8ebe8] p-1">
        <span className="flex-1 rounded-full bg-[#16a34a] py-1.5 text-center text-[13px] font-bold text-white shadow">
          Video
        </span>
        <span className="flex-1 rounded-full py-1.5 text-center text-[13px] font-bold text-[#333]">
          MP3 (Audio)
        </span>
      </div>
      <div className="space-y-2 px-3 pb-1.5">
        {rows.map((r) => (
          <div
            key={r.q}
            className="flex items-center gap-2.5 rounded-xl border border-[#e5e7eb] bg-white px-3 py-2.5"
          >
            <div className="min-w-0 flex-1">
              <p className="text-base font-extrabold leading-tight text-[#111]">{r.q}</p>
              <p className="text-[11px] text-[#666]">{r.note}</p>
            </div>
            <span className="text-xs font-bold text-[#333]">{r.size}</span>
            <span className="rounded-[10px] bg-[#16a34a] px-3 py-2 text-[13px] font-bold text-white">
              ⬇ Download
            </span>
          </div>
        ))}
      </div>
      <div className="flex gap-2 px-3 pb-3 pt-1">
        <span className="flex-1 rounded-[10px] border-[1.5px] border-[#16a34a] bg-white py-2 text-center text-xs font-bold text-[#16a34a]">
          Copy video link
        </span>
        <span className="flex-1 rounded-[10px] border-[1.5px] border-[#16a34a] bg-white py-2 text-center text-xs font-bold text-[#16a34a]">
          Copy page link
        </span>
      </div>
    </div>
  );
}

function ExtProgressMock() {
  return (
    <div className="w-full overflow-hidden rounded-2xl border border-[#e5e7eb] bg-white text-left shadow-[0_16px_40px_-12px_rgba(0,0,0,0.4)]">
      <div className="flex items-center justify-between bg-[#111] px-3.5 py-2.5 text-sm font-bold text-white">
        <span>Downloading…</span>
        <span aria-hidden="true" className="text-white/70">✕</span>
      </div>
      <p className="px-3.5 pb-1 pt-3 text-[13px] font-semibold text-[#111]">
        My favourite video.mp4
      </p>
      <div className="mx-3.5 my-2 h-2.5 overflow-hidden rounded-full bg-[#e5e7eb]">
        <div className="h-full w-[62%] rounded-full bg-[#16a34a]" />
      </div>
      <div className="flex items-center gap-4 px-3.5 pb-3 pt-0.5 text-xs text-[#333]">
        <span className="text-[15px] font-extrabold text-[#16a34a]">62%</span>
        <span>5.2 MB of 8.4 MB</span>
        <span>1.8 MB/s</span>
      </div>
    </div>
  );
}

function ExtPopupMock() {
  return (
    <div className="w-full rounded-2xl border border-[#e5e7eb] bg-white p-3.5 text-left shadow-[0_12px_32px_-10px_rgba(0,0,0,0.3)]">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#16a34a] text-lg text-white">
          ⬇
        </span>
        <div>
          <p className="text-sm font-extrabold leading-tight text-[#111]">Video Downloader</p>
          <p className="text-[11px] text-[#666]">No login needed</p>
        </div>
      </div>
      <p className="mt-3 text-[13px] font-bold text-[#111]">🔗 Paste a video link — download it</p>
      <div className="mt-2 flex gap-2">
        <span className="min-w-0 flex-1 truncate rounded-[10px] border border-[#dfe5ea] bg-white px-2.5 py-2 text-xs text-[#666]">
          Paste link here — https://…
        </span>
        <span className="rounded-[10px] bg-[#16a34a] px-3 py-2 text-xs font-bold text-white">
          Get options
        </span>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-[#666]">
        Paste a link, tap Get options, then tap Download on the MP4 or MP3 row —
        the file downloads directly in your browser.
      </p>
    </div>
  );
}

/* ---------- Extension article pictures ----------
   Faithful mock-ups drawn from the real extension's own UI
   (content.css / popup.html) and from Chrome's extensions page —
   used inside the Blog article that teaches install + use. */

function ExtZipMock() {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-[#e5e7eb] bg-[#f6f7f6] px-4 py-3.5">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#111] text-xl text-white">
        🗜
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-bold text-[#111]">
          video-downloader-chrome-extension.zip
        </p>
        <p className="text-xs text-[#666]">Saved in your Downloads folder</p>
      </div>
      <span className="ml-auto shrink-0 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-extrabold text-[var(--accent-deep)]">
        Done ✓
      </span>
    </div>
  );
}

function ExtFolderMock() {
  return (
    <div className="space-y-1.5 rounded-xl border border-[#e5e7eb] bg-white px-4 py-3.5 text-sm">
      <p className="flex items-center gap-2 font-semibold text-[#111]">
        <span aria-hidden="true">📁</span> video-downloader-chrome-extension
      </p>
      <p className="flex items-center gap-2 pl-6 font-bold text-[var(--accent-deep)]">
        <span aria-hidden="true">📂</span> extension ← load this folder
      </p>
      <p className="pl-12 text-xs text-[#666]">manifest.json · content.js · popup.html · icons</p>
    </div>
  );
}

function ExtExtensionsMock() {
  return (
    <MockBrowser url="chrome://extensions">
      <div className="flex items-center justify-between px-4 py-3.5">
        <p className="text-sm font-bold text-[#111]">Extensions</p>
        <span className="flex items-center gap-2 text-xs font-semibold text-[#333]">
          Developer mode
          <span className="relative h-5 w-9 rounded-full bg-[#16a34a]">
            <span className="absolute right-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow" />
          </span>
        </span>
      </div>
    </MockBrowser>
  );
}

function ExtLoadUnpackedMock() {
  return (
    <MockBrowser url="chrome://extensions">
      <div className="px-4 py-3.5">
        <div className="flex flex-wrap gap-2">
          <span className="rounded-lg bg-[#111] px-3 py-2 text-xs font-bold text-white ring-2 ring-[#16a34a] ring-offset-2">
            Load unpacked
          </span>
          <span className="rounded-lg bg-[#eef1f0] px-3 py-2 text-xs font-semibold text-[#555]">
            Pack extension
          </span>
          <span className="rounded-lg bg-[#eef1f0] px-3 py-2 text-xs font-semibold text-[#555]">
            Update
          </span>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-[#666]">
          A folder picker opens → choose <strong className="text-[#111]">extension</strong> → Select Folder.
        </p>
      </div>
    </MockBrowser>
  );
}

function ExtInstalledMock() {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] px-4 py-3.5">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#16a34a] text-xl text-white shadow">
        ⬇
      </span>
      <div>
        <p className="text-sm font-extrabold text-[#111]">Video Downloader</p>
        <p className="text-xs text-[#666]">Installed and on — no login, nothing else to set up</p>
      </div>
      <span className="ml-auto shrink-0 rounded-full bg-[#16a34a] px-2.5 py-1 text-xs font-extrabold text-white">
        ON
      </span>
    </div>
  );
}

function ExtVideoButtonMock() {
  return (
    <MockBrowser url="any website with a video">
      <div className="relative flex aspect-video items-center justify-center bg-[#111]">
        <span
          className="flex h-14 w-14 items-center justify-center rounded-full bg-white/15 text-2xl text-white"
          aria-hidden="true"
        >
          ▶
        </span>
        <span className="absolute right-2.5 top-2.5 flex h-11 w-11 items-center justify-center rounded-full border-2 border-white bg-[#16a34a] text-xl text-white shadow-[0_4px_14px_rgba(0,0,0,0.45)] ring-4 ring-[#16a34a]/40">
          ⬇
        </span>
      </div>
    </MockBrowser>
  );
}

function ExtensionDownloadButton({
  pkg,
  big,
}: {
  pkg: ExtensionPackage | undefined;
  big?: boolean;
}) {
  if (!pkg) {
    return (
      <span className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--chip)] px-5 py-3 text-base font-extrabold text-[var(--dim)]">
        Preparing the extension file…
      </span>
    );
  }
  if (!pkg.available) {
    return (
      <span className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--chip)] px-5 py-3 text-base font-extrabold text-[var(--dim)]">
        The extension file is being prepared — check back in a moment.
      </span>
    );
  }
  return (
    <a
      href={pkg.url}
      download="video-downloader-chrome-extension.zip"
      className={`btn-primary flex flex-1 items-center justify-center gap-2.5 rounded-xl px-5 font-extrabold ${
        big ? "py-4 text-lg" : "py-3 text-base"
      }`}
      aria-label={`Download the Chrome extension ZIP, version ${pkg.version}`}
    >
      <DownloadIcon />
      Download ZIP
    </a>
  );
}

type ArticlePicKind =
  | "zip"
  | "folder"
  | "extensions"
  | "load"
  | "installed"
  | "videobtn"
  | "panel"
  | "progress"
  | "popup";

function ArticlePic({ kind }: { kind: ArticlePicKind }) {
  return (
    <figure className="my-4">
      {kind === "zip" ? (
        <ExtZipMock />
      ) : kind === "folder" ? (
        <ExtFolderMock />
      ) : kind === "extensions" ? (
        <ExtExtensionsMock />
      ) : kind === "load" ? (
        <ExtLoadUnpackedMock />
      ) : kind === "installed" ? (
        <ExtInstalledMock />
      ) : kind === "videobtn" ? (
        <ExtVideoButtonMock />
      ) : kind === "panel" ? (
        <ExtPanelMock />
      ) : kind === "progress" ? (
        <ExtProgressMock />
      ) : (
        <ExtPopupMock />
      )}
    </figure>
  );
}

function AppsView({
  settings,
  onUseWeb,
  onHowToUse,
}: {
  settings: Settings | null;
  onUseWeb: () => void;
  onHowToUse: () => void;
}) {
  const stroke = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  const soonButton = (label: string) => (
    <button
      type="button"
      disabled
      className="flex flex-1 cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-[var(--chip)] px-5 py-3 text-base font-extrabold text-[var(--dim)] opacity-80"
      aria-label={`${label} — in development, coming soon`}
    >
      In development
    </button>
  );
  const apkIsExternal = (settings?.apkUrl ?? "").startsWith("http");
  const extPkgQuery = useQuery({
    queryKey: ["extension-package"],
    queryFn: () => api.getExtensionPackage({}),
    staleTime: 5 * 60 * 1000,
  });
  const extPkg = extPkgQuery.data;
  return (
    <main className="relative mx-auto w-full max-w-3xl px-4 pb-10 pt-8 sm:pt-10">
      <div className="rise text-center">
        <h1 className="font-display text-4xl font-extrabold">Download</h1>
        <p className="mx-auto mt-3 max-w-xl text-lg text-[var(--text)]/80">
          Every way to use {settings?.siteTitle ?? "Video Downloader"} — pick
          the one that fits your device. They all run the same downloader
          with the same qualities and MP3 options.
        </p>
      </div>
      <div className="mt-8 space-y-4">
        <AppCard
          name="Chrome — Web App"
          status="now"
          whatFor="The full downloader right inside Google Chrome — nothing to install and nothing to update. Open the site, paste a link, and download. Tip: use Chrome's menu → “Add to Home screen” (or “Install app”) to keep it one tap away, just like a real app."
          icon={
            <svg width="30" height="30" viewBox="0 0 24 24" {...stroke} aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <circle cx="12" cy="12" r="3.5" />
              <path d="M12 3v5.5M4.2 16.5l6-3M19.8 16.5l-6-3" />
            </svg>
          }
        >
          <button
            type="button"
            onClick={onUseWeb}
            className="btn-primary flex flex-1 items-center justify-center gap-2 rounded-xl px-5 py-3 text-base font-extrabold"
          >
            <DownloadIcon />
            Open the web app
          </button>
        </AppCard>

        <AppCard
          name="Chrome Extension"
          status="now"
          whatFor="For downloading while you browse: a green Download button appears right on the video in Chrome, opening a neat MP4 / MP3 list — tap a row and the file downloads in your browser, with % and speed. It is free and lives right here on this page (no Chrome Web Store): download the ZIP, then open “How to use” for the step-by-step picture guide."
          icon={
            <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M10 3.5a2.5 2.5 0 0 1 2 4v2h6.5A2.5 2.5 0 0 1 21 12v2.5h-2.3a2.5 2.5 0 1 0 0 5H21V21a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 21v-6.5h2.3a2.5 2.5 0 1 0 0-5H3V7.5A2.5 2.5 0 0 1 5.5 5H8V3.5h2z" transform="scale(0.92) translate(1 1)" />
            </svg>
          }
        >
          <div className="flex w-full flex-col gap-2">
            <div className="flex">
              <ExtensionDownloadButton pkg={extPkg} />
            </div>
            {extPkg?.available && (
              <p className="text-sm font-semibold text-[var(--dim)]">
                Version {extPkg.version} · {(extPkg.sizeBytes / 1024).toFixed(0)} KB ·
                free · no account, no login
              </p>
            )}
            <button
              type="button"
              onClick={onHowToUse}
              className="mt-1 self-start text-base font-extrabold text-[var(--accent-deep)] underline decoration-2 underline-offset-4 hover:text-[var(--accent)]"
              aria-label="How to use the Chrome extension — open the step-by-step picture guide in the Blog"
            >
              How to use →
            </button>
          </div>
        </AppCard>

        <AppCard
          name="Mobile App — Android"
          status="now"
          whatFor="The downloader as a real Android app: faster downloads, smoother performance, and a progress notification with the app logo when a file finishes. Install the APK directly, or get it from Google Play when the listing goes live."
          icon={<PhoneIcon />}
        >
          {settings ? (
            <>
              <a
                href={settings.apkUrl || "#"}
                {...(apkIsExternal
                  ? { target: "_blank", rel: "noreferrer" }
                  : { download: true })}
                className="btn-primary flex flex-1 items-center justify-center gap-3 rounded-xl px-5 py-3"
              >
                <PhoneIcon />
                <span className="text-left leading-tight">
                  <span className="block text-xs font-semibold uppercase tracking-wide opacity-85">
                    Android APK
                  </span>
                  <span className="block text-lg font-extrabold">{settings.appButtonText}</span>
                </span>
              </a>
              {settings.playStoreUrl ? (
                <a
                  href={settings.playStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-dark flex flex-1 items-center justify-center gap-3 rounded-xl px-5 py-3"
                >
                  <PlayIconSmall />
                  <span className="text-left leading-tight">
                    <span className="block text-xs font-semibold uppercase tracking-wide opacity-75">
                      Get it on
                    </span>
                    <span className="block text-lg font-extrabold">Google Play</span>
                  </span>
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  className="btn-dark flex flex-1 cursor-not-allowed items-center justify-center gap-3 rounded-xl px-5 py-3 opacity-70"
                  aria-label="Coming soon on Google Play"
                >
                  <PlayIconSmall />
                  <span className="text-left leading-tight">
                    <span className="block text-xs font-semibold uppercase tracking-wide opacity-75">
                      Coming soon on
                    </span>
                    <span className="block text-lg font-extrabold">Google Play</span>
                  </span>
                </button>
              )}
            </>
          ) : (
            <p className="text-base text-[var(--dim)]">Loading app links…</p>
          )}
        </AppCard>

        <AppCard
          name="PC App — Windows"
          status="soon"
          whatFor="A desktop app for Windows PCs and laptops: the same downloader in its own window, made for saving several videos in a row on a bigger screen. In development — the web app works in any Windows browser today."
          icon={
            <svg width="30" height="30" viewBox="0 0 24 24" {...stroke} aria-hidden="true">
              <rect x="3" y="4" width="18" height="12" rx="2" />
              <path d="M9 20h6M12 16v4" />
            </svg>
          }
        >
          {soonButton("PC App")}
        </AppCard>

        <AppCard
          name="Linux App"
          status="soon"
          whatFor="The same desktop downloader packaged for Linux. In development — meanwhile the web app runs in any Linux browser (Chrome, Firefox and others) with every feature available."
          icon={
            <svg width="30" height="30" viewBox="0 0 24 24" {...stroke} aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="m7 9 3 3-3 3M12.5 16H17" />
            </svg>
          }
        >
          {soonButton("Linux App")}
        </AppCard>

        <AppCard
          name="MacBook App — macOS"
          status="soon"
          whatFor="A native-feeling app for MacBook and other macOS machines, with the same qualities, MP3 options and no-watermark TikTok downloads. In development — on a Mac today, the web app in Chrome or Safari does everything it will do."
          icon={
            <svg width="30" height="30" viewBox="0 0 24 24" {...stroke} aria-hidden="true">
              <rect x="5" y="5" width="14" height="10" rx="1.5" />
              <path d="M3 18.5h18l-1.6 1.8a1.5 1.5 0 0 1-1.1.5H5.7a1.5 1.5 0 0 1-1.1-.5L3 18.5z" />
            </svg>
          }
        >
          {soonButton("MacBook App")}
        </AppCard>
      </div>
    </main>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState("");
  const [linkError, setLinkError] = useState("");
  const [pasteHint, setPasteHint] = useState("");
  const urlInputRef = useRef<HTMLInputElement>(null);
  const [listError, setListError] = useState("");
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [showSlow, setShowSlow] = useState(false);
  // True from the moment a lookup starts until the video resolves —
  // covers the server-side lookup call itself, when no video row
  // exists yet for the poll to see. Drives the Processing state
  // inside the green Download button.
  const [lookupActive, setLookupActive] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  // Top-menu page: the downloader itself ("home") or one of the
  // menu pages — Blog, Donate, Support, Download (apps). Switching
  // is pure view state; nothing reloads.
  const [page, setPage] = useState<"home" | "blog" | "donate" | "support" | "apps" | "sitemap">("home");
  // Which blog post's own page is open (its slug), or null for the
  // Blog index. Mirrored into the address as #/blog/<slug> so a
  // post link lands straight on that post's page.
  const [blogSlug, setBlogSlug] = useState<string | null>(null);
  const [adOpen, setAdOpen] = useState(false);
  const [boxFocus, setBoxFocus] = useState(false);
  const [pulseOn, setPulseOn] = useState(false);
  // SnapWC-style extras: red border on the field after an empty
  // submit, the staged % under the button while processing, the
  // green success toast, and Copy Title feedback.
  const [boxError, setBoxError] = useState(false);
  const [stagePct, setStagePct] = useState(0);
  const [toast, setToast] = useState(false);
  const [copiedTitle, setCopiedTitle] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  // PWA install: the bottom install banner + the manual
  // Add-to-Home-Screen steps sheet (used when the browser offers
  // no install prompt of its own).
  const pwa = usePwaInstall();
  const [installStepsOpen, setInstallStepsOpen] = useState(false);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const detected = detectPlatform(url);

  const focusBox = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    window.setTimeout(() => urlInputRef.current?.focus(), 250);
  };

  const triggerPulse = () => {
    setPulseOn(true);
    window.setTimeout(() => setPulseOn(false), 480);
  };

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.getSettings({}),
  });
  const settings = settingsQuery.data ?? null;

  // SEO head: the page title, meta description, keywords and
  // social-share tags come from the owner-editable SEO settings
  // (Admin → Search & SEO), so what a search engine or a shared
  // link shows always matches the site. While a blog post's own
  // page is open, the post owns the head instead (its own title,
  // description and BlogPosting data — see applyPostHead).
  useEffect(() => {
    if (page === "blog" && blogSlug) return;
    applySiteHead(settings);
  }, [settings, page, blogSlug]);

  // Blog post addresses: opening the site on #/blog/<slug> (or the
  // hash changing to one) lands on that post's own page; the hash
  // follows along as the reader moves between the index and posts.
  useEffect(() => {
    const applyHash = () => {
      const match = window.location.hash.match(/^#\/blog(?:\/(.+))?$/);
      if (!match) return;
      setPage("blog");
      const raw = match[1];
      if (!raw) {
        setBlogSlug(null);
        return;
      }
      try {
        setBlogSlug(decodeURIComponent(raw));
      } catch {
        setBlogSlug(raw);
      }
    };
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, []);

  useEffect(() => {
    if (page === "blog") {
      const target = blogSlug ? `#/blog/${blogSlug}` : "#/blog";
      if (window.location.hash !== target) {
        window.history.replaceState(null, "", target);
      }
    } else if (window.location.hash.startsWith("#/blog")) {
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    }
  }, [page, blogSlug]);

  // Admin address: the site address + "/" + the owner-chosen admin
  // URL name (Admin → "Admin URL name", default "admin") opens the
  // Admin page. Inside this app the address rides in the hash
  // (#/<name>); on the owner's own domain the same check also reads
  // the real path's last segment, so yoursite.com/<name> lands here
  // too. Only the CURRENT name opens it — renaming retires the old
  // address. The password login still gates the page itself.
  const adminPath = settings?.adminPath ?? "admin";
  useEffect(() => {
    if (!settings) return;
    const slug = document
      .querySelector("[data-generated-space-slug]")
      ?.getAttribute("data-generated-space-slug");
    const check = () => {
      const hash = window.location.hash
        .replace(/^#\/?/, "")
        .replace(/\/+$/, "")
        .toLowerCase();
      if (hash === adminPath) {
        setShowAdmin(true);
        return;
      }
      const lastSeg = (window.location.pathname
        .replace(/\/+$/, "")
        .split("/")
        .pop() ?? ""
      ).toLowerCase();
      // The artifact's own route segment is the site itself, never
      // an admin address.
      if (lastSeg && lastSeg !== slug && lastSeg === adminPath) {
        setShowAdmin(true);
      }
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, [settings, adminPath]);

  const closeAdmin = () => {
    setShowAdmin(false);
    const hash = window.location.hash
      .replace(/^#\/?/, "")
      .replace(/\/+$/, "")
      .toLowerCase();
    if (hash === adminPath) {
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    }
  };

  // A result lands in pieces: the row flips to "ready" with title +
  // formats first, and the thumbnail is fetched and patched in right
  // after (and can need a server-side retry); a Pinterest result's
  // HLS tier sizes land the same way, measured in the background
  // just after the lookup. If polling stops at the first "ready"
  // snapshot, the card sits on that partial snapshot forever — the
  // recurring missing-thumbnail bug. So a ready-but-incomplete
  // result (no thumbnail yet, no formats yet, or a Pinterest video
  // row still missing its size) keeps polling for up to 90 seconds.
  const incompleteSinceRef = useRef<{ id: number; since: number } | null>(null);

  const videoQuery = useQuery({
    queryKey: ["video", currentId],
    // Nothing is fetched until the user pastes a link in this session —
    // the page must open on an empty paste box, never a leftover video.
    enabled: currentId != null,
    queryFn: () => api.getVideo({ videoDbId: currentId ?? 0 }),
    refetchInterval: (query) => {
      const v = query.state.data?.video;
      if (!v) return false;
      const active =
        v.status === "fetching" ||
        v.downloads.some((d) => d.status === "downloading" || d.status === "storing");
      // Tight polling while anything is in flight — speed is a top
      // requirement; the user should see results/downloads the
      // moment they land, not seconds later.
      if (active) return 1000;
      // A Pinterest result with unsized video rows is incomplete
      // too: its lower tiers are HLS playlists whose real sizes are
      // measured server-side in the background right after the
      // lookup (the segment sums take ~13s), and they pop into the
      // rows as soon as they land. Scoped to Pinterest — other
      // platforms may legitimately show no size on a row, and
      // their results must not spin here.
      const sizesPending =
        v.platform === "Pinterest" &&
        v.formats.some((f) => f.kind === "video" && f.filesizeExact == null);
      if (
        v.status === "ready" &&
        (!v.thumbnailSrc || v.formats.length === 0 || sizesPending)
      ) {
        const w = incompleteSinceRef.current;
        if (w && w.id === v.id && Date.now() - w.since < 90_000) return 1500;
      }
      return false;
    },
  });
  const video = videoQuery.data?.video ?? null;

  useEffect(() => {
    const incomplete =
      video?.status === "ready" &&
      (!video.thumbnailSrc ||
        video.formats.length === 0 ||
        (video.platform === "Pinterest" &&
          video.formats.some(
            (f) => f.kind === "video" && f.filesizeExact == null,
          )));
    if (incomplete && video) {
      if (incompleteSinceRef.current?.id !== video.id) {
        incompleteSinceRef.current = { id: video.id, since: Date.now() };
      }
    } else {
      incompleteSinceRef.current = null;
    }
  }, [video]);

  const lookupMut = useMutation({
    mutationFn: (u: string) => api.lookupVideo({ url: u }),
    onSuccess: (data) => {
      if (!data.ok) {
        setLookupActive(false);
        setLinkError(data.error);
        if (data.videoDbId) setCurrentId(data.videoDbId);
        return;
      }
      setLinkError("");
      setCurrentId(data.videoDbId);
      void queryClient.invalidateQueries({ queryKey: ["video"] });
      void queryClient.invalidateQueries({ queryKey: ["videos"] });
    },
    onError: () => {
      setLookupActive(false);
      setLinkError("Something went wrong — please try again.");
    },
  });

  // One entry point for every lookup start (submit + the Try again
  // buttons): flips lookupActive on so the Download button's
  // Processing state (hourglass + "Processing...") covers the WHOLE
  // wait — including the seconds the lookup call itself is still
  // running on the server.
  const startLookup = (u: string, opts?: { watchdogRetry?: boolean }) => {
    // The PREVIOUS video's results leave the screen the instant a
    // new lookup starts (owner's rule): its MP4/MP3 quality rows,
    // download rows and cards must not sit under the new link's
    // Processing state. Every result surface renders from `video`,
    // which follows currentId — clearing the id here hides them
    // all at once, synchronously with the tap. The new lookup's
    // onSuccess sets the new id when it lands. The scroll/tab
    // one-shot guards reset too, so the NEW results still
    // auto-scroll and open on the Video tab when they arrive.
    setCurrentId(null);
    setToast(false);
    setLocalBusy({});
    setLocalDone({});
    scrolledForRef.current = 0;
    tabForVideoRef.current = null;
    // A fresh lookup restarts the stuck-lookup watchdog's 45s
    // clock and clears any gave-up state — except when this IS
    // the watchdog's own retry, which must keep its budget
    // (stuckCount) or it would retry forever and never give up.
    processingSinceRef.current = Date.now();
    if (!opts?.watchdogRetry) {
      setGaveUp(false);
      setStuckCount(0);
    }
    setLookupActive(true);
    lookupMut.mutate(u);
  };

  // NO auto-start (owner's rule): pasting a link never starts
  // anything by itself — the user taps Get Download Links, and that
  // tap (which the download-click ad system hangs off) is what
  // starts Processing.

  // AUTO-SCROLL (owner's rule): the moment the download options
  // appear, the page smooth-scrolls down to them by itself — the
  // user sees the options arrive and never scrolls manually. Fires
  // exactly once per video, at the moment it becomes ready.
  const resultsRef = useRef<HTMLElement>(null);
  const scrolledForRef = useRef(0);
  const readyVideoId = video?.status === "ready" ? video.id : null;
  useEffect(() => {
    if (readyVideoId == null || scrolledForRef.current === readyVideoId) {
      return;
    }
    scrolledForRef.current = readyVideoId;
    const t = window.setTimeout(() => {
      resultsRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 60);
    return () => window.clearTimeout(t);
  }, [readyVideoId]);

  const syncMut = useMutation({
    mutationFn: (videoDbId: number) => api.syncDownloads({ videoDbId }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["video"] });
      void queryClient.invalidateQueries({ queryKey: ["downloads"] });
    },
  });
  const syncMutate = syncMut.mutate;

  const activeKey =
    video?.downloads
      .filter((d) => d.status === "downloading" || d.status === "storing")
      .map((d) => d.id)
      .join(",") ?? "";
  const activeVideoId = video?.id;
  useEffect(() => {
    if (!activeKey || !activeVideoId) return;
    syncMutate(activeVideoId);
    const t = setInterval(() => syncMutate(activeVideoId), 1500);
    return () => clearInterval(t);
  }, [activeKey, activeVideoId, syncMutate]);

  // Processing covers the entire lookup wait: from the tap (the
  // lookup call still running server-side, no video row yet) through
  // the background-fetch poll, until the video resolves.
  const processing =
    lookupActive || lookupMut.isPending || video?.status === "fetching";

  // The lookup is over once the video lands in any final state.
  // Keyed on the video object (not just its status) so a cached link
  // that comes back already-final still clears the card; the
  // isPending guard keeps a retry tap from clearing it mid-call.
  const lookupPending = lookupMut.isPending;
  useEffect(() => {
    if (video && video.status !== "fetching" && !lookupPending) {
      setLookupActive(false);
    }
  }, [video, lookupPending]);

  useEffect(() => {
    if (!processing) {
      setShowSlow(false);
      return;
    }
    setShowSlow(false);
    const t = setTimeout(() => setShowSlow(true), 5000);
    return () => clearTimeout(t);
  }, [processing]);

  // SnapWC-style staged progress: while processing, the % under the
  // button climbs in jumps (0 → 5 → 36 → …) and stalls near the top
  // until the lookup lands; the bar and % vanish when it finishes.
  useEffect(() => {
    if (!processing) {
      setStagePct(0);
      return;
    }
    // The first stage applies IMMEDIATELY (same frame as the tap):
    // Processing must feel instant, never sit at 0% for a beat.
    setStagePct(5);
    const stages = [14, 24, 36, 47, 58, 69, 79, 87, 92];
    let i = 0;
    const iv = setInterval(() => {
      if (i < stages.length) {
        setStagePct(stages[i] ?? 0);
        i += 1;
      }
    }, 500);
    return () => clearInterval(iv);
  }, [processing]);

  // Green success toast the moment a lookup lands on a ready video.
  const readyStatus = video?.status;
  const wasReadyRef = useRef(false);
  useEffect(() => {
    const ready = readyStatus === "ready";
    if (ready && !wasReadyRef.current) {
      setToast(true);
      const t = setTimeout(() => setToast(false), 4000);
      wasReadyRef.current = ready;
      return () => clearTimeout(t);
    }
    wasReadyRef.current = ready;
    return undefined;
  }, [readyStatus]);

  const startMut = useMutation({
    mutationFn: (args: { videoDbId: number; formatDbId: number }) =>
      api.startDownload(args),
    onSuccess: () => {
      setListError("");
      void queryClient.invalidateQueries({ queryKey: ["video"] });
      void queryClient.invalidateQueries({ queryKey: ["downloads"] });
    },
    onError: () => setListError("Couldn't start the download — please try again."),
  });

  const deleteVideoMut = useMutation({
    mutationFn: (id: number) => api.deleteVideo({ id }),
    onSuccess: (_data, id) => {
      if (id === currentId) setCurrentId(null);
      void queryClient.invalidateQueries({ queryKey: ["videos"] });
      void queryClient.invalidateQueries({ queryKey: ["downloads"] });
      void queryClient.invalidateQueries({ queryKey: ["video"] });
    },
    onError: () => setListError("Couldn't delete that — please try again."),
  });

  // One Download tap in the installed app also asks for
  // notification permission (a user gesture, so the browser will
  // actually show the prompt): that is what lets the app post its
  // download progress / complete notifications. In a browser tab
  // nothing is asked — the browser's own download bar is the UI.
  const startDownload = (videoDbId: number, formatDbId: number) => {
    if (pwa.standalone) void requestNotificationPermission();
    startMut.mutate({ videoDbId, formatDbId });
  };

  // LOCAL-WAY downloads (owner's rule — the bypass that keeps mass
  // traffic from getting the server's IP blocked): when a format
  // is ONE complete file with sound, the server exposes its CDN
  // URL (format.directUrl) and the tap first tries to fetch the
  // file with the VISITOR's own browser/IP and save it straight
  // to the device — the platform sees a single person downloading,
  // not a server. The bytes are fetched and saved as a blob
  // download; the browser never navigates to the CDN URL (the old
  // lane that opened files as playback is not coming back). If the
  // browser fetch fails for ANY reason — the CDN refuses
  // cross-origin reads (some do), the signed link expired, the
  // network dropped — the SAME tap automatically falls back to
  // the server job: one tap, no second-step button, no dead end.
  // Files over ~128 MB skip the local attempt (holding a huge
  // file in phone memory is unreliable) and go straight to the
  // server. Merged formats and MP3s have no directUrl and always
  // use the server, whose route chain rotates and fails over.
  const [localBusy, setLocalBusy] = useState<Record<number, boolean>>({});
  const [localDone, setLocalDone] = useState<Record<number, boolean>>({});
  const handleRowDownload = async (formatDbId: number) => {
    const v = video;
    const format = v?.formats.find((f) => f.id === formatDbId);
    if (!v || !format) return;
    const direct = format.directUrl;
    const tooBigForLocal =
      (format.filesizeExact ?? 0) > 128 * 1024 * 1024;
    if (!direct || tooBigForLocal) {
      startDownload(v.id, formatDbId);
      return;
    }
    setLocalBusy((m) => ({ ...m, [formatDbId]: true }));
    // Hang guard: a phone webview can stall a fetch indefinitely
    // (backgrounded tab, throttled connection) without ever
    // settling the promise — the row would sparkle forever and
    // the server fallback would never fire, which reads exactly
    // like "the download doesn't work". If the file hasn't fully
    // arrived within 150 seconds the attempt is aborted and the
    // server takes over on the same tap.
    const ctrl = new AbortController();
    const killer = window.setTimeout(() => ctrl.abort(), 150_000);
    try {
      const res = await fetch(direct, {
        referrerPolicy: "no-referrer",
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error("cdn refused");
      const blob = await res.blob();
      if (blob.size === 0) throw new Error("empty file");
      const extMatch = /\.([a-z0-9]{3,4})(?:[?#]|$)/i.exec(direct);
      const ext = extMatch ? extMatch[1]!.toLowerCase() : "mp4";
      const base =
        (v.title || "video")
          .replace(/[\\/:*?"<>|]+/g, " ")
          .trim()
          .slice(0, 80) || "video";
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = `${base} - ${format.label}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 30_000);
      setLocalDone((m) => ({ ...m, [formatDbId]: true }));
    } catch {
      // Local way blocked, failed or hung past the guard — the
      // server takes over on the same tap, exactly as every
      // download worked before.
      startDownload(v.id, formatDbId);
    } finally {
      window.clearTimeout(killer);
      setLocalBusy((m) => ({ ...m, [formatDbId]: false }));
    }
  };

  const markMut = useMutation({
    mutationFn: (id: number) => api.markDownloaded({ id }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["video"] });
      void queryClient.invalidateQueries({ queryKey: ["downloads"] });
    },
  });
  const markMutate = markMut.mutate;

  // Sweep expired files whenever the page opens (a scheduled job also
  // runs the same cleanup every 10 minutes).
  const cleanupMut = useMutation({
    mutationFn: () => api.cleanupExpiredDownloads({}),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["video"] });
      void queryClient.invalidateQueries({ queryKey: ["downloads"] });
    },
  });
  const cleanupMutate = cleanupMut.mutate;
  useEffect(() => {
    cleanupMutate();
  }, [cleanupMutate]);

  const pasteFromClipboard = async () => {
    // Rule: anything copied → one tap pastes it into the box immediately.
    // Empty clipboard → say so. Denied/unavailable → never silent either:
    // point at the long-press route and focus the box.
    let text: string | null = null;
    try {
      // May be undefined in non-secure contexts, and readText() rejects
      // when the browser denies clipboard permission (common on mobile).
      text = (await navigator.clipboard?.readText()) ?? null;
    } catch {
      text = null;
    }
    if (text == null) {
      // Same wording SnapWC shows when the browser's clipboard Allow
      // prompt is denied — the tap asks for access properly and says
      // so plainly when it isn't granted.
      setPasteHint("Failed to paste content. Please allow clipboard access.");
      urlInputRef.current?.focus();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) {
      setPasteHint("Nothing copied yet — copy a video link first, then tap Paste.");
      urlInputRef.current?.focus();
      return;
    }
    setPasteHint("");
    setLinkError("");
    setBoxError(false);
    setUrl(trimmed);
  };

  const submit = () => {
    const u = extractUrl(url) || url.trim();
    if (!u) {
      // SnapWC behaviour: empty submit → red border on the field +
      // "Please enter the video link..." under it.
      setBoxError(true);
      setLinkError("Please enter the video link...");
      return;
    }
    setBoxError(false);
    setLinkError("");
    setGaveUp(false);
    setStuckCount(0);
    setAutoRetryCount(0);
    startLookup(u);
  };

  const downloadFor = (formatDbId: number) =>
    video?.downloads.find((d) => d.formatDbId === formatDbId);

  const failedStatuses = ["blocked", "failed", "login", "region"];
  // Download-click ad gate (owner-controlled in Admin, off by
  // default): first Download tap shows the ad, second tap downloads.
  const adGateActive = !!(
    settings?.adDownload?.enabled && settings.adDownload.code.trim()
  );
  const isTikTok = video?.platform === "TikTok";
  // The flow is ordered: video qualities first, then the audio choice.
  const videoFormats = video?.formats.filter((f) => f.kind !== "audio") ?? [];
  const audioFormats = video?.formats.filter((f) => f.kind === "audio") ?? [];
  // The post's own caption text (from the source, via the server).
  // Shown only when it exists and isn't just the title repeated.
  const captionText = (video?.description ?? "").trim();
  const hasCaption =
    captionText.length > 0 && captionText !== (video?.title ?? "").trim();

  // The highest MP3 bitrate this video's own audio can feed — the
  // Audio tab explains itself when the ladder stops below 128K.
  const topAudioBitrate = audioFormats.reduce<number | null>(
    (m, f) =>
      f.audioBitrate != null && (m == null || f.audioBitrate > m)
        ? f.audioBitrate
        : m,
    null,
  );

  // Preview keeps the video's real orientation: the ratio comes from the
  // thumbnail's natural dimensions (which match the video's own shape).
  const [thumbRatio, setThumbRatio] = useState<number | null>(null);
  const currentVideoId = video?.id;
  useEffect(() => {
    setThumbRatio(null);
    setCaptionExpanded(false);
    setCopiedCaption(false);
  }, [currentVideoId]);

  // Results menu (owner's design): two tabs — Video and MP3
  // (Audio) — and only the chosen list is shown. Each new video
  // starts on Video (or on Audio when the link has no video at
  // all); the user's own tab taps are never overridden.
  const [resultTab, setResultTab] = useState<"video" | "audio">("video");
  const tabForVideoRef = useRef<number | null>(null);
  useEffect(() => {
    if (!video) return;
    if (tabForVideoRef.current !== video.id) {
      tabForVideoRef.current = video.id;
      setResultTab(
        video.formats.some((f) => f.kind !== "audio") ? "video" : "audio",
      );
    }
  }, [video]);

  // No history and no Save/complete UI: once every started download
  // has finished (and auto-downloaded straight to the device), the
  // screen quietly clears itself after 30 seconds — the box resets
  // and the server records are deleted.
  const doneDownloads =
    video?.status === "ready"
      ? video.downloads.filter((d) => d.status === "done")
      : [];
  const anyActiveDl =
    video?.downloads.some(
      (d) => d.status === "downloading" || d.status === "storing",
    ) ?? false;
  const showComplete = !!video && doneDownloads.length > 0 && !anyActiveDl;
  const completeKey = showComplete
    ? doneDownloads.map((d) => d.id).join(",")
    : "";
  const completeVideoId = showComplete ? video.id : null;
  const deleteVideoMutate = deleteVideoMut.mutate;

  // No Save prompt, no complete card (owner's rule): the moment a
  // file is ready it downloads STRAIGHT to the device — the browser's
  // own download bar/notification is the progress UI. Each finished
  // download is auto-triggered exactly once; the row keeps a plain
  // Download link in case the browser blocked the automatic one.
  const autoDownloadedRef = useRef<Set<number>>(new Set());
  useEffect(() => {
    for (const d of doneDownloads) {
      if (autoDownloadedRef.current.has(d.id)) continue;
      autoDownloadedRef.current.add(d.id);
      markMutate(d.id);
      try {
        const a = document.createElement("a");
        a.href = d.downloadUrl;
        a.download = d.fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch {
        // The row's own Download link still works with a real tap.
      }
    }
  }, [doneDownloads, markMutate]);

  // Installed app only: live download speed for the progress card
  // and the notifications. Speed is derived from the server's own
  // progress reports — bytes done ≈ progress% × the format's exact
  // size (or the finished size once known) — sampled on each poll
  // and smoothed, never invented: when no exact size is known, no
  // speed is shown.
  const dlSpeedRef = useRef<
    Map<number, { bytes: number; at: number; speed: number }>
  >(new Map());
  const [dlSpeeds, setDlSpeeds] = useState<Record<number, number>>({});
  useEffect(() => {
    if (!video) return;
    const now = Date.now();
    let changed = false;
    const next: Record<number, number> = { ...dlSpeeds };
    for (const d of video.downloads) {
      if (d.status !== "downloading" && d.status !== "storing") {
        if (dlSpeedRef.current.delete(d.id) && d.id in next) {
          delete next[d.id];
          changed = true;
        }
        continue;
      }
      const format = video.formats.find((f) => f.id === d.formatDbId);
      const total =
        format?.filesizeExact ?? (d.sizeBytes > 0 ? d.sizeBytes : null);
      if (!total) continue;
      const bytes = (Math.min(100, Math.max(0, d.progress)) / 100) * total;
      const last = dlSpeedRef.current.get(d.id);
      if (!last) {
        dlSpeedRef.current.set(d.id, { bytes, at: now, speed: 0 });
        continue;
      }
      const dt = (now - last.at) / 1000;
      if (dt < 0.5) continue;
      const instant = Math.max(0, (bytes - last.bytes) / dt);
      const speed = Math.round(last.speed * 0.5 + instant * 0.5);
      dlSpeedRef.current.set(d.id, { bytes, at: now, speed });
      if (
        Math.abs(speed - (next[d.id] ?? 0)) > 1024 ||
        speed > 0 !== ((next[d.id] ?? 0) > 0)
      ) {
        next[d.id] = speed;
        changed = true;
      }
    }
    if (changed) setDlSpeeds(next);
    // dlSpeeds is read as a change-detection snapshot only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video]);

  // Installed app only: the download notifications themselves.
  // Progress updates reuse one notification per download (same
  // tag) and are throttled — a new % at least 5 points on, or 4
  // seconds since the last one — and the finished file replaces it
  // with "Download complete — tap to open".
  const dlNotifyRef = useRef<
    Map<number, { status: string; pct: number; at: number }>
  >(new Map());
  useEffect(() => {
    if (!pwa.standalone || !video) return;
    const now = Date.now();
    for (const d of video.downloads) {
      const prev = dlNotifyRef.current.get(d.id);
      const tag = `vd-download-${d.id}`;
      const name = d.fileName || `${video.title || "Video"} — ${d.label}`;
      if (d.status === "downloading" || d.status === "storing") {
        const pct = Math.max(0, Math.min(100, d.progress));
        const due =
          !prev ||
          prev.status !== d.status ||
          pct - prev.pct >= 5 ||
          now - prev.at >= 4000;
        if (due) {
          dlNotifyRef.current.set(d.id, { status: d.status, pct, at: now });
          const speed = dlSpeeds[d.id] ?? 0;
          void showAppNotification(
            name,
            `Downloading… ${pct}%${speed > 0 ? ` · ${formatSize(speed)}/s` : ""}`,
            tag,
            true,
          );
        }
      } else if (d.status === "done" && prev?.status !== "done") {
        dlNotifyRef.current.set(d.id, { status: "done", pct: 100, at: now });
        void showAppNotification(
          name,
          "Download complete — tap to open",
          tag,
          false,
        );
      } else if (d.status === "failed" && prev?.status !== "failed") {
        dlNotifyRef.current.set(d.id, { status: "failed", pct: 0, at: now });
        void showAppNotification(
          name,
          "Download failed — open the app to try again",
          tag,
          false,
        );
      }
    }
  }, [pwa.standalone, video, dlSpeeds]);

  // Silent no-history cleanup: once everything has finished, the
  // screen quietly resets to the empty paste box after 30 seconds
  // and the server records are deleted. No card, no countdown.
  useEffect(() => {
    if (!completeKey || completeVideoId == null) return;
    const t = setTimeout(() => {
      deleteVideoMutate(completeVideoId);
      setUrl("");
    }, 30_000);
    return () => clearTimeout(t);
  }, [completeKey, completeVideoId, deleteVideoMutate]);

  // What a Try again tap re-runs: the looked-up row's URL when there
  // is one, otherwise whatever is still sitting in the paste box.
  const retryUrl = video?.url ?? url.trim();

  // Auto-resolver (owner's rule — the site must not give up on a
  // link): when a lookup lands blocked/failed, the site retries on
  // its own in the background up to 2 more times (the server races
  // fresh routes on every attempt). Only after those are exhausted
  // does the gentle message appear. Login-walled (private) posts are
  // the one honest exception — no route can open them, so they go
  // straight to the gentle explanation without pointless retries.
  const [autoRetryCount, setAutoRetryCount] = useState(0);
  // The retry budget resets when a DIFFERENT video becomes current
  // — not when currentId passes through null, which it now does on
  // every lookup start (startLookup clears the previous results
  // the instant Processing begins). Without the guard, a re-lookup
  // of the SAME failing video would reset its own budget on the
  // way through and retry forever instead of stopping at 2.
  const retryBudgetForRef = useRef<number | null>(null);
  useEffect(() => {
    if (currentId == null) return;
    if (retryBudgetForRef.current !== currentId) {
      retryBudgetForRef.current = currentId;
      setAutoRetryCount(0);
    }
  }, [currentId]);
  const failedVideoId =
    video && (video.status === "blocked" || video.status === "failed")
      ? video.id
      : null;
  const failedVideoUrl = failedVideoId != null ? (video?.url ?? null) : null;
  useEffect(() => {
    if (failedVideoId == null || !failedVideoUrl || autoRetryCount >= 2) return;
    const t = setTimeout(() => {
      setAutoRetryCount((c) => c + 1);
      startLookup(failedVideoUrl);
    }, 6000);
    return () => clearTimeout(t);
    // startLookup is re-created per render; the retry is keyed on
    // the failed video + attempt count only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failedVideoId, failedVideoUrl, autoRetryCount]);
  const autoRetrying = failedVideoId != null && autoRetryCount < 2;

  // Stuck-lookup watchdog (owner's rule — never leave the user
  // staring at a Processing state that goes nowhere): if a lookup
  // stays in "fetching" for over 45 seconds, re-run it on fresh
  // routes (up to 2 times). If it STILL hasn't landed, stop the
  // spinner and show the gentle card with a Try again button
  // instead of an endless wait.
  const [stuckCount, setStuckCount] = useState(0);
  const [gaveUp, setGaveUp] = useState(false);
  const processingSinceRef = useRef<number | null>(null);
  useEffect(() => {
    if (processing) {
      if (processingSinceRef.current == null) {
        processingSinceRef.current = Date.now();
      }
    } else {
      processingSinceRef.current = null;
    }
  }, [processing]);
  useEffect(() => {
    const iv = setInterval(() => {
      const since = processingSinceRef.current;
      if (since == null || Date.now() - since < 45_000) return;
      // Catch-up: the lookup already landed in a final state but
      // the busy flag is still up — clear it here instead of
      // firing another lookup at a result that already arrived.
      if (video?.status && video.status !== "fetching") {
        setLookupActive(false);
        processingSinceRef.current = null;
        return;
      }
      if (stuckCount < 2) {
        setStuckCount((c) => c + 1);
        processingSinceRef.current = Date.now();
        if (retryUrl) startLookup(retryUrl, { watchdogRetry: true });
      } else {
        setGaveUp(true);
        setLookupActive(false);
        processingSinceRef.current = null;
      }
    }, 5000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stuckCount, retryUrl, video?.status]);
  useEffect(() => {
    if (video?.status === "ready") setGaveUp(false);
  }, [video?.status]);

  if (showAdmin) {
    return (
      <div className="relative min-h-screen overflow-x-clip bg-[var(--bg)] text-[var(--text)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        {settings ? (
          <AdminPanel settings={settings} onClose={closeAdmin} />
        ) : (
          <main className="mx-auto w-full max-w-2xl px-4 pb-16 pt-16 text-center">
            <div
              className="spinner mx-auto h-12 w-12 rounded-full border-4 border-[var(--border)] border-t-[var(--accent)]"
              aria-hidden="true"
            />
            <p className="mt-4 text-base text-[var(--dim)]">Loading admin…</p>
          </main>
        )}
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />

      {/* Success toast — the one green element, SnapWC style */}
      {toast && (
        <div
          role="status"
          className="toast-in fixed inset-x-0 top-4 z-50 mx-auto flex w-fit max-w-[92vw] items-center gap-2 whitespace-nowrap rounded-full bg-[#16a34a] px-5 py-2.5 text-base font-bold text-white shadow-[0_16px_36px_-10px_rgba(22,163,74,0.65)]"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/25">
            <CheckIcon />
          </span>
          Download links generated
        </div>
      )}

      {/* Top bar — SnapWC layout: floating white pill, logo left.
          No platform-name links up here (owner's call — platforms
          live in the chips by the paste box). On PC the Blog /
          Donate / Support / Download menu sits UP in this bar, on
          the right where the platform links used to be; on mobile
          the menu stays in its own row below the bar, unchanged.
          Our own name, our own logo mark. */}
      <header className="mx-auto w-full max-w-6xl px-3 pt-3 sm:px-4">
        <div className="flex items-center gap-4 rounded-2xl border border-[#eef1f5] bg-white px-4 py-3 shadow-[0_14px_34px_-14px_rgba(28,41,66,0.28)]">
          <button
            type="button"
            onClick={() => {
              setPage("home");
              focusBox();
            }}
            aria-label={`${settings?.siteTitle ?? "Video Downloader"} — back to the download box`}
            className="flex shrink-0 items-center gap-2"
          >
            <svg width="32" height="32" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#16a34a"
                d="M7.2 18.2a4.9 4.9 0 0 1-.6-9.74 6.1 6.1 0 0 1 11.83 1.28A4.3 4.3 0 0 1 17.6 18.2H7.2z"
              />
              <path
                d="M12 9.6v5M9.9 12.7 12 14.8l2.1-2.1M9.4 16.9h5.2"
                fill="none"
                stroke="#fff"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="font-display text-xl font-extrabold tracking-tight">
              {settings?.siteTitle ?? "Video Downloader"}
            </span>
          </button>

          {/* PC menu — Blog / Donate / Support / Download (apps),
              up in the top bar on the right (owner's call: this is
              where the platform links used to sit). Desktop only;
              on mobile the same menu stays in the row below. */}
          <nav
            aria-label="Menu"
            className="ml-auto hidden items-center gap-1.5 sm:flex"
          >
            {(
              [
                { key: "blog", label: "Blog" },
                { key: "donate", label: "Donate" },
                { key: "support", label: "Support" },
                { key: "apps", label: "Download" },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setPage(item.key);
                  if (item.key === "blog") setBlogSlug(null);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                aria-current={page === item.key ? "page" : undefined}
                className={`rounded-xl px-4 py-2 text-base font-extrabold transition ${
                  page === item.key
                    ? "bg-[var(--accent)] text-white shadow-[0_8px_20px_-8px_rgba(22,163,74,0.7)]"
                    : "text-[var(--text)] hover:bg-[var(--accent-soft)]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>

        {/* Mobile menu — Blog / Donate / Support / Download (apps).
            Stays exactly where it is on phones (owner's call): its
            own row under the top bar. Hidden on PC, where the menu
            lives up in the bar instead. The active page is filled
            green, the rest are plain pills. */}
        <nav
          aria-label="Menu"
          className="mt-2 flex items-center gap-1.5 rounded-2xl border border-[#eef1f5] bg-white p-1.5 shadow-[0_14px_34px_-14px_rgba(28,41,66,0.28)] sm:hidden"
        >
          {(
            [
              { key: "blog", label: "Blog" },
              { key: "donate", label: "Donate" },
              { key: "support", label: "Support" },
              { key: "apps", label: "Download" },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setPage(item.key);
                if (item.key === "blog") setBlogSlug(null);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              aria-current={page === item.key ? "page" : undefined}
              className={`flex-1 rounded-xl px-3 py-2.5 text-base font-extrabold transition ${
                page === item.key
                  ? "bg-[var(--accent)] text-white shadow-[0_8px_20px_-8px_rgba(22,163,74,0.7)]"
                  : "text-[var(--text)] hover:bg-[var(--accent-soft)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      {page === "home" ? (
        <>
      <main className="relative mx-auto w-full max-w-5xl px-4 pb-10 pt-8 sm:pt-10">
        {/* Top ad slot */}
        {settings && (
          <div className="mx-auto mb-8 max-w-2xl">
            <AdSlot slot={settings.adTop} label="Top" />
          </div>
        )}

        {/* Hero — SnapWC style: huge gradient headline, plain subtitle */}
        <div className="rise text-center">
          <h1 className="font-display mx-auto max-w-3xl text-4xl font-extrabold leading-[1.14] sm:text-[3.4rem] sm:leading-[1.1]">
            <span className="headline-gradient">
              <HeadlineText
                text={
                  settings
                    ? settings.homepageHeadline
                    : "Download Facebook, Instagram & TikTok Videos Online"
                }
              />
            </span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-[var(--text)]/80 sm:text-xl">
            {settings ? (
              settings.siteDescription
            ) : (
              <>
                Paste any social video link and save it in seconds — up to{" "}
                <strong className="text-[var(--text)]">4K</strong>, TikTok{" "}
                <strong className="text-[var(--text)]">without the watermark</strong>, or
                just the <strong className="text-[var(--text)]">MP3</strong>. No account,
                no software, no fees.
              </>
            )}
          </p>
        </div>

        {/* Paste box — SnapWC layout, big and spacious: one long
            white rounded field (chain icon left; × clear + clipboard
            Paste right, inside the field) beside a tall bright-blue
            "Get Download Links" button. Processing lives inside that
            button; the staged progress bar sits under the row. */}
        <div
          className={`card-hero paste-box rise rise-1 mx-auto mt-10 max-w-4xl rounded-[22px] p-3 sm:p-4 ${
            boxFocus || detected ? "paste-box-glow" : ""
          } ${pulseOn ? "paste-pulse" : ""}`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
            <div
              className={`relative min-w-0 flex-1 rounded-2xl border-2 bg-white transition ${
                boxError
                  ? "border-red-400 shadow-[0_0_0_4px_rgba(248,113,113,0.18)]"
                  : "border-[#e6ebf1]"
              }`}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--accent)] opacity-70"
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 14a5 5 0 0 0 7.1 0l2.4-2.4a5 5 0 0 0-7.1-7.1L11 5.9" />
                  <path d="M14 10a5 5 0 0 0-7.1 0L4.5 12.4a5 5 0 0 0 7.1 7.1L13 18.1" />
                </svg>
              </span>
              <input
                id="video-url"
                ref={urlInputRef}
                type="url"
                inputMode="url"
                aria-label="Video link"
                placeholder="Paste the video link here"
                {...FIELDS.lookupVideo.url}
                value={url}
                onChange={(e) => {
                  setPasteHint("");
                  setBoxError(false);
                  setUrl(e.target.value);
                }}
                onFocus={() => setBoxFocus(true)}
                onBlur={() => setBoxFocus(false)}
                onPaste={() => {
                  setPasteHint("");
                  setBoxError(false);
                  triggerPulse();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submit();
                }}
                className="w-full min-w-0 rounded-2xl bg-transparent py-4 pl-12 pr-24 text-base outline-none sm:py-5 sm:text-lg"
              />
              <span className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
                {url && (
                  <button
                    type="button"
                    aria-label="Clear link"
                    onClick={() => {
                      setUrl("");
                      setLinkError("");
                      setBoxError(false);
                      setPasteHint("");
                      urlInputRef.current?.focus();
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent-deep)] text-white transition hover:brightness-110"
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
                      <path d="M5 5l14 14M19 5L5 19" />
                    </svg>
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Paste from clipboard"
                  title="Paste"
                  onClick={() => {
                    triggerPulse();
                    void pasteFromClipboard();
                  }}
                  className="flex items-center justify-center rounded-lg p-2 text-[var(--accent-deep)] transition hover:bg-[var(--accent-soft)]"
                >
                  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="5.5" y="4.5" width="13" height="17" rx="2" />
                    <path d="M9.5 4.5V3.6A1.6 1.6 0 0 1 11.1 2h1.8a1.6 1.6 0 0 1 1.6 1.6v.9" />
                    <rect x="9" y="2.8" width="6" height="3.4" rx="1" fill="currentColor" stroke="none" />
                  </svg>
                </button>
              </span>
            </div>
            <button
              type="button"
              onClick={submit}
              disabled={processing}
              aria-label={processing ? "Processing" : "Get Download Links"}
              className="btn-primary font-display flex shrink-0 items-center justify-center gap-2.5 rounded-2xl px-8 py-4 text-lg font-extrabold disabled:opacity-70 sm:py-0 sm:text-xl"
            >
              {processing ? (
                <>
                  <Hourglass size={30} />
                  Processing...
                </>
              ) : (
                <>
                  <DownloadIcon />
                  Get Download Links
                </>
              )}
            </button>
          </div>
          {processing && (
            <div className="fade-slide-in px-1 pb-1 pt-4" role="status" aria-label={`Processing, ${stagePct} percent`}>
              <div className="snap-progress-track h-[6px] overflow-hidden rounded-full">
                <div
                  className="snap-progress-fill h-full rounded-full"
                  style={{ width: `${stagePct}%` }}
                />
              </div>
              <p className="mt-1.5 text-center text-sm font-semibold tabular-nums text-[var(--dim)]">
                {stagePct}%
              </p>
            </div>
          )}
          {linkError && (
            <p role="alert" className="mt-3 text-base font-medium text-[#dc2626]">
              {linkError}
            </p>
          )}
          {pasteHint && !linkError && (
            <p role="status" className="fade-slide-in mt-3 flex items-center gap-2 text-base font-semibold text-[var(--dim)]">
              <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--chip)] text-[var(--accent-deep)]">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="6" y="4.5" width="12" height="17" rx="2" />
                  <path d="M9.5 4.5a2.5 2.5 0 0 1 5 0" />
                  <path d="M9.5 11h5M9.5 15h5" />
                </svg>
              </span>
              {pasteHint}
            </p>
          )}
          {detected && !linkError && (
            <p key={detected} className="fade-slide-in mt-3 flex items-center gap-2 text-base font-semibold">
              <span className="chip-pop flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)]">
                <PlatformLogo name={detected} />
              </span>
              <span className="min-w-0 flex-1">
                {detected} link detected — tap Get Download Links when you're ready.
              </span>
              {detected === "TikTok" && (
                <span className="chip-green shrink-0 rounded-full px-2.5 py-0.5 text-xs font-extrabold">
                  No watermark
                </span>
              )}
            </p>
          )}
          {processing && showSlow && !linkError && (
            <p role="status" className="fade-slide-in mt-3 text-base font-medium text-[var(--dim)]">
              Please wait a moment… this link is answering slowly, and
              we're already trying other routes for it in the background.
              Most links finish in a few seconds.
              <button
                type="button"
                onClick={() => startLookup(retryUrl)}
                disabled={lookupMut.isPending || !retryUrl}
                className="ml-2 font-bold text-[var(--accent-deep)] underline disabled:opacity-50"
              >
                Try again
              </button>
            </p>
          )}
        </div>

        <p className="mt-5 text-center text-sm text-[var(--dim)] sm:text-base">
          Supports YouTube, TikTok, X (Twitter), Instagram, Facebook and other
          popular sites worldwide.
        </p>

        {/* Platform chips */}
        <div className="mt-4 flex flex-wrap justify-center gap-2" aria-label="Supported sites">
          {["Facebook", "Instagram", "YouTube", "X", "Vimeo", "Dailymotion", "Bilibili", "Pinterest", "Streamable"].map((p, i) => (
            <span
              key={p}
              className={`chip flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-bold ${
                detected === p ? "chip-detected" : ""
              }`}
            >
              <span
                className={detected === p ? "chip-pop flex" : "logo-float flex"}
                style={{ animationDelay: `${i * 0.35}s` }}
              >
                <PlatformLogo name={p} />
              </span>
              {p}
            </span>
          ))}
          <span
            className={`chip flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-extrabold ${
              detected === "TikTok" ? "chip-detected" : ""
            }`}
          >
            <span className={detected === "TikTok" ? "chip-pop flex" : "logo-float flex"}>
              <PlatformLogo name="TikTok" />
            </span>
            TikTok · No Watermark
          </span>
          <span className="chip rounded-full px-3.5 py-1.5 text-sm font-bold">
            + 1,000 more sites
          </span>
        </div>

        {/* Lookup didn't land yet — NEVER a dead end (owner's
            auto-resolver rule): the site quietly retries other routes
            in the background, and only after every route is exhausted
            does a gentle message with a Try again button appear. */}
        {video && failedStatuses.includes(video.status) && (
          <div className="card-pop mx-auto mt-10 max-w-2xl rounded-[var(--radius)] p-6">
            {autoRetrying ? (
              <>
                <p className="flex items-center gap-2.5 text-lg font-bold">
                  <span className="spinner h-5 w-5 shrink-0 rounded-full border-[3px] border-[var(--border)] border-t-[var(--accent)]" aria-hidden="true" />
                  Please wait a moment…
                </p>
                <p className="mt-2 text-base leading-relaxed text-[var(--dim)]">
                  This link is answering slowly, so we're already trying
                  another route for it in the background — no need to do
                  anything. Most links get through on the next route.
                </p>
              </>
            ) : (
              <>
                <p className="text-lg font-bold">
                  {video.status === "login"
                    ? "This one needs a login to view"
                    : video.status === "region"
                      ? "This video isn't available in the United States"
                      : "We tried every route for this link"}
                </p>
                <p className="mt-2 text-base leading-relaxed text-[var(--dim)]">
                  {video.status === "login"
                    ? /instagram\.com/i.test(video.url)
                      ? "Instagram won't show this video to our server without a login, so it can't be downloaded here right now. Your link is fine — Instagram is blocking the server, not your video."
                      : "It looks like a private post — no downloader can open those without the account's login. If there's a public post of the same video, that link will work here."
                    : video.status === "region"
                      ? "The uploader chose which countries can watch this video, and the United States — where this site's server connects from — isn't one of them. The link itself is fine: the same video is open in Bangladesh, India and most other countries, and plays normally there. We already retried it presenting as a visitor from those countries, and the platform still said no from here — a video like this can only be fetched by a server located in a country where it's allowed. You can still watch it on the platform from your own connection:"
                      : "Every route we have was tried and the site still wouldn't hand over the video — it may be limiting downloads for a little while. Give it a moment and tap Try again, or try another public link from YouTube, TikTok, Facebook, Instagram, X, Reddit, SoundCloud, Vimeo, Bilibili, Pinterest or Streamable."}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setAutoRetryCount(0);
                    setStuckCount(0);
                    setGaveUp(false);
                    startLookup(video.url);
                  }}
                  disabled={lookupMut.isPending}
                  className="btn-primary mt-4 rounded-xl px-5 py-2.5 text-base font-bold disabled:opacity-60"
                >
                  Try again
                </button>
                {video.status === "region" && (
                  <a
                    href={video.url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-glass ml-3 mt-4 inline-block rounded-xl px-5 py-2.5 text-base font-bold text-[var(--accent-deep)]"
                  >
                    Watch on {video.platform || "the site"}
                  </a>
                )}
              </>
            )}
          </div>
        )}

        {/* Watchdog card: a lookup that never landed (still fetching
            after repeated automatic retries) ends here — a gentle
            message and a working Try again, never an endless spinner
            and never a blank screen. */}
        {gaveUp && video?.status !== "ready" &&
          !(video && failedStatuses.includes(video.status)) && (
            <div className="card-pop mx-auto mt-10 max-w-2xl rounded-[var(--radius)] p-6">
              <p className="text-lg font-bold">We tried every route for this link</p>
              <p className="mt-2 text-base leading-relaxed text-[var(--dim)]">
                The site kept trying in the background, but this link is
                still not answering — it may be limiting downloads for a
                little while. Give it a moment and tap Try again, or try
                another public link.
              </p>
              <button
                type="button"
                onClick={() => {
                  setLookupActive(false);
                  setGaveUp(false);
                  setStuckCount(0);
                  setAutoRetryCount(0);
                  if (retryUrl) startLookup(retryUrl);
                }}
                disabled={lookupMut.isPending || !retryUrl}
                className="btn-primary mt-4 rounded-xl px-5 py-2.5 text-base font-bold disabled:opacity-60"
              >
                Try again
              </button>
            </div>
          )}

        {/* Staged result: the title + thumbnail arrive as soon as
            the first route wins, while the quality list is still
            being measured — show the cover now instead of a bare
            spinner, so the wait feels like progress. */}
        {video?.status === "fetching" && video.title && video.thumbnailSrc && (
          <section className="mx-auto mt-12 max-w-3xl">
            <div className="card-hero mx-auto w-full max-w-xl overflow-hidden rounded-[20px]">
              <div
                className="relative mx-auto overflow-hidden bg-[#0c1d13]"
                style={{
                  aspectRatio: String(thumbRatio ?? 16 / 9),
                  maxHeight: "32vh",
                  width:
                    thumbRatio != null && thumbRatio < 1
                      ? `min(100%, calc(32vh * ${thumbRatio}))`
                      : "100%",
                }}
              >
                <img
                  src={video.thumbnailSrc}
                  alt={video.title}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      setThumbRatio(img.naturalWidth / img.naturalHeight);
                    }
                  }}
                  onError={(e) => {
                    // A raw thumbnail URL that 404s (some resolver
                    // thumbs do) hides itself — the title below
                    // still shows, and the real cover arrives with
                    // the finished result.
                    e.currentTarget.style.display = "none";
                  }}
                  className="absolute inset-0 h-full w-full object-contain"
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm">
                    <PlayIcon />
                  </span>
                </div>
                {video.platform && (
                  <span className="absolute left-2.5 top-2.5 rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-extrabold shadow">
                    {video.platform}
                  </span>
                )}
              </div>
              <div className="px-4 py-3">
                <h2 className="font-display min-w-0 text-lg font-bold leading-snug">
                  {video.title}
                </h2>
                <p className="mt-1 text-base text-[var(--dim)]">
                  Getting the quality list…
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Video + quality options */}
        {video?.status === "ready" && (
          <section ref={resultsRef} className="mx-auto mt-12 max-w-3xl scroll-mt-6">
            <div className="rise text-center">
              <h2 className="font-display text-3xl font-extrabold text-[var(--text)] sm:text-4xl">
                Download Links Generated
              </h2>
              <p className="mt-2 text-base text-[var(--dim)] sm:text-lg">
                Choose your preferred format and quality
              </p>
            </div>
            <div className="card-hero mx-auto mt-4 w-full max-w-xl overflow-hidden rounded-[20px]">
              <div
                className="relative mx-auto overflow-hidden bg-[#0c1d13]"
                style={{
                  aspectRatio: String(thumbRatio ?? 16 / 9),
                  maxHeight: "32vh",
                  width:
                    thumbRatio != null && thumbRatio < 1
                      ? `min(100%, calc(32vh * ${thumbRatio}))`
                      : "100%",
                }}
              >
                {video.thumbnailSrc ? (
                  <img
                    src={video.thumbnailSrc}
                    alt={video.title}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                        setThumbRatio(img.naturalWidth / img.naturalHeight);
                      }
                    }}
                    className="absolute inset-0 h-full w-full object-contain"
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center text-white">
                    <PlayIcon />
                  </div>
                )}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm">
                    <PlayIcon />
                  </span>
                </div>
                {video.platform && (
                  <span className="absolute left-2.5 top-2.5 rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-extrabold shadow">
                    {video.platform}
                  </span>
                )}
                {isTikTok && (
                  <span className="chip-green absolute bottom-2.5 left-2.5 rounded-full px-2.5 py-0.5 text-xs font-extrabold">
                    No watermark
                  </span>
                )}
                {video.durationSec != null && video.durationSec > 0 && (
                  <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/70 px-2 py-0.5 text-xs font-bold text-white">
                    {formatDuration(video.durationSec)}
                  </span>
                )}
              </div>
              <div className="px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-display min-w-0 text-lg font-bold leading-snug">
                    {video.title}
                  </h2>
                  <button
                    type="button"
                    aria-label="Copy title"
                    onClick={() => {
                      try {
                        void navigator.clipboard?.writeText(video.title);
                      } catch {
                        // Clipboard unavailable; the button simply no-ops.
                      }
                      setCopiedTitle(true);
                      window.setTimeout(() => setCopiedTitle(false), 2000);
                    }}
                    className="flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3.5 py-1.5 text-sm font-bold text-[var(--accent-deep)] transition hover:brightness-95"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="9" y="9" width="11" height="11" rx="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                    {copiedTitle ? "Copied" : "Copy Title"}
                  </button>
                </div>
                {(video.uploader || video.durationSec != null || video.platform) && (
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    {[
                      video.uploader,
                      video.durationSec != null && video.durationSec > 0
                        ? formatDuration(video.durationSec)
                        : "",
                      video.platform,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
                {hasCaption && (
                  <div className="mt-2">
                    <p
                      className={`whitespace-pre-line text-sm leading-relaxed text-[var(--dim)] ${
                        captionExpanded ? "" : "line-clamp-2"
                      }`}
                    >
                      {captionText}
                    </p>
                    {captionText.length > 220 && (
                      <button
                        type="button"
                        onClick={() => setCaptionExpanded((v) => !v)}
                        className="mt-1 text-sm font-bold text-[var(--accent-deep)]"
                      >
                        {captionExpanded ? "Show less" : "Show more"}
                      </button>
                    )}
                  </div>
                )}
                {(hasCaption || video.thumbnailSrc) && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {hasCaption && (
                      <button
                        type="button"
                        aria-label="Copy caption"
                        onClick={() => {
                          try {
                            void navigator.clipboard?.writeText(captionText);
                          } catch {
                            // Clipboard unavailable; the button simply no-ops.
                          }
                          setCopiedCaption(true);
                          window.setTimeout(() => setCopiedCaption(false), 2000);
                        }}
                        className="btn-glass flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold text-[var(--accent-deep)]"
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <rect x="9" y="9" width="11" height="11" rx="2" />
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </svg>
                        {copiedCaption ? "Copied" : "Copy Caption"}
                      </button>
                    )}
                    {video.thumbnailSrc && (
                      <a
                        href={video.thumbnailSrc}
                        download
                        className="btn-glass flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold text-[var(--accent-deep)]"
                      >
                        <DownloadIcon />
                        Download Cover Image
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>

            <>
            <div className="mt-7 flex items-center justify-between gap-3">
              <div
                className="flex rounded-2xl bg-[var(--surface-2)] p-1"
                role="tablist"
                aria-label="Download type"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={resultTab === "video"}
                  onClick={() => setResultTab("video")}
                  className={
                    resultTab === "video"
                      ? "btn-primary rounded-xl px-5 py-2.5 text-base font-bold"
                      : "rounded-xl px-5 py-2.5 text-base font-bold text-[var(--dim)]"
                  }
                >
                  Video
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={resultTab === "audio"}
                  onClick={() => setResultTab("audio")}
                  className={
                    resultTab === "audio"
                      ? "btn-primary rounded-xl px-5 py-2.5 text-base font-bold"
                      : "rounded-xl px-5 py-2.5 text-base font-bold text-[var(--dim)]"
                  }
                >
                  MP3 (Audio)
                </button>
              </div>
              <button
                type="button"
                aria-label="Remove this video from the list"
                onClick={() => deleteVideoMut.mutate(video.id)}
                className="shrink-0 rounded-xl p-2 text-[var(--dim)]"
              >
                <TrashIcon />
              </button>
            </div>

            {listError && (
              <p role="alert" className="mt-2 text-base font-medium text-[var(--accent)]">
                {listError}
              </p>
            )}

            {resultTab === "video" && (
              <>
                {videoFormats.length > 0 ? (
                  <ul className="mt-4">
                    {videoFormats.map((format) => (
                      <FormatRow
                        key={format.id}
                        format={format}
                        download={downloadFor(format.id)}
                        busy={startMut.isPending}
                        adGateActive={adGateActive}
                        onAdRequest={() => setAdOpen(true)}
                        onSaveTap={(id) => markMutate(id)}
                        localBusy={!!localBusy[format.id]}
                        localDone={!!localDone[format.id]}
                        onDownload={handleRowDownload}
                      />
                    ))}
                  </ul>
                ) : (
                  <p className="mt-4 rounded-xl bg-[var(--surface-2)] px-3.5 py-2.5 text-sm font-semibold text-[var(--dim)]">
                    No video version was found for this link — the MP3
                    (Audio) tab has what this link offers.
                  </p>
                )}
                {videoFormats.length > 0 &&
                  !videoFormats.some((f) => (f.height ?? 0) >= 2160) && (
                    <p className="mt-3 rounded-xl bg-[var(--surface-2)] px-3.5 py-2.5 text-sm font-semibold text-[var(--dim)]">
                      No 4K version for this video — the original doesn&rsquo;t
                      have one, so the versions above are all the versions
                      there are.
                    </p>
                  )}
              </>
            )}
            {resultTab === "audio" && (
              <>
                {audioFormats.length > 0 ? (
                  <ul className="mt-4">
                    {audioFormats.map((format) => (
                      <FormatRow
                        key={format.id}
                        format={format}
                        download={downloadFor(format.id)}
                        busy={startMut.isPending}
                        adGateActive={adGateActive}
                        onAdRequest={() => setAdOpen(true)}
                        onSaveTap={(id) => markMutate(id)}
                        localBusy={!!localBusy[format.id]}
                        localDone={!!localDone[format.id]}
                        onDownload={handleRowDownload}
                      />
                    ))}
                  </ul>
                ) : (
                  <p className="mt-4 rounded-xl bg-[var(--surface-2)] px-3.5 py-2.5 text-sm font-semibold text-[var(--dim)]">
                    No audio-only version was found for this video.
                  </p>
                )}
                {topAudioBitrate != null && topAudioBitrate < 128 && (
                  <p className="mt-3 rounded-xl bg-[var(--surface-2)] px-3.5 py-2.5 text-sm font-semibold text-[var(--dim)]">
                    This video&rsquo;s own audio tops out at {topAudioBitrate}K,
                    so the MP3 list stops there — every bitrate from there
                    down to the lowest is listed above.
                  </p>
                )}
              </>
            )}
            {isTikTok && (
              <p className="mt-3 rounded-xl bg-[var(--accent-soft)] px-3.5 py-2.5 text-sm font-semibold text-[var(--accent-deep)]">
                TikTok downloads here are watermark-free — you get the clean
                original video, not the share copy with the TikTok logo on it.
              </p>
            )}
            {video.platform === "Bilibili" && (
              <p className="mt-3 rounded-xl bg-[var(--surface-2)] px-3.5 py-2.5 text-sm font-semibold text-[var(--dim)]">
                Bilibili&rsquo;s own rule for visitors without an account: it
                hands out up to 480p — the versions above are every version
                it gives out without a login.
              </p>
            )}
            <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
              <strong className="text-[var(--text)]">Nothing is kept</strong> — when
              your download finishes, this screen clears itself after 30 seconds
              and the server copy is deleted. There is no history list. Max{" "}
              <strong className="text-[var(--text)]">1 GB</strong> per file. 4K
              appears when the original video is 4K — if the source maxes out at
              1080p, that's the highest quality there is.
            </p>
            </>
          </section>
        )}

        {/* Install the app (PWA) — below the download flow, never
            inside it. Replaces the old Android APK promo in this
            slot; the APK files stay on the Download page. */}
        {settings && (
          <InstallPromo
            settings={settings}
            canPrompt={pwa.canPrompt}
            standalone={pwa.standalone}
            onInstall={async () => {
              const outcome = await pwa.promptInstall();
              if (outcome === "unavailable") setInstallStepsOpen(true);
            }}
            onShowSteps={() => setInstallStepsOpen(true)}
          />
        )}

        {/* Download-click ad overlay: shown on the first Download tap
            when the owner has switched this slot on in Admin. Going
            back and tapping Download again starts the real download. */}
        {adOpen && adGateActive && settings && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Advertisement"
          >
            <div className="card-hero w-full max-w-lg rounded-[var(--radius)] p-5">
              <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[var(--dim)]">
                Advertisement
              </p>
              <div
                className="mt-3 overflow-hidden rounded-xl"
                dangerouslySetInnerHTML={{ __html: settings.adDownload.code }}
              />
              <button
                type="button"
                onClick={() => setAdOpen(false)}
                aria-label="Back to your download"
                className="btn-primary mt-4 w-full rounded-xl px-5 py-3 text-base font-bold"
              >
                ← Back — then tap Download again
              </button>
            </div>
          </div>
        )}

      </main>

      {/* Features */}
      <section className="py-12">
        <div className="mx-auto w-full max-w-5xl px-4">
          <h2 className="font-display text-center text-3xl font-extrabold">
            Everything a downloader should be
          </h2>
          <p className="mx-auto mt-2 max-w-md text-center text-base text-[var(--dim)]">
            One box for every platform — fast, honest about quality, and free.
          </p>
          <ul className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-sm font-semibold text-[var(--dim)]" aria-label="Good to know">
            <li>✓ 100% Free</li>
            <li>✓ No Registration</li>
            <li>✓ Safe &amp; Private</li>
            <li>✓ Works on All Devices</li>
            <li>✓ No history — screen clears itself</li>
          </ul>
          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <div key={f.title} className="card-pop rounded-[var(--radius)] p-5">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                  <FeatureIcon kind={f.icon} />
                </span>
                <p className="font-display mt-4 text-lg font-bold leading-snug">{f.title}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Why choose us */}
      <section className="mx-auto w-full max-w-5xl px-4 py-12">
        <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-2">
          <div>
            <h2 className="font-display text-3xl font-extrabold">Why choose us</h2>
            <p className="mt-3 text-base leading-relaxed text-[var(--dim)]">
              Most downloaders make you sit through ads, cap you at low quality,
              or hand you a TikTok video with a big logo burned into it. This one
              is built the other way: the link goes in, the real qualities come
              out — including 4K when the source has it — and TikTok always comes
              from the clean original stream.
            </p>
            <p className="mt-3 text-base leading-relaxed text-[var(--dim)]">
              There is nothing to install and no account to create. And nothing
              lingers afterwards: the moment a download finishes, this page
              clears itself back to a fresh, empty box — no history list, no
              record of what you downloaded.
            </p>
          </div>
          <ul className="card-pop space-y-3 rounded-[var(--radius)] p-5">
            {WHY_POINTS.map((point) => (
              <li key={point} className="flex gap-3 text-base font-medium leading-snug">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-sm font-extrabold text-white"
                >
                  ✓
                </span>
                {point}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* How to Use — SnapWC style: three white cards, light-blue
          icon tiles, numbered titles */}
      <section className="mx-auto w-full max-w-5xl px-4 pb-12">
        <h2 className="font-display text-center text-3xl font-extrabold text-[var(--text)]">
          How to Use
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-sm leading-relaxed text-[var(--dim)]">
          Respect copyright. Only download or back up content you are
          authorized to keep. No infringement or illegal use.
        </p>
        <ol className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[
            {
              n: "1",
              t: "Copy Link",
              d: "Copy video link from any video platform",
              icon: (
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M10 14a5 5 0 0 0 7.1 0l2.4-2.4a5 5 0 0 0-7.1-7.1L11 5.9" />
                  <path d="M14 10a5 5 0 0 0-7.1 0L4.5 12.4a5 5 0 0 0 7.1 7.1L13 18.1" />
                </svg>
              ),
            },
            {
              n: "2",
              t: "Paste Link",
              d: "Paste the link into the input box",
              icon: (
                <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M13.5 2.5 19 8v12.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20.5v-17A1.5 1.5 0 0 1 6.5 2h7z" opacity="0.28" />
                  <path d="M13.5 2.5V8H19l-5.5-5.5z" />
                  <path d="M12 11v3.2h3.2v2.3H12v3.2H9.7v-3.2H6.5v-2.3h3.2V11H12z" />
                </svg>
              ),
            },
            {
              n: "3",
              t: "Download Resources",
              d: "Select format and download what you need",
              icon: (
                <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 3v10.6l3.3-3.3 1.7 1.7-5.9 5.9L5.2 12l1.7-1.7 3.3 3.3V3H12z" transform="translate(0.4 0)" />
                  <path d="M4 19.5h16V21H4z" />
                </svg>
              ),
            },
          ].map((s) => (
            <li key={s.n} className="card-pop rounded-[24px] p-7 text-center">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] shadow-[0_8px_18px_-8px_rgba(22,163,74,0.45)]">
                {s.icon}
              </span>
              <p className="font-display mt-5 text-lg font-bold">
                {s.n}. {s.t}
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">{s.d}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Supported sites */}
      <section className="mx-auto w-full max-w-5xl px-4 pb-12">
        <h2 className="font-display text-center text-3xl font-extrabold">Supported sites</h2>
        <p className="mx-auto mt-2 max-w-xl text-center text-base leading-relaxed text-[var(--dim)]">
          This website is powered by yt-dlp and supports{" "}
          <strong className="text-[var(--text)]">1,000+ sites</strong> — far more
          than the Android app, which covers the major platforms. It still
          isn't literally every website: private, login-only or DRM-protected
          videos can't be downloaded.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {SUPPORTED_MAJOR.map((p, i) => (
            <span
              key={p}
              className={`chip flex items-center gap-2 rounded-full px-4 py-2 text-base font-bold ${
                detected === p || (p === "X (Twitter)" && detected === "X")
                  ? "chip-detected"
                  : ""
              }`}
            >
              <span className="logo-float flex" style={{ animationDelay: `${i * 0.3}s` }}>
                <PlatformLogo name={p} />
              </span>
              {p}
            </span>
          ))}
          <span className="chip rounded-full px-4 py-2 text-base font-extrabold">
            + 1,000 more via yt-dlp
          </span>
        </div>
      </section>

      {/* Download by platform — one guide card per big search:
          Facebook, YouTube, TikTok, Instagram, X and MP3, each in
          the words people search with, each with a working button
          back to the paste box. */}
      <section className="mx-auto w-full max-w-5xl px-4 pb-12">
        <h2 className="font-display text-center text-3xl font-extrabold">
          Free online video downloader for every platform
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-center text-base leading-relaxed text-[var(--dim)]">
          One paste box above does all of these — here is what it does
          for each site people search for most.
        </p>
        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PLATFORM_SEO.map((g) => (
            <article key={g.platform} className="card-pop flex flex-col rounded-[var(--radius)] p-5">
              <h3 className="font-display flex items-center gap-2 text-lg font-bold leading-snug">
                {g.platform !== "MP3" && (
                  <span className="flex shrink-0">
                    <PlatformLogo name={g.platform} />
                  </span>
                )}
                {g.heading}
              </h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-[var(--dim)]">{g.text}</p>
              <button
                type="button"
                onClick={focusBox}
                aria-label={`Go to the paste box to download a ${g.platform === "MP3" ? "video as MP3" : `${g.platform} video`}`}
                className="mt-4 self-start rounded-xl bg-[var(--accent-soft)] px-4 py-2 text-sm font-extrabold text-[var(--accent-deep)] transition hover:brightness-95"
              >
                {g.platform === "MP3" ? "Convert a video to MP3" : `Download a ${g.platform} video`}
              </button>
            </article>
          ))}
        </div>
      </section>

      {/* Middle ad slot */}
      {settings && (
        <div className="mx-auto w-full max-w-3xl px-4 pb-12">
          <AdSlot slot={settings.adMiddle} label="Middle" />
        </div>
      )}

      {/* FAQ — SnapWC style: one white rounded card, divided rows,
          blue chevrons */}
      <section className="py-12">
        <div className="mx-auto w-full max-w-3xl px-4">
          <h2 className="font-display text-center text-3xl font-extrabold text-[var(--text)]">
            Frequently Asked Questions »
          </h2>
          <div className="card-pop mt-8 divide-y divide-[#edf0f4] rounded-[24px] px-2">
            {FAQS.map((f) => (
              <details key={f.q} className="group px-4 py-4">
                <summary className="cursor-pointer list-none text-base font-bold marker:hidden">
                  <span className="flex items-center justify-between gap-3">
                    {f.q}
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className="shrink-0 text-[var(--accent)] transition group-open:rotate-180"
                    >
                      <path d="m5 9 7 7 7-7" />
                    </svg>
                  </span>
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

        </>
      ) : page === "blog" ? (
        <BlogView
          openSlug={blogSlug}
          onOpenPost={setBlogSlug}
          onSitemap={() => {
            setPage("sitemap");
            window.scrollTo({ top: 0 });
          }}
          settings={settings}
        />
      ) : page === "sitemap" ? (
        <SitemapView
          onOpenPage={(key) => {
            setPage(key);
            if (key === "blog") setBlogSlug(null);
            window.scrollTo({ top: 0 });
          }}
          onOpenPost={(slug) => {
            setPage("blog");
            setBlogSlug(slug);
          }}
        />
      ) : page === "donate" ? (
        <DonateView settings={settings} />
      ) : page === "support" ? (
        <SupportView />
      ) : (
        <AppsView
          settings={settings}
          onUseWeb={() => {
            setPage("home");
            focusBox();
          }}
          onHowToUse={() => {
            // The extension guide is a blog post with its own page —
            // open that page directly (its own address, title and
            // structured data), not a scroll down one long page.
            setPage("blog");
            setBlogSlug(EXTENSION_GUIDE_SLUG);
            window.scrollTo({ top: 0 });
          }}
        />
      )}

      {/* Footer */}
      <footer className="mx-auto w-full max-w-3xl px-4 py-10 text-center">
        {settings && (
          <div className="mb-8 text-left">
            <AdSlot slot={settings.adBottom} label="Bottom" />
          </div>
        )}
        <p className="text-sm leading-relaxed text-[var(--dim)]">
          Downloads run through several routes automatically — if one is
          blocked, the next is tried, so a download rarely stops at the first
          attempt. Posts that need a login to view (like private Instagram or
          Facebook posts) can't be downloaded without that login. Public
          YouTube, TikTok and other public links never need one.
        </p>
        <p className="mt-4 border-t border-[var(--border)] pt-5 text-sm font-semibold text-[var(--dim)]">
          {settings?.siteTitle ?? "Video Downloader"} — free for personal use.
          Please only download videos you own or have permission to use.
        </p>
        <button
          type="button"
          onClick={() => {
            setPage("sitemap");
            window.scrollTo({ top: 0 });
          }}
          className="mt-3 text-sm font-medium text-[var(--dim)] underline-offset-4 hover:underline"
        >
          Sitemap
        </button>
      </footer>

      {/* PWA install banner — bottom of the screen on phones, only
          in a browser tab (never inside the installed app), and not
          again for a week after it is closed. Install uses the
          browser's own prompt when one is available; otherwise it
          opens the manual Add to Home Screen steps. */}
      {pwa.showBanner && (
        <InstallBanner
          siteTitle={settings?.siteTitle ?? "Video Downloader"}
          canPrompt={pwa.canPrompt}
          onInstall={async () => {
            const outcome = await pwa.promptInstall();
            if (outcome === "unavailable") setInstallStepsOpen(true);
          }}
          onShowSteps={() => setInstallStepsOpen(true)}
          onDismiss={pwa.dismiss}
        />
      )}
      {installStepsOpen && (
        <InstallStepsModal
          siteTitle={settings?.siteTitle ?? "Video Downloader"}
          platform={pwa.platform}
          onClose={() => setInstallStepsOpen(false)}
        />
      )}

      {/* Installed app only: the in-app download progress card —
          live % and speed while a file is being prepared, and an
          Open button once it is ready, alongside the browser's own
          download notification. */}
      {pwa.standalone && video && (
        <DownloadStatusCard
          downloads={video.downloads}
          speeds={dlSpeeds}
          onOpen={(id) => markMutate(id)}
        />
      )}
    </div>
  );
}
