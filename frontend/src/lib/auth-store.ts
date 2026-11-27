import { clearGetCache } from "@/lib/api";

export interface StoredUser {
  id: string;
  name?: string;
  nama_lengkap?: string;
  username: string;
  email: string;
  role: string;
  access_modules: string[];
  module_roles?: Record<string, "user" | "admin"> | null;
  permissions?: string[] | null;
}

const AUTH_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24;

// Cross-tab broadcast channel for instantaneous sync
const authChannel =
  typeof window !== "undefined" && typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("bksda_auth_channel")
    : null;

function cookieSecurityAttributes() {
  if (typeof window === "undefined") return "";

  const isHttps = window.location.protocol === "https:";
  const hostname = window.location.hostname;
  // Canonical domain .bksdakaltim.web.id shares session cookies cleanly across apex and api subdomain
  const domainAttr = hostname.endsWith("bksdakaltim.web.id") ? "; domain=.bksdakaltim.web.id" : "";
  return `${isHttps ? "; Secure" : ""}${domainAttr}`;
}

function setAuthCookie(name: string, value: string) {
  if (typeof document === "undefined") return;

  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${AUTH_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${cookieSecurityAttributes()}`;
}

function deleteAuthCookie(name: string) {
  if (typeof document === "undefined") return;

  // 1. Host-only cookie deletion
  document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
  // 2. Production domain deletion
  document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; domain=.bksdakaltim.web.id; SameSite=Lax`;
  // 3. Current hostname domain deletion
  if (typeof window !== "undefined" && window.location.hostname) {
    document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; domain=${window.location.hostname}; SameSite=Lax`;
  }
}

export function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;

  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) {
    const rawValue = parts.pop()?.split(";").shift() ?? null;
    return rawValue ? decodeURIComponent(rawValue) : null;
  }

  return null;
}

function getUserString() {
  if (typeof window === "undefined") return null;

  const localUser = localStorage.getItem("bksda_user");
  if (localUser) return localUser;

  const cookieUser = getCookie("bksda_user");
  return cookieUser;
}

export function getAuthSnapshot() {
  if (typeof window === "undefined") return "";

  const loggedIn = localStorage.getItem("bksda_logged_in") || getCookie("bksda_logged_in") || "";
  const user = getUserString() || "";

  return `${loggedIn}\n${user}`;
}

export function parseAuthSnapshot(snapshot: string) {
  const newlineIndex = snapshot.indexOf("\n");
  if (newlineIndex === -1) {
    return { token: null, user: null };
  }

  const loggedIn = snapshot.substring(0, newlineIndex);
  const userString = snapshot.substring(newlineIndex + 1);

  if (!loggedIn || !userString) {
    return { token: null, user: null };
  }

  try {
    const user = JSON.parse(userString) as StoredUser;
    if (user.nama_lengkap && !user.name) user.name = user.nama_lengkap;

    const token = (typeof window !== "undefined" ? localStorage.getItem("bksda_token") : null) || "session";
    return { token, user };
  } catch {
    return { token: null, user: null };
  }
}

export const authStore = {
  subscribe(listener: () => void) {
    if (typeof window === "undefined") return () => {};

    const notify = () => listener();

    window.addEventListener("auth-change", notify);
    window.addEventListener("storage", notify);
    window.addEventListener("pageshow", notify);
    window.addEventListener("popstate", notify);
    window.addEventListener("focus", notify);
    document.addEventListener("visibilitychange", notify);

    if (authChannel) {
      authChannel.addEventListener("message", notify);
    }

    return () => {
      window.removeEventListener("auth-change", notify);
      window.removeEventListener("storage", notify);
      window.removeEventListener("pageshow", notify);
      window.removeEventListener("popstate", notify);
      window.removeEventListener("focus", notify);
      document.removeEventListener("visibilitychange", notify);

      if (authChannel) {
        authChannel.removeEventListener("message", notify);
      }
    };
  },

  getSnapshot: getAuthSnapshot,

  // Fungsi Login Sentral
  login(token: string, userData: unknown) {
    if (typeof window === "undefined") return;

    try {
      const prevRaw = localStorage.getItem("bksda_user");
      const prev = prevRaw ? JSON.parse(prevRaw) : null;
      const next = userData as { id?: unknown; username?: unknown } | null;
      const prevIdent = prev?.id ?? prev?.username;
      const nextIdent = next?.id ?? next?.username;
      if (prevIdent && nextIdent && String(prevIdent) !== String(nextIdent)) {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && (k.startsWith("bksda_") || k.startsWith("bmn.")) && !["bksda_logged_in", "bksda_user", "bksda_token"].includes(k)) {
            localStorage.removeItem(k);
          }
        }
        import("./echo").then(({ disconnectEcho }) => disconnectEcho()).catch(() => {});
      }
    } catch {}
    
    const userJson = JSON.stringify(userData);
    localStorage.removeItem("bksda_portal_dashboard_cache");
    localStorage.setItem("bksda_logged_in", "true");
    localStorage.setItem("bksda_user", userJson);
    if (token) {
      localStorage.setItem("bksda_token", token);
    } else {
      localStorage.removeItem("bksda_token");
    }
    
    setAuthCookie("bksda_logged_in", "true");
    setAuthCookie("bksda_user", userJson);
    deleteAuthCookie("bksda_token");

    clearGetCache(true);

    window.dispatchEvent(new Event("auth-change"));

    if (authChannel) {
      try {
        authChannel.postMessage({ type: "LOGIN", token, user: userData });
      } catch {}
    }
  },

  // Update User Data and optional refreshed token
  updateUser(userData: unknown, token?: string | null) {
    if (typeof window === "undefined") return;

    const userJson = JSON.stringify(userData);
    const existingUser = localStorage.getItem("bksda_user");
    const existingToken = localStorage.getItem("bksda_token");
    const nextToken = typeof token === "string" && token.length > 0 ? token : null;
    const userChanged = existingUser !== userJson;
    const tokenChanged = nextToken !== null && nextToken !== existingToken;

    if (!userChanged && !tokenChanged) {
      return; // No change, avoid dispatching events
    }

    if (userChanged) {
      localStorage.setItem("bksda_user", userJson);
      setAuthCookie("bksda_user", userJson);
      clearGetCache();
    }

    if (tokenChanged && nextToken) {
      localStorage.setItem("bksda_token", nextToken);
    }

    window.dispatchEvent(new Event("auth-change"));

    if (authChannel) {
      try {
        authChannel.postMessage({ type: "USER_UPDATE", user: userData, token: nextToken });
      } catch {}
    }
  },

  // Fungsi Logout Sentral
  logout() {
    if (typeof window === "undefined") return;

    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith("bksda_") || k.startsWith("bmn."))) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {
      localStorage.removeItem("bksda_logged_in");
      localStorage.removeItem("bksda_user");
      localStorage.removeItem("bksda_token");
      localStorage.removeItem("bksda_portal_dashboard_cache");
      localStorage.removeItem("bksda_portal_nav_tab");
      localStorage.removeItem("bksda_kalkulator_panjar_v2");
      localStorage.removeItem("bksda_visum_spd_draft_v2");
      localStorage.removeItem("bksda_visum_spd_selected_template_id");
      localStorage.removeItem("bksda_visum_spd_type_v1");
    }
    
    deleteAuthCookie("bksda_logged_in");
    deleteAuthCookie("bksda_user");
    deleteAuthCookie("bksda_token");
    deleteAuthCookie("laravel_session");
    deleteAuthCookie("XSRF-TOKEN");
    import("./echo").then(({ disconnectEcho }) => disconnectEcho()).catch(() => {});

    try {
      clearGetCache(true);
    } catch {}

    window.dispatchEvent(new Event("auth-change"));

    if (authChannel) {
      try {
        authChannel.postMessage({ type: "LOGOUT" });
      } catch {}
    }
  }
};
