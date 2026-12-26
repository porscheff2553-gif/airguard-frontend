import { useCallback, useEffect, useRef, useState } from "react";

// ── Response types (documented in the backend README) ──────────────────────
export type AqiLevel = "good" | "moderate" | "sensitive" | "unhealthy" | "very-unhealthy" | "hazardous";
export type ActivityLevel = "resting" | "light" | "moderate" | "intense";
export type Sensitivity = "conservative" | "standard" | "relaxed";
export type AlertHaptic = "vibration" | "led" | "both";
export type Units = "metric" | "imperial";

export type Settings = { sensitivity: Sensitivity; haptic: AlertHaptic; units: Units; btConnected: boolean };
export type Profile = { age: number; outdoorHours: number };
export type Me = {
  user: { id: string; name: string; email: string };
  profile: Profile;
  settings: Settings;
  device: { name: string; battery: number | null; lastSyncAt: string | null };
};
export type Reading = {
  id: number;
  recordedAt: string;
  pm25: number;
  heartRate: number | null;
  activity: ActivityLevel;
  doseRate: number;
  location: string | null;
};
export type HourPoint = { hour: string; pm25: number | null };
export type DashboardData = {
  current: Reading | null;
  exposure: { cumDose: number; maxDailyDose: number; remaining: number; activeHours: number };
  hourly: HourPoint[];
  alertCount: number;
};
export type DaySummary = { day: string; date: string; avg: number | null; peak: number | null; hourly: HourPoint[] };
export type AlertItem = { id: number; timestamp: string; date: string; pm25: number; reason: string };

// ── Client ─────────────────────────────────────────────────────────────────
const API_URL = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8000" : "")).replace(/\/+$/, "");
const TOKEN_KEY = "airguard-token";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
}

// The token is also held in memory so that sign-in works when browser storage is unavailable.
let token: string | null = null;
try {
  token = localStorage.getItem(TOKEN_KEY);
} catch {
  // Start signed out.
}

export function hasToken() {
  return token !== null;
}

export function setToken(value: string | null) {
  token = value;
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Keep the in-memory token.
  }
}

let onSessionExpired = () => {};
export function setSessionExpiredHandler(handler: () => void) {
  onSessionExpired = handler;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!API_URL) throw new ApiError("This site is missing its server address (VITE_API_URL).", 0);

  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const sentToken = token;
  let response: Response;
  let data: any;
  try {
    response = await fetch(`${API_URL}/api/v1${path}?tz=${encodeURIComponent(tz)}`, {
      method,
      headers: {
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(sentToken && { Authorization: `Bearer ${sentToken}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    data = await response.json();
  } catch {
    throw new ApiError("Can't reach AirGuard right now. Please try again in a moment.", 0);
  }

  if (!response.ok) {
    // Ignore a late 401 that belongs to an earlier session.
    if (response.status === 401 && sentToken && sentToken === token) onSessionExpired();
    const detail = data?.detail;
    const message = typeof detail === "string" ? detail : detail?.[0]?.msg;
    throw new ApiError(message ?? "Something went wrong. Please try again.", response.status);
  }
  return data as T;
}

export async function authenticate(mode: "login" | "signup", body: { name?: string; email: string; password: string }) {
  const result = await request<{ accessToken: string }>("POST", `/auth/${mode}`, body);
  setToken(result.accessToken);
}

export const getMe = () => request<Me>("GET", "/me");
export const patchProfile = (body: Partial<Profile>) => request<Profile>("PATCH", "/me/profile", body);
export const patchSettings = (body: Partial<Settings>) => request<Settings>("PATCH", "/me/settings", body);

/**
 * Loads `path` on mount and whenever `refreshKey` changes, keeping the previous data on screen meanwhile.
 * With `pollMs` it also reloads on a timer while the tab is visible.
 */
export function useApi<T>(path: string, { refreshKey, pollMs }: { refreshKey?: unknown; pollMs?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const loading = useRef(false);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let stale = false;
    loading.current = true;
    request<T>("GET", path).then(
      (result) => {
        if (stale) return;
        loading.current = false;
        setData(result);
        setError(null);
      },
      (reason) => {
        if (stale) return;
        loading.current = false;
        setError(errorMessage(reason));
      },
    );
    return () => {
      stale = true;
    };
  }, [path, refreshKey, attempt]);

  useEffect(() => {
    if (!pollMs) return;
    const refreshIfVisible = () => {
      // Let a slow request finish (a sleeping server can take a minute) rather than replacing it.
      if (!document.hidden && !loading.current) reload();
    };
    const id = setInterval(refreshIfVisible, pollMs);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [pollMs, reload]);

  return { data, error, reload };
}
