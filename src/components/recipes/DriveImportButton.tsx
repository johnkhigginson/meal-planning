"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSession } from "next-auth/react";
import { Loader2, HardDriveDownload, X } from "lucide-react";
import { Button } from "@/components/ui/button";

// "From Google Drive": opens the Google Picker (one file or several), then
// imports each picked file through /api/recipes/import-drive, one request per
// file. Hidden when the server has no Picker settings.
//
// Preferred path: the user links Google Drive once (a server-side OAuth
// redirect that stores a refresh token). After that, each import asks the
// server for a fresh access token and opens the Picker with no Google popup.
// Fallback, only when the server can't store links: Google's sign-in popup.
// The access token is kept in memory and in sessionStorage (this tab only).

const MIME_TYPES = [
  "application/vnd.google-apps.document",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/markdown",
].join(",");
const MAX_FILES = 10;
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const TOKEN_KEY = "mlk_drive_token";
const CONNECT_URL = "/api/recipes/import-drive/connect?returnTo=/recipes";
const TOKEN_URL = "/api/recipes/import-drive/token";
// Marker on the history entry pushed while the Picker is open.
const HISTORY_MARK = "mlkDrivePicker";
// If the sign-in popup is abandoned, reset the button this long after focus returns.
const OAUTH_GRACE_MS = 1500;
// Google's Picker size limits (width x height). Room is left below for our Close bar.
const PICKER_MAX = { width: 1051, height: 650 };
const PICKER_MIN = { width: 280, height: 300 };
const PICKER_MARGIN = { width: 16, height: 72 };

interface PickerConfig {
  clientId: string;
  apiKey: string;
  appId: string;
}

interface PickedDoc {
  id: string;
  name: string;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
}

interface StoredToken {
  value: string;
  expiresAt: number;
}

interface TokenClient {
  requestAccessToken: (opts?: { prompt?: string }) => void;
}

// The parts of gapi and google.picker / google.accounts this component uses.
/* eslint-disable @typescript-eslint/no-explicit-any */
type GoogleGlobal = {
  accounts: { oauth2: { initTokenClient: (o: {
        client_id: string;
        scope: string;
        hint?: string;
        callback: (r: TokenResponse) => void;
        error_callback: (e: { type?: string }) => void;
      }) => TokenClient } };
  picker: any;
};
declare global {
  interface Window {
    gapi?: { load: (name: string, cb: () => void) => void };
    google?: GoogleGlobal;
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const scriptLoads = new Map<string, Promise<void>>();

function loadScript(src: string): Promise<void> {
  let p = scriptLoads.get(src);
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const el = document.createElement("script");
      el.src = src;
      el.async = true;
      el.onload = () => resolve();
      el.onerror = () => {
        scriptLoads.delete(src);
        reject(new Error(`Could not load ${src}`));
      };
      document.head.appendChild(el);
    });
    scriptLoads.set(src, p);
  }
  return p;
}

// A cached token with at least a minute left is reused instead of a new popup.
function tokenUsable(expiresAt: number): boolean {
  return expiresAt - Date.now() > 60_000;
}

// sessionStorage can throw (private browsing, blocked storage), so every access is guarded.
function readStoredToken(): StoredToken | null {
  try {
    const raw = window.sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const t = JSON.parse(raw) as Partial<StoredToken> | null;
    return t && typeof t.value === "string" && typeof t.expiresAt === "number" ? { value: t.value, expiresAt: t.expiresAt } : null;
  } catch {
    return null;
  }
}

function writeStoredToken(t: StoredToken) {
  try {
    window.sessionStorage.setItem(TOKEN_KEY, JSON.stringify(t));
  } catch {
    // Storage unavailable: the in-memory token still works.
  }
}

function clearStoredToken() {
  try {
    window.sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Nothing to clear.
  }
}

// Picker size for this viewport: fills small screens, capped at Google's maximum.
function pickerSize() {
  const fit = (avail: number, margin: number, min: number, max: number) => Math.max(min, Math.min(avail - margin, max));
  return {
    width: fit(window.innerWidth, PICKER_MARGIN.width, PICKER_MIN.width, PICKER_MAX.width),
    height: fit(window.innerHeight, PICKER_MARGIN.height, PICKER_MIN.height, PICKER_MAX.height),
  };
}

