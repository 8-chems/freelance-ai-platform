"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export const DEFAULT_GOOGLE_CLIENT_ID =
  "159926527778-oiomru1dhfrs7tn3nrjtt396oe0vtokr.apps.googleusercontent.com";

const STORAGE_KEY = "freelance.googleAuth.v1";
const WORKER_BASE =
  process.env.NEXT_PUBLIC_CHAT_PROXY_URL?.replace(/\/chat\/?$/, "") ||
  "https://portfolio-chat.8-chems.workers.dev";

export type GoogleVisitor = {
  idToken: string;
  name: string;
  email: string;
  picture?: string;
  exp: number;
};

type GoogleAccounts = {
  accounts: {
    id: {
      initialize: (cfg: {
        client_id: string;
        callback: (res: { credential?: string }) => void;
      }) => void;
      renderButton: (
        el: HTMLElement,
        opts: {
          theme?: "outline" | "filled_blue" | "filled_black";
          size?: "large" | "medium" | "small";
          shape?: "rectangular" | "pill";
          text?: "signin_with" | "continue_with";
          width?: number;
        },
      ) => void;
      disableAutoSelect?: () => void;
    };
  };
};

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const padded = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(padded.padEnd(padded.length + ((4 - (padded.length % 4)) % 4), "="));
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function loadStoredVisitor(): GoogleVisitor | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GoogleVisitor;
    if (!parsed?.idToken || !parsed?.email || Date.now() >= parsed.exp * 1000) {
      sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getStoredIdToken(): string | null {
  return loadStoredVisitor()?.idToken ?? null;
}

export function trackBriefTest(payload: { brief: string; preset?: string; source?: string }) {
  const token = getStoredIdToken();
  if (!token) return;
  const brief = payload.brief.trim();
  if (!brief) return;
  void fetch(`${WORKER_BASE}/event`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      event: "brief_test",
      brief: brief.slice(0, 1000),
      ...(payload.preset ? { preset: payload.preset } : {}),
      source: payload.source ?? "ai-estimator",
    }),
  }).catch(() => {
    /* non-fatal telemetry */
  });
}

export function useGoogleVisitor() {
  const [visitor, setVisitor] = useState<GoogleVisitor | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setVisitor(loadStoredVisitor());
    setReady(true);
  }, []);

  const signInWithCredential = async (credential: string) => {
    const payload = decodeJwtPayload(credential);
    if (!payload || typeof payload.email !== "string") return;
    const next: GoogleVisitor = {
      idToken: credential,
      name: typeof payload.name === "string" ? payload.name : payload.email,
      email: payload.email,
      ...(typeof payload.picture === "string" ? { picture: payload.picture } : {}),
      exp: typeof payload.exp === "number" ? payload.exp : Math.floor(Date.now() / 1000) + 3600,
    };
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* private mode */
    }
    setVisitor(next);

    // Notify Cloudflare Worker so it verifies the token & logs visitor identity in KV
    try {
      await fetch(`${WORKER_BASE}/identify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${credential}`,
        },
        body: JSON.stringify({ source: "ai-estimator" }),
      });
    } catch {
      /* non-fatal: token will also be sent on /chat calls */
    }
  };

  const signOut = () => {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
      (window as unknown as { google?: GoogleAccounts }).google?.accounts.id.disableAutoSelect?.();
    } catch {
      /* ignore */
    }
    setVisitor(null);
  };

  return { visitor, ready, signInWithCredential, signOut };
}

export function GoogleSignInCard({
  onCredential,
}: {
  onCredential: (credential: string) => void;
}) {
  const t = useTranslations("auth");
  const btnRef = useRef<HTMLDivElement>(null);
  const [scriptError, setScriptError] = useState(false);
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() || DEFAULT_GOOGLE_CLIENT_ID;

  useEffect(() => {
    const init = () => {
      const g = (window as unknown as { google?: GoogleAccounts }).google;
      if (!g?.accounts?.id || !btnRef.current) return;
      g.accounts.id.initialize({
        client_id: clientId,
        callback: (res) => {
          if (res.credential) onCredential(res.credential);
        },
      });
      btnRef.current.innerHTML = "";
      g.accounts.id.renderButton(btnRef.current, {
        theme: "outline",
        size: "large",
        shape: "pill",
        text: "continue_with",
        width: 280,
      });
    };

    const existing = document.getElementById("google-gsi-client");
    if (existing) {
      init();
      return;
    }

    const script = document.createElement("script");
    script.id = "google-gsi-client";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = init;
    script.onerror = () => setScriptError(true);
    document.head.appendChild(script);
  }, [clientId, onCredential]);

  return (
    <section className="studio-card empty auth-card" aria-label={t("title")}>
      <h2>{t("title")}</h2>
      <p className="muted" style={{ maxWidth: "52ch" }}>
        {t("subtitle")}
      </p>
      <div ref={btnRef} style={{ minHeight: 44 }} />
      {scriptError && <p className="warn small-text">{t("scriptError")}</p>}
      <p className="muted small-text" style={{ maxWidth: "54ch" }}>
        {t("privacy")}
      </p>
      <Link href="/guide" className="btn-ghost small" style={{ textDecoration: "none" }}>
        {t("guideLink")}
      </Link>
    </section>
  );
}

export function VisitorBadge({
  visitor,
  onSignOut,
}: {
  visitor: GoogleVisitor;
  onSignOut: () => void;
}) {
  const t = useTranslations("auth");
  return (
    <div className="row" aria-live="polite">
      <span className="badge">
        {visitor.name} <span className="muted">({visitor.email})</span>
      </span>
      <button type="button" className="btn-ghost small" onClick={onSignOut}>
        {t("signOut")}
      </button>
    </div>
  );
}
