"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, HardDriveDownload } from "lucide-react";
import { Button } from "@/components/ui/button";

// "From Google Drive": signs in to Google with the drive.file scope, opens the
// Google Picker (one file or several), then imports each picked file through
// /api/recipes/import-drive, one request per file. Hidden when the server has
// no Picker settings. The access token stays in memory only.

const MIME_TYPES = [
  "application/vnd.google-apps.document",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/markdown",
].join(",");
const MAX_FILES = 10;
const SCOPE = "https://www.googleapis.com/auth/drive.file";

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

interface TokenClient {
  requestAccessToken: (opts?: { prompt?: string }) => void;
}

// The parts of gapi and google.picker / google.accounts this component uses.
/* eslint-disable @typescript-eslint/no-explicit-any */
type GoogleGlobal = {
  accounts: { oauth2: { initTokenClient: (o: {
        client_id: string;
        scope: string;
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
// token callback and the multi-file import loop mid-import.
export function useDriveImport({ onBusyChange, onStatus, onImported }: Omit<Props, "disabled">) {
  const [config, setConfig] = useState<PickerConfig | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const tokenClient = useRef<TokenClient | null>(null);
  const token = useRef<{ value: string; expiresAt: number } | null>(null);
  // The token client is made once; these hold the handlers for the current click.
  const onToken = useRef<(r: TokenResponse) => void>(() => {});
  const onTokenError = useRef<() => void>(() => {});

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
      try {
        await Promise.all([loadScript("https://accounts.google.com/gsi/client"), loadScript("https://apis.google.com/js/api.js")]);
        await new Promise<void>((resolve) => window.gapi!.load("picker", resolve));
      } catch {
        return; // Blocked by an extension or offline: leave the button disabled.
      }
      if (cancelled || !window.google) return;
      tokenClient.current = window.google.accounts.oauth2.initTokenClient({
        client_id: cfg.clientId,
        scope: SCOPE,
        callback: (r) => onToken.current(r),
        // Closing or blocking the popup lands here, not in callback.
        error_callback: () => onTokenError.current(),
      });
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function setWorking(value: boolean) {
    setBusy(value);
    onBusyChange?.(value);
  }

  function openPicker(accessToken: string) {
    if (!config || !window.google) return;
    const gp = window.google.picker;
    const view = new gp.DocsView(gp.ViewId.DOCS)
      .setMimeTypes(MIME_TYPES)
      .setMode(gp.DocsViewMode.LIST)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false);
    const picker = new gp.PickerBuilder()
      .addView(view)
      .enableFeature(gp.Feature.MULTISELECT_ENABLED)
      .setMaxItems(MAX_FILES)
      .setTitle(`Choose recipe files (up to ${MAX_FILES})`)
      .setOAuthToken(accessToken)
      .setDeveloperKey(config.apiKey)
      .setAppId(config.appId)
      .setOrigin(window.location.origin)
      .setCallback((data: Record<string, unknown>) => {
        const action = data[gp.Response.ACTION];
        if (action === gp.Action.PICKED) {
          const docs = (data[gp.Response.DOCUMENTS] as Record<string, string>[]).map((d) => ({
            id: d[gp.Document.ID],
            name: d[gp.Document.NAME],
          }));
          void importFiles(docs.slice(0, MAX_FILES), accessToken);
        } else if (action === gp.Action.CANCEL) {
          setWorking(false);
        }
      })
      .build();
    picker.setVisible(true);
  }

  function start() {
    const client = tokenClient.current;
    if (!client) return;
    setWorking(true);
    const cached = token.current;
    if (cached && tokenUsable(cached.expiresAt)) {
      openPicker(cached.value);
      return;
    }
    onToken.current = (r) => {
      if (!r.access_token) {
        setWorking(false);
        if (r.error && r.error !== "access_denied") onStatus("Google sign-in failed. Please try again.");
        return;
      }
      token.current = { value: r.access_token, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000 };
      openPicker(r.access_token);
    };
    onTokenError.current = () => setWorking(false);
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
        if (res?.status === 401) token.current = null;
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

  return { available: config !== null, ready, busy, start };
}

// Standalone "From Google Drive" button, used in the empty state. Renders
// nothing when Drive isn't configured.
export function DriveImportButton(props: Props) {
  const { disabled } = props;
  const d = useDriveImport(props);
  if (!d.available) return null;
  return (
    <Button variant="outline" size="lg" disabled={disabled || d.busy || !d.ready} onClick={d.start}>
      {d.busy ? <Loader2 className="animate-spin" /> : <HardDriveDownload />}
      From Google Drive
    </Button>
  );
}
