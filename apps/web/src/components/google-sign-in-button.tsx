"use client";

import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";

type ButtonText = "signin_with" | "signup_with" | "continue_with";

// The slice of Google Identity Services (https://accounts.google.com/gsi/client) used here.
interface GoogleAccountsId {
  initialize(config: {
    client_id: string;
    callback: (response: { credential: string }) => void;
  }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleAccountsId } };
  }
}

// One script, one initialize() per page: GIS warns when initialize runs twice. The
// callback it gets forwards to whichever button is mounted now, so moving between
// /login and /register without a reload still reaches the right form.
let gisLoad: Promise<GoogleAccountsId> | null = null;
let initializedFor: string | null = null;
let deliverCredential: ((idToken: string) => void) | null = null;

function loadGis(): Promise<GoogleAccountsId> {
  gisLoad ??= new Promise<GoogleAccountsId>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => {
      if (window.google) resolve(window.google.accounts.id);
      else reject(new Error("the script loaded without google.accounts.id"));
    };
    script.onerror = () => reject(new Error("the script failed to load"));
    document.head.append(script);
  }).catch((err: unknown) => {
    console.warn("Sign in with Google is unavailable:", err);
    throw err;
  });
  return gisLoad;
}

/** Google's own "Sign in with Google" button; renders nothing if Google's script cannot load. */
export function GoogleSignInButton({
  clientId,
  text,
  onCredential,
}: {
  clientId: string;
  text: ButtonText;
  onCredential: (idToken: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    deliverCredential = onCredential;
    return () => {
      if (deliverCredential === onCredential) deliverCredential = null;
    };
  }, [onCredential]);

  useEffect(() => {
    let cancelled = false;
    loadGis().then(
      (id) => {
        const el = container.current;
        if (cancelled || !el) return;
        if (initializedFor !== clientId) {
          id.initialize({
            client_id: clientId,
            callback: (response) => deliverCredential?.(response.credential),
          });
          initializedFor = clientId;
        }
        el.replaceChildren();
        id.renderButton(el, {
          type: "standard",
          theme: resolvedTheme === "dark" ? "filled_black" : "outline",
          size: "large",
          text,
          shape: "pill",
          logo_alignment: "left",
          // Google's button is 200 to 400 pixels wide.
          width: Math.min(400, Math.max(200, el.clientWidth)),
        });
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [clientId, text, resolvedTheme]);

  if (failed) return null;
  return <div ref={container} className="flex min-h-10 w-full justify-center" />;
}

/**
 * The claims in a Google ID token, read without checking its signature. For showing the
 * address and pre-filling the form only: the API verifies the token, so nothing read here
 * may be trusted.
 */
export function decodeGoogleIdToken(idToken: string): {
  email: string;
  name: string;
  email_verified: boolean;
  hd?: string;
} {
  const base64 = (idToken.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/");
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const claims = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  return {
    email: typeof claims.email === "string" ? claims.email : "",
    name: typeof claims.name === "string" ? claims.name : "",
    email_verified: claims.email_verified === true,
    ...(typeof claims.hd === "string" ? { hd: claims.hd } : {}),
  };
}