// Floating close bar shown above Google's dialog (z-10000), so the Picker can
// always be dismissed, even when Google's own sign-in screen has no close button.
function PickerCloseBar({ onClose }: { onClose: () => void }) {
  return (
    <>
      <p className="pointer-events-none fixed inset-x-0 top-0 z-[20000] px-4 pt-[max(env(safe-area-inset-top),0.25rem)] text-center text-xs leading-tight text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.8)] sm:hidden">
        Stuck on a Google sign-in screen? Your browser may be blocking cookies for Google. Tap Close, then try uploading
        the file from your device instead.
      </p>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[20000] flex justify-center pb-[max(env(safe-area-inset-bottom),0.5rem)]">
        <button
          type="button"
          onClick={onClose}
          className="pointer-events-auto inline-flex min-h-11 min-w-28 items-center justify-center gap-2 rounded-full bg-background px-6 text-sm font-semibold text-foreground shadow-lg ring-1 ring-foreground/20 active:scale-95"
        >
          <X className="size-4" />
          Close
        </button>
      </div>
    </>
  );
}

interface Props {
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  // Progress and outcome text for the page's status banner.
  onStatus: (message: string) => void;
  // Called after any file imported at least one recipe.
  onImported: () => void;
}

// All the import logic lives in this hook so the page can mount it once, at
// page level. A menu popup unmounts when it closes, which would tear down the
// token callback and the multi-file import loop mid-import. Whoever uses the
// hook must render the returned `overlay` (the Picker's Close bar).
export function useDriveImport({ onBusyChange, onStatus, onImported }: Omit<Props, "disabled">) {
  const { data: session } = useSession();
  const email = session?.user?.email ?? undefined;
  const [config, setConfig] = useState<PickerConfig | null>(null);
  const [serverLinking, setServerLinking] = useState(false);
  const [connected, setConnected] = useState(false);
  const [driveEmail, setDriveEmail] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const tokenClient = useRef<TokenClient | null>(null);
  const token = useRef<StoredToken | null>(null);
  // The token client is made once per email; these hold the handlers for the current click.
  const onToken = useRef<(r: TokenResponse) => void>(() => {});
  const onTokenError = useRef<() => void>(() => {});
  // The open Picker and the teardown for its listeners and history entry.
  const pickerRef = useRef<{ setVisible: (v: boolean) => void; dispose?: () => void } | null>(null);
  const pickerTeardown = useRef<(() => void) | null>(null);
  // Teardown for the "sign-in popup was abandoned" focus fallback.
  const stopWaiting = useRef<(() => void) | null>(null);
  // Result of a link attempt we were redirected back from, until it is handled.
  const returned = useRef<string | null>(null);
  const autoOpen = useRef<() => void>(() => {});
  const onBusyChangeRef = useRef(onBusyChange);
  useEffect(() => {
    onBusyChangeRef.current = onBusyChange;
  }, [onBusyChange]);

  const setWorking = useCallback((value: boolean) => {
    setBusy(value);
    onBusyChangeRef.current?.(value);
  }, []);

  // Fetch the settings and load Google's scripts up front: the sign-in popup
  // has to open straight from the click, or the browser blocks it.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/recipes/import-drive").catch(() => null);
      const data = res?.ok ? await res.json().catch(() => null) : null;
      if (cancelled || !data?.enabled) return;
      const cfg: PickerConfig = { clientId: data.clientId, apiKey: data.apiKey, appId: data.appId };
      setConfig(cfg);
      setServerLinking(data.serverLinking === true);
      setConnected(data.driveConnected === true);
      setDriveEmail(typeof data.driveEmail === "string" ? data.driveEmail : null);
      try {
        await Promise.all([loadScript("https://accounts.google.com/gsi/client"), loadScript("https://apis.google.com/js/api.js")]);
        await new Promise<void>((resolve) => window.gapi!.load("picker", resolve));
      } catch {
        return; // Blocked by an extension or offline: leave the button disabled.
      }
      if (cancelled || !window.google) return;
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // (Re)make the token client when Google's scripts are ready or the signed-in
  // email changes, so the sign-in popup can pre-select the right Google account.
  useEffect(() => {
    if (!ready || !config || !window.google || serverLinking) return;
    tokenClient.current = window.google.accounts.oauth2.initTokenClient({
      client_id: config.clientId,
      scope: SCOPE,
      ...(email ? { hint: email } : {}),
      callback: (r) => onToken.current(r),
      // Closing or blocking the popup lands here, not in callback.
      error_callback: () => onTokenError.current(),
    });
  }, [ready, config, email, serverLinking]);

  // Back from the Google consent screen: /recipes?drive=connected|cancelled|error.
  // Read it once and clean the URL; "connected" opens the Picker once it's ready.
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("drive");
    if (!result) return;
    url.searchParams.delete("drive");
    try {
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    } catch {}
    if (result === "connected") {
      returned.current = "connected";
      onStatus("Google Drive connected.");
    } else if (result === "cancelled") {
      onStatus("Google Drive was not connected. You can try again any time.");
    } else if (result === "error") {
      onStatus("Google Drive could not be connected. Please try again.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (returned.current !== "connected" || !ready || !serverLinking) return;
    returned.current = null;
    autoOpen.current();
  }, [ready, serverLinking]);

  // Leaving for Google's consent screen keeps the button busy; coming back via
  // the browser's back-forward cache must free it.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted && !pickerRef.current) setWorking(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [setWorking]);

  // Closes the Picker and undoes everything opening it set up. Safe to call twice.
  // keepBusy is for a pick: the import that follows still owns the busy state.
  const closePicker = useCallback(
    ({ keepBusy = false }: { keepBusy?: boolean } = {}) => {
      const picker = pickerRef.current;
      pickerRef.current = null;
      pickerTeardown.current?.();
      pickerTeardown.current = null;
      if (picker) {
        try {
          picker.setVisible(false);
        } catch {}
        try {
          picker.dispose?.();
        } catch {}
      }
      // Google can leave its dialog and backdrop behind (blocked iframe, bad state).
      document.querySelectorAll(".picker-dialog, .picker-dialog-bg").forEach((el) => el.remove());
      setIsPickerOpen(false);
      if (!keepBusy) setWorking(false);
    },
    [setWorking],
  );

  // Stop any pending sign-in fallback and close the Picker if the page goes away.
  useEffect(
    () => () => {
      stopWaiting.current?.();
      closePicker({ keepBusy: true });
    },
    [closePicker],
  );

  function openPicker(accessToken: string) {
    if (!config || !window.google) return;
    stopWaiting.current?.();
    closePicker({ keepBusy: true }); // Never stack two Pickers.
    setWorking(true); // A late sign-in callback can arrive after the busy reset.
    const gp = window.google.picker;
    const view = new gp.DocsView(gp.ViewId.DOCS)
      .setMimeTypes(MIME_TYPES)
      .setMode(gp.DocsViewMode.LIST)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false);
    const { width, height } = pickerSize();
    const picker = new gp.PickerBuilder()
      .addView(view)
      .enableFeature(gp.Feature.MULTISELECT_ENABLED)
      .setMaxItems(MAX_FILES)
      .setTitle(`Choose recipe files (up to ${MAX_FILES})`)
      .setOAuthToken(accessToken)
      .setDeveloperKey(config.apiKey)
      .setAppId(config.appId)
      .setOrigin(window.location.origin)
      .setSize(width, height)
      .setCallback((data: Record<string, unknown>) => {
        if (pickerRef.current !== picker) return; // Already closed by us.
        const action = data[gp.Response.ACTION];
        if (action === gp.Action.PICKED) {
          const docs = (data[gp.Response.DOCUMENTS] as Record<string, string>[]).map((d) => ({
            id: d[gp.Document.ID],
            name: d[gp.Document.NAME],
          }));
          closePicker({ keepBusy: true });
          void importFiles(docs.slice(0, MAX_FILES), accessToken);
        } else if (action === gp.Action.CANCEL) {
          closePicker();
        }
        // LOADED and any other action: the Picker is still showing, nothing to do.
      })
      .build();
    pickerRef.current = picker;

    // Ways out besides the Picker's own buttons: Escape, a tap on the dimmed
    // backdrop, and the browser Back button (via a history entry pushed now).
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePicker();
    };
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest(".picker-dialog-bg")) closePicker();
    };
    let pushed = false;
    const onPop = () => {
      // Back already removed our entry; don't pop it again.
      pushed = false;
      closePicker();
    };
    try {
      // Keep the existing state (Next.js keeps its router data there).
      window.history.pushState({ ...window.history.state, [HISTORY_MARK]: true }, "");
      pushed = true;
    } catch {}
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPop);
    pickerTeardown.current = () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPop);
      // Closed some other way: drop the entry we pushed, without navigating
      // anywhere else. The marker check skips this if the user already moved on.
      if (pushed && window.history.state?.[HISTORY_MARK]) window.history.back();
    };

    picker.setVisible(true);
    setIsPickerOpen(true);
  }

  // While waiting for a sign-in token on mobile, closing the popup doesn't always
  // reach error_callback. If focus or visibility comes back and no token has
  // arrived after a short grace period, free the button. A token that arrives
  // later is still accepted.
  function watchForAbandonedSignIn() {
    stopWaiting.current?.();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(timer);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
      stopWaiting.current = null;
    };
    function back() {
      if (document.visibilityState === "hidden") return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        stop();
        if (!pickerRef.current) setWorking(false);
      }, OAUTH_GRACE_MS);
    }
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    stopWaiting.current = stop;
  }

  function clearToken() {
    token.current = null;
    clearStoredToken();
  }

  // Server-linked path: ask the server for a fresh access token. If Drive isn't
  // linked (or the link was revoked), go through the consent redirect instead.
  async function openViaServer(redirectIfUnlinked: boolean) {
    setWorking(true);
    const res = await fetch(TOKEN_URL, { method: "POST" }).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    if (data?.connected && typeof data.accessToken === "string") {
      token.current = { value: data.accessToken, expiresAt: Date.now() + (data.expiresIn ?? 3600) * 1000 };
      writeStoredToken(token.current);
      setConnected(true);
      if (typeof data.email === "string") setDriveEmail(data.email);
      openPicker(data.accessToken);
      return;
    }
    if (data && data.connected === false) {
      setConnected(false);
      clearToken();
      if (redirectIfUnlinked) {
        window.location.assign(CONNECT_URL); // Stays busy while the page unloads.
        return;
      }
      onStatus("Google Drive is not connected yet. Choose From Google Drive to connect it.");
    } else if (res?.status === 401) {
      onStatus("Please sign in again to use Google Drive.");
    } else {
      onStatus("Google Drive could not be reached. Please try again.");
    }
    setWorking(false);
  }

  useEffect(() => {
    autoOpen.current = () => void openViaServer(false);
  });

  function start() {
    // Memory first, then sessionStorage (survives a reload or tab switch).
    const cached = token.current ?? readStoredToken();
    if (cached && tokenUsable(cached.expiresAt)) {
      setWorking(true);
      token.current = cached;
      openPicker(cached.value);
      return;
    }
    if (cached) clearToken(); // Expired.
    if (serverLinking) {
      void openViaServer(true);
      return;
    }
    const client = tokenClient.current;
    if (!client) return;
    setWorking(true);
    onToken.current = (r) => {
      stopWaiting.current?.();
      if (!r.access_token) {
        setWorking(false);
        if (r.error && r.error !== "access_denied") onStatus("Google sign-in failed. Please try again.");
        return;
      }
      token.current = { value: r.access_token, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000 };
      writeStoredToken(token.current);
      openPicker(r.access_token);
    };
    onTokenError.current = () => {
      stopWaiting.current?.();
      setWorking(false);
    };
    watchForAbandonedSignIn();
    client.requestAccessToken({ prompt: "" });
  }

  async function importFiles(docs: PickedDoc[], accessToken: string) {
    let recipes = 0;
    const failures: string[] = [];
    for (const [i, doc] of docs.entries()) {
      onStatus(docs.length > 1 ? `Importing ${doc.name} (${i + 1} of ${docs.length})...` : `Importing ${doc.name}...`);
      const res = await fetch("/api/recipes/import-drive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId: doc.id, accessToken }),
      }).catch(() => null);
      const data = res ? await res.json().catch(() => null) : null;
      if (res?.ok && data) {
        recipes += data.imported ?? 0;
        if (!data.imported) failures.push(`${doc.name}: no recipes found`);
      } else {
        if (res?.status === 401) clearToken();
        failures.push(`${doc.name}: ${data?.error || "import failed"}`);
        // The daily AI limit won't lift for the rest of the batch.
        if (data?.code === "ai_daily_limit" || data?.code === "ai_disabled") {
          for (const rest of docs.slice(i + 1)) failures.push(`${rest.name}: skipped`);
          break;
        }
      }
    }
    if (recipes > 0) onImported();
    const from = docs.length === 1 ? docs[0].name : `${docs.length} files`;
    const summary = `Imported ${recipes} recipe${recipes === 1 ? "" : "s"} from ${from}`;
    onStatus(failures.length ? `${summary}. Not imported: ${failures.join("; ")}` : summary);
    setWorking(false);
  }

  const overlay = isPickerOpen ? createPortal(<PickerCloseBar onClose={() => closePicker()} />, document.body) : null;
  return { available: config !== null, ready, busy, start, overlay, connected, driveEmail };
}

// Standalone "From Google Drive" button, used in the empty state. Renders
// nothing when Drive isn't configured.
export function DriveImportButton(props: Props) {
  const { disabled } = props;
  const d = useDriveImport(props);
  if (!d.available) return null;
  return (
    <>
      <Button variant="outline" size="lg" disabled={disabled || d.busy || !d.ready} onClick={d.start}>
        {d.busy ? <Loader2 className="animate-spin" /> : <HardDriveDownload />}
        From Google Drive
      </Button>
      {d.overlay}
    </>
  );
}
