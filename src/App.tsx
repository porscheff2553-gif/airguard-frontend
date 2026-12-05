import { useState, useEffect, useRef } from "react";
import {
  AreaChart, Area,
  BarChart, Bar,
  XAxis, YAxis,
  CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, Cell,
} from "recharts";

// ── Types ──────────────────────────────────────────────────────────────────
type Screen = "dashboard" | "history" | "alerts" | "health" | "device";
type AqiLevel = "good" | "moderate" | "sensitive" | "unhealthy" | "very-unhealthy" | "hazardous";
type ActivityLevel = "resting" | "light" | "moderate" | "intense";
type Sensitivity = "conservative" | "standard" | "relaxed";
type AlertHaptic = "vibration" | "led" | "both";
type PersonalProfile = { age: string; outdoorHours: string };

// ── AQI palette ────────────────────────────────────────────────────────────
const AQI = [
  { max: 12,    level: "good" as AqiLevel,          label: "Good",                   color: "#16a34a", bg: "#dcfce7", text: "#14532d" },
  { max: 35.4,  level: "moderate" as AqiLevel,      label: "Moderate",               color: "#d97706", bg: "#fef3c7", text: "#78350f" },
  { max: 55.4,  level: "sensitive" as AqiLevel,     label: "Unhealthy",               color: "#ea580c", bg: "#ffedd5", text: "#7c2d12" },
  { max: 150.4, level: "unhealthy" as AqiLevel,     label: "Unhealthy",              color: "#dc2626", bg: "#fee2e2", text: "#7f1d1d" },
  { max: 250.4, level: "very-unhealthy" as AqiLevel,label: "Very Unhealthy",         color: "#9333ea", bg: "#f3e8ff", text: "#4a044e" },
  { max: Infinity, level: "hazardous" as AqiLevel,  label: "Hazardous",              color: "#7f1d1d", bg: "#fecaca", text: "#450a0a" },
];

const SENSITIVITY_THRESHOLDS: Record<Sensitivity, number> = {
  conservative: 12,
  standard: 35.4,
  relaxed: 55.4,
};

const BREATHING_RATES: Record<ActivityLevel, number> = {
  resting: 7.5, light: 15, moderate: 30, intense: 50,
};
const ACTIVITY_HR: Record<ActivityLevel, [number, number]> = {
  resting: [50, 70], light: [71, 100], moderate: [101, 140], intense: [141, 190],
};

const SAFE_DAILY_DOSE = 252; // µg, based on WHO 24h guideline @ resting
const PROFILE_STORAGE_KEY = "airguard-personal-profile";

function loadPersonalProfile(): PersonalProfile {
  try {
    const saved = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (saved) {
      const profile = JSON.parse(saved) as Partial<PersonalProfile>;
      return {
        age: typeof profile.age === "string" ? profile.age : "34",
        outdoorHours: typeof profile.outdoorHours === "string" ? profile.outdoorHours : "4",
      };
    }
  } catch {
    // Use defaults when saved profile data is unavailable or malformed.
  }
  return { age: "34", outdoorHours: "4" };
}

function calculateMaxDailyDose(profile: PersonalProfile): number | null {
  const age = Number(profile.age);
  const outdoorHours = Number(profile.outdoorHours);
  if (!Number.isFinite(age) || age < 1 || age > 120 || !Number.isFinite(outdoorHours) || outdoorHours < 0 || outdoorHours > 24) {
    return null;
  }

  const ageFactor = age < 18 || age >= 65 ? 0.8 : 1;
  return SAFE_DAILY_DOSE * (outdoorHours / 24) * ageFactor;
}

function getAqi(pm25: number) {
  return AQI.find((t) => pm25 <= t.max) ?? AQI[AQI.length - 1];
}
function hrToActivity(hr: number): ActivityLevel {
  for (const [lvl, [mn, mx]] of Object.entries(ACTIVITY_HR) as [ActivityLevel, [number, number]][]) {
    if (hr >= mn && hr <= mx) return lvl;
  }
  return "intense";
}
function doseRate(pm25: number, act: ActivityLevel) {
  return +(pm25 * BREATHING_RATES[act] * 0.001 * 0.7).toFixed(3);
}
function formatTimeOfDay(hour: string) {
  const value = Number(hour.split(":")[0]);
  if (value === 0) return "12 AM";
  if (value === 12) return "12 PM";
  return `${value % 12} ${value < 12 ? "AM" : "PM"}`;
}

// ── Seed data ──────────────────────────────────────────────────────────────
function makeHourly(day: number): { hour: string; pm25: number }[] {
  const seed = day * 13;
  return Array.from({ length: 24 }, (_, h) => {
    const rush = (h >= 7 && h <= 9) || (h >= 17 && h <= 19);
    const base = rush ? 45 + ((seed + h) % 30) : h < 5 ? 8 + ((seed + h) % 6) : 18 + ((seed + h) % 18);
    return { hour: `${String(h).padStart(2, "0")}:00`, pm25: +Math.min(140, Math.max(3, base)).toFixed(1) };
  });
}

const WEEK_DATA = [
  { day: "Mon", avg: 19.4, peak: 48, hourly: makeHourly(0) },
  { day: "Tue", avg: 24.1, peak: 67, hourly: makeHourly(1) },
  { day: "Wed", avg: 31.8, peak: 89, hourly: makeHourly(2) },
  { day: "Thu", avg: 14.2, peak: 28, hourly: makeHourly(3) },
  { day: "Fri", avg: 41.5, peak: 115, hourly: makeHourly(4) },
  { day: "Sat", avg: 11.8, peak: 22, hourly: makeHourly(5) },
  { day: "Sun", avg: 17.3, peak: 36, hourly: makeHourly(6) },
];

const ALERT_LOG = [
  { id: 1, timestamp: "2:47 PM",  date: "Today",     pm25: 62.1, reason: "Exposure exceeded standard threshold",     level: "unhealthy" as AqiLevel },
  { id: 2, timestamp: "8:14 AM",  date: "Today",     pm25: 47.3, reason: "Unhealthy threshold reached",               level: "sensitive" as AqiLevel },
  { id: 3, timestamp: "6:02 PM",  date: "Yesterday", pm25: 89.4, reason: "Unhealthy level — move indoors recommended", level: "unhealthy" as AqiLevel },
  { id: 4, timestamp: "7:55 AM",  date: "Yesterday", pm25: 38.2, reason: "Morning commute spike detected",             level: "moderate" as AqiLevel },
  { id: 5, timestamp: "5:30 PM",  date: "Friday",    pm25: 115,  reason: "High traffic corridor — wristband notified", level: "very-unhealthy" as AqiLevel },
  { id: 6, timestamp: "8:01 AM",  date: "Friday",    pm25: 44.1, reason: "Unhealthy threshold reached",                 level: "sensitive" as AqiLevel },
];

// ── Shared UI atoms ────────────────────────────────────────────────────────
function AqiBadge({ aqi, size = "sm" }: { aqi: ReturnType<typeof getAqi>; size?: "sm" | "md" }) {
  return (
    <span
      className={`inline-flex items-center font-medium rounded-full ${size === "md" ? "px-3 py-1 text-sm" : "px-2.5 py-0.5 text-xs"}`}
      style={{ background: aqi.bg, color: aqi.text }}
    >
      {aqi.label}
    </span>
  );
}

function ExposureTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { value: number }[];
  label?: string;
}) {
  if (!active || !payload?.length || !label) return null;

  const exposure = payload[0].value;
  const exposureAqi = getAqi(exposure);

  return (
    <div
      className="rounded-xl px-3 py-2.5"
      style={{
        background: "#fff",
        border: `1px solid ${exposureAqi.color}44`,
        boxShadow: "0 8px 24px rgba(15,23,42,.14)",
      }}
    >
      <p className="text-xs font-medium" style={{ color: "#64748b" }}>
        {formatTimeOfDay(label)}
      </p>
      <p className="font-display font-bold text-base mt-0.5" style={{ color: exposureAqi.color }}>
        {exposure.toFixed(1)} µg/m³
      </p>
      <p className="text-xs mt-0.5" style={{ color: exposureAqi.text }}>
        {exposureAqi.label}
      </p>
    </div>
  );
}

// ── Exposure Ring ──────────────────────────────────────────────────────────
function ExposureRing({ cumDose, aqi, maxDailyDose }: { cumDose: number; aqi: ReturnType<typeof getAqi>; maxDailyDose: number }) {
  const r = 52;
  const cx = 64;
  const circumference = 2 * Math.PI * r;
  const pct = maxDailyDose > 0 ? Math.min(cumDose / maxDailyDose, 1) : 0;
  const filled = pct * circumference;

  return (
    <div
      className="rounded-2xl p-5 slide-up"
      style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.08), 0 0 0 1px rgba(0,0,0,.05)" }}
    >
      <div className="flex items-center justify-between mb-4">
        <div>
          <p className="text-xs font-medium tracking-wide uppercase" style={{ color: "#64748b" }}>
            Today&apos;s Exposure
          </p>
          <p className="font-display font-semibold text-lg mt-0.5" style={{ color: "#0f172a" }}>
            {cumDose.toFixed(1)} <span className="text-sm font-normal" style={{ color: "#64748b" }}>µg inhaled</span>
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs" style={{ color: "#94a3b8" }}>Safe limit</p>
          <p className="font-display font-semibold text-sm" style={{ color: "#64748b" }}>{maxDailyDose.toFixed(1)} µg</p>
        </div>
      </div>

      <div className="flex items-center gap-5">
        {/* SVG ring */}
        <div className="relative flex-shrink-0" style={{ width: 128, height: 128 }}>
          <svg width="128" height="128" viewBox="0 0 128 128">
            {/* track */}
            <circle cx={cx} cy={cx} r={r} fill="none" stroke="#f1f5f9" strokeWidth="10" />
            {/* fill */}
            <circle
              cx={cx} cy={cx} r={r}
              fill="none"
              stroke={pct > 0.85 ? "#dc2626" : pct > 0.6 ? "#ea580c" : pct > 0.35 ? "#d97706" : "#16a34a"}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={`${filled} ${circumference - filled}`}
              transform={`rotate(-90 ${cx} ${cx})`}
              className="ring-animate"
              style={{ transition: "stroke-dasharray 0.9s cubic-bezier(0.34,1.56,0.64,1)" }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-display font-bold" style={{ fontSize: "1.6rem", lineHeight: 1, color: "#0f172a" }}>
              {Math.round(pct * 100)}%
            </span>
            <span className="text-xs mt-0.5" style={{ color: "#94a3b8" }}>of limit</span>
          </div>
        </div>

        {/* legend */}
        <div className="flex-1 space-y-2.5">
          {[
            { label: "Dose rate", value: `${doseRate(14.2, "resting").toFixed(2)} µg/min` },
            { label: "Active hrs", value: "6.5 h" },
            { label: "Remaining", value: `${Math.max(0, maxDailyDose - cumDose).toFixed(0)} µg` },
          ].map(({ label, value }) => (
            <div key={label}>
              <p className="text-xs" style={{ color: "#94a3b8" }}>{label}</p>
              <p className="font-display font-semibold text-sm" style={{ color: "#0f172a" }}>{value}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Dashboard ──────────────────────────────────────────────────────────────
function Dashboard({
  pm25, hr, cumDose, btConnected, userName, maxDailyDose,
}: {
  pm25: number; hr: number; cumDose: number; btConnected: boolean; userName: string; maxDailyDose: number;
}) {
  const aqi = getAqi(pm25);
  const act = hrToActivity(hr);

  const recommendations: Record<AqiLevel, { icon: string; text: string; action: string }> = {
    good: { icon: "✅", text: "Air quality is good.", action: "Enjoy outdoor activity freely — no action needed." },
    moderate: { icon: "🟡", text: "Moderate air quality.", action: "Sensitive individuals should limit prolonged outdoor exertion." },
    sensitive: { icon: "🟠", text: "Unhealthy air quality.", action: "Reduce outdoor time. Consider wearing a surgical mask." },
    unhealthy: { icon: "🔴", text: "Unhealthy air quality.", action: "Limit outdoor exposure. Wear N95/KN95. Move indoors when possible." },
    "very-unhealthy": { icon: "🟣", text: "Very unhealthy air.", action: "Stay indoors with windows closed. N95 required if going out." },
    hazardous: { icon: "⛔", text: "Hazardous conditions.", action: "Remain indoors. Avoid all outdoor activity. Alert sent to wristband." },
  };

  return (
    <div className="flex-1 overflow-y-auto pb-24 space-y-3 px-4 pt-4">
      {/* Greeting */}
      <div className="pt-1 pb-1">
        <p className="text-xs font-medium" style={{ color: "#94a3b8" }}>
          {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
        </p>
        <h2 className="font-display font-bold text-2xl mt-0.5" style={{ color: "#0f172a" }}>
          Welcome back, {userName} 👋
        </h2>
      </div>

      {/* Location + BT header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="#64748b">
            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z" />
          </svg>
          <span className="text-sm font-medium" style={{ color: "#475569" }}>Mission District, SF</span>
        </div>
        <div
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium"
          style={{
            background: btConnected ? "#dcfce7" : "#f1f5f9",
            color: btConnected ? "#14532d" : "#94a3b8",
          }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
            <path d="M17.71 7.71L12 2h-1v7.59L6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 11 14.41V22h1l5.71-5.71-4.3-4.29 4.3-4.29zM13 5.83l1.88 1.88L13 9.59V5.83zm1.88 10.46L13 18.17v-3.76l1.88 1.88z" />
          </svg>
          {btConnected ? "AirBand Connected" : "No Wristband"}
        </div>
      </div>

      {/* Big PM2.5 card */}
      <div
        className="rounded-2xl p-5 slide-up"
        style={{ background: aqi.bg, boxShadow: "0 1px 3px rgba(0,0,0,.08), 0 0 0 1px rgba(0,0,0,.05)" }}
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium tracking-wide uppercase" style={{ color: aqi.text + "bb" }}>
              Current PM2.5
            </p>
            <div className="flex items-end gap-2 mt-1">
              <span className="font-display font-bold" style={{ fontSize: "4.5rem", lineHeight: 1, color: aqi.color }}>
                {pm25.toFixed(1)}
              </span>
              <span className="font-display font-medium text-lg pb-2" style={{ color: aqi.color + "aa" }}>
                µg/m³
              </span>
            </div>
            <AqiBadge aqi={aqi} size="md" />
          </div>
          {/* live pulse */}
          <div className="flex flex-col items-center gap-1 mt-1">
            <div className="relative flex items-center justify-center w-10 h-10">
              <div className="live-dot w-3 h-3 rounded-full" style={{ background: aqi.color }} />
              <div
                className="absolute w-10 h-10 rounded-full opacity-20"
                style={{ background: aqi.color, animation: "blink 1.8s ease-in-out infinite" }}
              />
            </div>
            <span className="text-xs font-medium" style={{ color: aqi.text }}>LIVE</span>
          </div>
        </div>

        {/* recommendation */}
        <div
          className="mt-4 p-3 rounded-xl"
          style={{ background: "rgba(255,255,255,0.6)" }}
        >
          <div className="flex items-start gap-2">
            <span className="text-base leading-none mt-0.5">{recommendations[aqi.level].icon}</span>
            <div>
              <p className="text-sm font-semibold" style={{ color: aqi.text }}>
                {recommendations[aqi.level].text}
              </p>
              <p className="text-sm mt-0.5" style={{ color: aqi.text, opacity: 0.8 }}>
                {recommendations[aqi.level].action}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Exposure ring */}
      <ExposureRing cumDose={cumDose} aqi={aqi} maxDailyDose={maxDailyDose} />

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Heart Rate", value: `${hr}`, unit: "BPM", icon: "❤️" },
          { label: "Activity", value: act.charAt(0).toUpperCase() + act.slice(1), unit: "", icon: "🏃" },
          { label: "Dose Rate", value: doseRate(pm25, act).toFixed(2), unit: "µg/min", icon: "💨" },
        ].map(({ label, value, unit, icon }) => (
          <div
            key={label}
            className="rounded-2xl p-3.5"
            style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
          >
            <div className="text-base mb-1">{icon}</div>
            <p className="font-display font-bold text-lg leading-none" style={{ color: "#0f172a" }}>
              {value}
            </p>
            {unit && <p className="font-mono text-xs mt-0.5" style={{ color: "#94a3b8" }}>{unit}</p>}
            <p className="text-xs mt-1.5" style={{ color: "#94a3b8" }}>{label}</p>
          </div>
        ))}
      </div>

      {/* Hourly exposure chart */}
      <div
        className="rounded-2xl p-4"
        style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
      >
        <div className="flex items-end justify-between mb-3">
          <div>
            <p className="text-xs font-medium tracking-wide uppercase" style={{ color: "#94a3b8" }}>
              Today&apos;s Exposure
            </p>
            <p className="text-xs mt-0.5" style={{ color: "#64748b" }}>
              PM2.5 concentration throughout the day
            </p>
          </div>
          <span className="font-mono text-xs" style={{ color: "#94a3b8" }}>µg/m³</span>
        </div>
        <ResponsiveContainer width="100%" height={190}>
          <AreaChart data={WEEK_DATA[5].hourly} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
            <defs>
              <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={aqi.color} stopOpacity={0.15} />
                <stop offset="95%" stopColor={aqi.color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
            <XAxis
              dataKey="hour"
              ticks={["00:00", "06:00", "12:00", "18:00", "23:00"]}
              tickFormatter={formatTimeOfDay}
              tick={{ fontSize: 10, fill: "#94a3b8", fontFamily: "Inter" }}
              tickLine={false}
              axisLine={false}
              minTickGap={12}
            />
            <YAxis
              domain={[0, 80]}
              ticks={[0, 20, 40, 60, 80]}
              tick={{ fontSize: 10, fill: "#94a3b8", fontFamily: "DM Mono" }}
              tickLine={false}
              axisLine={false}
              width={36}
            />
            <ReferenceLine y={35.4} stroke="#d97706" strokeDasharray="3 2" strokeOpacity={0.5} />
            <Tooltip
              content={<ExposureTooltip />}
              cursor={{ stroke: "#94a3b8", strokeWidth: 1, strokeDasharray: "3 3" }}
            />
            <Area
              type="monotone"
              dataKey="pm25"
              stroke={aqi.color}
              strokeWidth={2.5}
              fill="url(#g1)"
              dot={false}
              activeDot={{ r: 4, fill: aqi.color, stroke: "#fff", strokeWidth: 2 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ── History ────────────────────────────────────────────────────────────────
function HistoryScreen() {
  const [view, setView] = useState<"24h" | "7d">("7d");
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  const selectedDayData = selectedDay !== null ? WEEK_DATA[selectedDay] : null;

  const CustomTooltip = ({ active, payload, label }: {active?: boolean; payload?: {value: number}[]; label?: string}) => {
    if (!active || !payload?.length) return null;
    const aqi = getAqi(payload[0].value);
    return (
      <div className="rounded-xl px-3 py-2" style={{ background: "#fff", boxShadow: "0 4px 12px rgba(0,0,0,.12)", border: `1px solid ${aqi.color}44` }}>
        <p className="font-mono text-xs" style={{ color: "#64748b" }}>{label}</p>
        <p className="font-display font-bold text-base" style={{ color: aqi.color }}>{payload[0].value} µg/m³</p>
        <p className="text-xs" style={{ color: aqi.text }}>{aqi.label}</p>
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto pb-24 px-4 pt-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-medium tracking-wide uppercase" style={{ color: "#94a3b8" }}>Exposure</p>
          <h2 className="font-display font-bold text-2xl" style={{ color: "#0f172a" }}>History</h2>
        </div>
        {/* tab toggle */}
        <div
          className="flex rounded-xl p-0.5"
          style={{ background: "#e2e8f0" }}
        >
          {(["24h", "7d"] as const).map((t) => (
            <button
              key={t}
              onClick={() => { setView(t); setSelectedDay(null); }}
              className="px-4 py-1.5 rounded-lg text-sm font-semibold transition-all"
              style={{
                background: view === t ? "#fff" : "transparent",
                color: view === t ? "#0f172a" : "#64748b",
                boxShadow: view === t ? "0 1px 3px rgba(0,0,0,.1)" : "none",
              }}
            >
              {t.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {view === "7d" && (
        <>
          {/* 7-day bar chart */}
          <div
            className="rounded-2xl p-4"
            style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
          >
            <p className="text-xs font-medium tracking-wide uppercase mb-1" style={{ color: "#94a3b8" }}>7-Day Average PM2.5</p>
            <p className="text-xs mb-4" style={{ color: "#cbd5e1" }}>Tap a day to see hourly breakdown</p>
            <ResponsiveContainer width="100%" height={160}>
              <BarChart data={WEEK_DATA} margin={{ top: 4, right: 0, left: -24, bottom: 0 }} barCategoryGap="30%"
                onClick={(d) => {
                  if (d?.activeTooltipIndex != null) {
                    setSelectedDay(d.activeTooltipIndex === selectedDay ? null : d.activeTooltipIndex);
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#94a3b8", fontFamily: "Inter" }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "#94a3b8", fontFamily: "DM Mono" }} tickLine={false} axisLine={false} />
                <ReferenceLine y={35.4} stroke="#d97706" strokeDasharray="4 2" strokeOpacity={0.6} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: "#f8fafc" }} />
                <Bar dataKey="avg" radius={[6, 6, 0, 0]}>
                  {WEEK_DATA.map((d, i) => (
                    <Cell
                      key={i}
                      fill={getAqi(d.avg).color}
                      fillOpacity={selectedDay === null || selectedDay === i ? 1 : 0.3}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* summary table */}
          <div
            className="rounded-2xl overflow-hidden"
            style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
          >
            <div
              className="grid grid-cols-4 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide"
              style={{ color: "#94a3b8", background: "#f8fafc", borderBottom: "1px solid #f1f5f9" }}
            >
              <span>Day</span>
              <span className="text-center">Avg</span>
              <span className="text-center">Peak</span>
              <span className="text-right">Level</span>
            </div>
            {WEEK_DATA.map((d, i) => {
              const aqi = getAqi(d.avg);
              return (
                <button
                  key={d.day}
                  className="w-full grid grid-cols-4 px-4 py-3 items-center text-sm transition-colors"
                  style={{
                    borderBottom: i < WEEK_DATA.length - 1 ? "1px solid #f8fafc" : "none",
                    background: selectedDay === i ? aqi.bg : "transparent",
                  }}
                  onClick={() => setSelectedDay(selectedDay === i ? null : i)}
                >
                  <span className="font-semibold text-left" style={{ color: "#0f172a" }}>{d.day}</span>
                  <span className="font-display font-bold text-center" style={{ color: aqi.color }}>{d.avg}</span>
                  <span className="font-mono text-xs text-center" style={{ color: "#64748b" }}>{d.peak}</span>
                  <div className="flex justify-end">
                    <AqiBadge aqi={aqi} />
                  </div>
                </button>
              );
            })}
          </div>

          {/* hourly breakdown */}
          {selectedDayData && (
            <div
              className="rounded-2xl p-4 slide-up"
              style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
            >
              <div className="flex items-center justify-between mb-4">
                <p className="font-semibold" style={{ color: "#0f172a" }}>{selectedDayData.day} — Hourly</p>
                <span className="font-mono text-xs px-2 py-0.5 rounded-lg" style={{ background: "#f1f5f9", color: "#64748b" }}>
                  Peak: {selectedDayData.peak} µg/m³
                </span>
              </div>
              <ResponsiveContainer width="100%" height={140}>
                <AreaChart data={selectedDayData.hourly} margin={{ top: 4, right: 0, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="g2" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={getAqi(selectedDayData.avg).color} stopOpacity={0.15} />
                      <stop offset="95%" stopColor={getAqi(selectedDayData.avg).color} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis dataKey="hour" tick={{ fontSize: 9, fill: "#94a3b8", fontFamily: "DM Mono" }} tickLine={false} axisLine={false} interval={5} />
                  <YAxis tick={{ fontSize: 9, fill: "#94a3b8", fontFamily: "DM Mono" }} tickLine={false} axisLine={false} />
                  <ReferenceLine y={35.4} stroke="#d97706" strokeDasharray="3 2" strokeOpacity={0.6} />
                  <ReferenceLine y={selectedDayData.peak} stroke={getAqi(selectedDayData.peak).color} strokeDasharray="3 2" strokeOpacity={0.5}
                    label={{ value: "Peak", fontSize: 9, fill: getAqi(selectedDayData.peak).color, fontFamily: "DM Mono" }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Area type="monotone" dataKey="pm25" stroke={getAqi(selectedDayData.avg).color} strokeWidth={2} fill="url(#g2)" dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </>
      )}

      {view === "24h" && (
        <div
          className="rounded-2xl p-4"
          style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
        >
          <p className="text-xs font-medium tracking-wide uppercase mb-4" style={{ color: "#94a3b8" }}>
            Last 24 Hours — Hourly PM2.5
          </p>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={WEEK_DATA[4].hourly} margin={{ top: 4, right: 0, left: -24, bottom: 0 }}>
              <defs>
                <linearGradient id="g24" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#dc2626" stopOpacity={0.12} />
                  <stop offset="95%" stopColor="#dc2626" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="hour" tick={{ fontSize: 9, fill: "#94a3b8", fontFamily: "DM Mono" }} tickLine={false} axisLine={false} interval={5} />
              <YAxis tick={{ fontSize: 9, fill: "#94a3b8", fontFamily: "DM Mono" }} tickLine={false} axisLine={false} />
              <ReferenceLine y={35.4} stroke="#d97706" strokeDasharray="3 2" strokeOpacity={0.7}
                label={{ value: "35 Moderate", fontSize: 9, fill: "#d97706", fontFamily: "DM Mono", position: "insideTopLeft" }} />
              <ReferenceLine y={55.4} stroke="#dc2626" strokeDasharray="3 2" strokeOpacity={0.7}
                label={{ value: "55 Unhealthy", fontSize: 9, fill: "#dc2626", fontFamily: "DM Mono", position: "insideTopLeft" }} />
              <Tooltip content={<CustomTooltip />} />
              <Area type="monotone" dataKey="pm25" stroke="#dc2626" strokeWidth={2} fill="url(#g24)" dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

// ── Alerts ─────────────────────────────────────────────────────────────────
function AlertsScreen({ sensitivity, setSensitivity }: { sensitivity: Sensitivity; setSensitivity: (s: Sensitivity) => void }) {
  return (
    <div className="flex-1 overflow-y-auto pb-24 px-4 pt-4 space-y-4">
      <div>
        <p className="text-xs font-medium tracking-wide uppercase" style={{ color: "#94a3b8" }}>Wristband</p>
        <h2 className="font-display font-bold text-2xl" style={{ color: "#0f172a" }}>Alerts</h2>
      </div>

      {/* sensitivity */}
      <div
        className="rounded-2xl p-4"
        style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
      >
        <p className="text-sm font-semibold mb-1" style={{ color: "#0f172a" }}>Alert Sensitivity</p>
        <p className="text-xs mb-4" style={{ color: "#94a3b8" }}>
          Threshold: alerts trigger when PM2.5 exceeds <span className="font-mono font-semibold" style={{ color: "#0f172a" }}>{SENSITIVITY_THRESHOLDS[sensitivity]} µg/m³</span>
        </p>
        <div className="grid grid-cols-3 gap-2">
          {(["conservative", "standard", "relaxed"] as Sensitivity[]).map((s) => {
            const active = sensitivity === s;
            const aqi = getAqi(SENSITIVITY_THRESHOLDS[s]);
            return (
              <button
                key={s}
                onClick={() => setSensitivity(s)}
                className="py-3 px-2 rounded-xl text-center transition-all"
                style={{
                  background: active ? aqi.bg : "#f8fafc",
                  border: `1.5px solid ${active ? aqi.color : "#e2e8f0"}`,
                }}
              >
                <p className="text-xs font-semibold capitalize" style={{ color: active ? aqi.color : "#64748b" }}>{s}</p>
                <p className="font-mono text-xs mt-1" style={{ color: active ? aqi.text : "#94a3b8" }}>{SENSITIVITY_THRESHOLDS[s]} µg/m³</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* log */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: "#94a3b8" }}>Alert Log</p>
        <div
          className="rounded-2xl overflow-hidden"
          style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
        >
          {ALERT_LOG.map((a, i) => {
            const aqi = getAqi(a.pm25);
            return (
              <div
                key={a.id}
                className="flex items-start gap-3 px-4 py-3.5"
                style={{ borderBottom: i < ALERT_LOG.length - 1 ? "1px solid #f8fafc" : "none" }}
              >
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
                  style={{ background: aqi.bg }}
                >
                  <svg width="17" height="17" viewBox="0 0 24 24" fill={aqi.color}>
                    <path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z" />
                  </svg>
                </div>
                <div className="flex-1 min-w-0">
                  {/* timestamp in "2:47 PM — reason" format per spec */}
                  <p className="text-xs font-semibold mb-0.5" style={{ color: aqi.color }}>
                    {a.date}, {a.timestamp}
                  </p>
                  <p className="text-sm font-medium leading-snug" style={{ color: "#0f172a" }}>{a.reason}</p>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="font-mono text-xs font-semibold" style={{ color: "#64748b" }}>{a.pm25} µg/m³</span>
                    <AqiBadge aqi={aqi} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── Health Info ────────────────────────────────────────────────────────────
function HealthScreen() {
  const [open, setOpen] = useState<number | null>(0);

  const items = [
    {
      q: "What is PM2.5?",
      a: "PM2.5 refers to fine particulate matter with a diameter of 2.5 micrometers or less — about 1/30th the width of a human hair. Sources include vehicle exhaust, wood burning, wildfires, and industrial processes. These particles are small enough to bypass the nose and throat and penetrate deep into the lungs and bloodstream.",
    },
    {
      q: "Why does it matter for health?",
      a: "PM2.5 is one of the most harmful air pollutants. Short-term exposure causes irritation of the airways, coughing, and worsening asthma. Long-term exposure is linked to heart disease, lung cancer, reduced lung function, stroke, and premature death. Even low-level chronic exposure below regulatory limits shows measurable health effects.",
    },
    {
      q: "How is my inhaled dose calculated?",
      a: "Your dose (µg) = PM2.5 concentration × breathing rate × time × deposition fraction (0.70). During exercise your breathing rate increases 4–8×, so a 30-minute run at 50 µg/m³ delivers the same lung dose as 2+ hours of rest in the same air. The wristband heart rate sensor informs your breathing rate estimate.",
    },
    {
      q: "What protective equipment should I use?",
      a: "At PM2.5 > 35 µg/m³: wear an N95 or KN95 respirator for outdoor exertion. Standard surgical masks filter only 30–80% of PM2.5 and are insufficient above 55 µg/m³. Above 150 µg/m³ (very unhealthy), stay indoors with windows closed and use air purifiers with HEPA filters.",
    },
    {
      q: "WHO and EPA guideline levels",
      a: "WHO 2021 guidelines: annual average 5 µg/m³, 24-hour average 15 µg/m³. US EPA NAAQS: annual 12 µg/m³, 24-hour 35 µg/m³. The EPA AQI Good category caps at 12 µg/m³ (annual) / 35 µg/m³ (24h). Most urban areas globally exceed the stricter WHO annual guideline.",
    },
  ];

  return (
    <div className="flex-1 overflow-y-auto pb-24 px-4 pt-4 space-y-4">
      <div>
        <p className="text-xs font-medium tracking-wide uppercase" style={{ color: "#94a3b8" }}>Education</p>
        <h2 className="font-display font-bold text-2xl" style={{ color: "#0f172a" }}>Health Guide</h2>
      </div>

      {/* Lung diagram */}
      <div
        className="rounded-2xl overflow-hidden"
        style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
      >
        <div className="px-4 pt-4 pb-1">
          <p className="text-xs font-semibold tracking-wide uppercase" style={{ color: "#94a3b8" }}>
            How PM2.5 Enters Your Body
          </p>
        </div>
        {/* diagram */}
        <svg viewBox="0 0 340 220" width="100%" style={{ display: "block" }}>
          {/* background */}
          <rect width="340" height="220" fill="#f8fafc" />

          {/* trachea */}
          <rect x="161" y="10" width="18" height="38" rx="9" fill="none" stroke="#94a3b8" strokeWidth="2" />

          {/* bronchi split */}
          <path d="M161 46 Q130 70 110 80" fill="none" stroke="#94a3b8" strokeWidth="2" />
          <path d="M179 46 Q210 70 230 80" fill="none" stroke="#94a3b8" strokeWidth="2" />

          {/* left lung outline */}
          <path d="M60 80 Q40 90 38 120 Q36 155 55 175 Q75 192 100 188 Q125 185 130 165 Q140 140 135 110 Q130 85 110 80 Z"
            fill="#fce7f3" stroke="#f9a8d4" strokeWidth="1.5" />
          {/* right lung outline */}
          <path d="M280 80 Q300 90 302 120 Q304 155 285 175 Q265 192 240 188 Q215 185 210 165 Q200 140 205 110 Q210 85 230 80 Z"
            fill="#fce7f3" stroke="#f9a8d4" strokeWidth="1.5" />

          {/* left bronchi branches */}
          <path d="M110 80 Q105 100 95 108" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
          <path d="M110 80 Q108 105 110 118" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
          <path d="M110 80 Q118 102 120 115" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
          <path d="M95 108 Q85 118 82 130" fill="none" stroke="#cbd5e1" strokeWidth="1.2" />
          <path d="M110 118 Q104 130 100 142" fill="none" stroke="#cbd5e1" strokeWidth="1.2" />
          <path d="M120 115 Q126 128 125 142" fill="none" stroke="#cbd5e1" strokeWidth="1.2" />

          {/* right bronchi branches */}
          <path d="M230 80 Q235 100 245 108" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
          <path d="M230 80 Q232 105 230 118" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
          <path d="M230 80 Q222 102 220 115" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
          <path d="M245 108 Q255 118 258 130" fill="none" stroke="#cbd5e1" strokeWidth="1.2" />
          <path d="M230 118 Q236 130 240 142" fill="none" stroke="#cbd5e1" strokeWidth="1.2" />
          <path d="M220 115 Q214 128 215 142" fill="none" stroke="#cbd5e1" strokeWidth="1.2" />

          {/* alveoli clusters — left */}
          {[[82,142],[100,154],[120,154],[82,160],[100,168],[118,162]].map(([cx,cy],i) => (
            <circle key={`la${i}`} cx={cx} cy={cy} r="10" fill="#fce7f3" stroke="#f9a8d4" strokeWidth="1.2" />
          ))}
          {/* alveoli clusters — right */}
          {[[258,142],[240,154],[220,154],[258,160],[240,168],[222,162]].map(([cx,cy],i) => (
            <circle key={`ra${i}`} cx={cx} cy={cy} r="10" fill="#fce7f3" stroke="#f9a8d4" strokeWidth="1.2" />
          ))}

          {/* PM2.5 particles drifting into airways */}
          {/* trachea particles */}
          <circle cx="167" cy="22" r="3" fill="#dc2626" opacity="0.85" />
          <circle cx="173" cy="32" r="2.5" fill="#dc2626" opacity="0.7" />
          <circle cx="169" cy="38" r="2" fill="#ea580c" opacity="0.8" />

          {/* bronchi particles */}
          <circle cx="135" cy="62" r="2.5" fill="#dc2626" opacity="0.8" />
          <circle cx="200" cy="65" r="2" fill="#dc2626" opacity="0.75" />

          {/* bronchiole particles */}
          <circle cx="112" cy="96" r="2" fill="#dc2626" opacity="0.7" />
          <circle cx="228" cy="97" r="2" fill="#dc2626" opacity="0.7" />
          <circle cx="101" cy="124" r="1.8" fill="#ea580c" opacity="0.75" />
          <circle cx="239" cy="124" r="1.8" fill="#ea580c" opacity="0.75" />

          {/* alveoli particles (deep penetration) */}
          <circle cx="85" cy="148" r="2.5" fill="#dc2626" opacity="0.9" />
          <circle cx="102" cy="160" r="2" fill="#dc2626" opacity="0.85" />
          <circle cx="118" cy="158" r="2.5" fill="#7f1d1d" opacity="0.9" />
          <circle cx="255" cy="148" r="2.5" fill="#dc2626" opacity="0.9" />
          <circle cx="238" cy="160" r="2" fill="#dc2626" opacity="0.85" />
          <circle cx="222" cy="158" r="2.5" fill="#7f1d1d" opacity="0.9" />

          {/* bloodstream absorption arrows in alveoli */}
          <path d="M118 165 L128 175" stroke="#dc2626" strokeWidth="1.2" markerEnd="url(#arr)" opacity="0.7" />
          <path d="M222 165 L212 175" stroke="#dc2626" strokeWidth="1.2" markerEnd="url(#arr)" opacity="0.7" />
          <defs>
            <marker id="arr" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
              <path d="M0,0 L0,6 L6,3 z" fill="#dc2626" />
            </marker>
          </defs>

          {/* labels */}
          <text x="170" y="8" textAnchor="middle" fontSize="9" fill="#64748b" fontFamily="DM Mono">Trachea</text>
          <text x="60" y="200" textAnchor="middle" fontSize="9" fill="#94a3b8" fontFamily="DM Mono">Left lung</text>
          <text x="280" y="200" textAnchor="middle" fontSize="9" fill="#94a3b8" fontFamily="DM Mono">Right lung</text>
          <text x="170" y="215" textAnchor="middle" fontSize="9" fill="#64748b" fontFamily="DM Mono">● PM2.5 penetrates to alveoli → enters bloodstream</text>

          {/* legend dot */}
          <circle cx="107" cy="213" r="4" fill="#dc2626" />
        </svg>

        {/* size comparison strip */}
        <div className="px-4 pb-4 pt-1">
          <div
            className="rounded-xl p-3 flex items-end justify-around"
            style={{ background: "#f8fafc" }}
          >
            {[
              { label: "Human hair", size: 48, color: "#94a3b8", microns: "70 µm" },
              { label: "Fine dust", size: 20, color: "#d97706", microns: "10 µm" },
              { label: "PM2.5", size: 6, color: "#dc2626", microns: "2.5 µm" },
            ].map(({ label, size, color, microns }) => (
              <div key={label} className="flex flex-col items-center gap-1.5">
                <div className="rounded-full" style={{ width: size, height: size, background: color, opacity: 0.8 }} />
                <span className="font-mono text-xs font-semibold" style={{ color }}>{microns}</span>
                <span className="text-xs" style={{ color: "#94a3b8" }}>{label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* AQI scale */}
      <div
        className="rounded-2xl p-4"
        style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
      >
        <p className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: "#94a3b8" }}>AQI Color Scale</p>
        <div className="space-y-2">
          {AQI.map((t) => (
            <div key={t.level} className="flex items-center gap-3">
              <div className="w-3 h-3 rounded-sm flex-shrink-0" style={{ background: t.color }} />
              <div className="flex-1">
                <span className="text-sm font-medium" style={{ color: "#0f172a" }}>{t.label}</span>
              </div>
              <span className="font-mono text-xs" style={{ color: "#94a3b8" }}>
                {t.max === Infinity ? ">250" : `0–${t.max}`} µg/m³
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* WHO reference */}
      <div
        className="rounded-2xl p-4"
        style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
      >
        <p className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: "#94a3b8" }}>Reference Guidelines</p>
        <div className="grid grid-cols-3 gap-3">
          {[
            { org: "WHO", period: "Annual", val: "5", color: "#16a34a" },
            { org: "WHO", period: "24-hour", val: "15", color: "#d97706" },
            { org: "EPA", period: "24-hour", val: "35", color: "#ea580c" },
          ].map(({ org, period, val, color }) => (
            <div key={org + period} className="text-center p-3 rounded-xl" style={{ background: "#f8fafc" }}>
              <p className="font-mono text-xs font-semibold" style={{ color: "#64748b" }}>{org}</p>
              <p className="font-display font-bold text-2xl mt-1" style={{ color }}>{val}</p>
              <p className="font-mono text-xs" style={{ color: "#94a3b8" }}>µg/m³</p>
              <p className="text-xs mt-1" style={{ color: "#94a3b8" }}>{period}</p>
            </div>
          ))}
        </div>
      </div>

      {/* FAQ accordion */}
      <div className="space-y-2">
        {items.map((item, i) => (
          <div
            key={i}
            className="rounded-2xl overflow-hidden"
            style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
          >
            <button
              className="w-full flex items-center justify-between px-4 py-4 text-left"
              onClick={() => setOpen(open === i ? null : i)}
            >
              <span className="text-sm font-semibold pr-4" style={{ color: "#0f172a" }}>{item.q}</span>
              <svg
                width="18" height="18" viewBox="0 0 24 24" fill="currentColor"
                style={{ color: "#94a3b8", flexShrink: 0, transform: open === i ? "rotate(180deg)" : "rotate(0)", transition: "transform 0.2s" }}
              >
                <path d="M7 10l5 5 5-5z" />
              </svg>
            </button>
            {open === i && (
              <div className="px-4 pb-4 text-sm leading-relaxed" style={{ color: "#475569", borderTop: "1px solid #f8fafc" }}>
                <div className="pt-3">{item.a}</div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Device / Settings ──────────────────────────────────────────────────────
function DeviceScreen({
  btConnected, setBt,
  haptic, setHaptic,
  profile, setProfile, maxDailyDose,
}: {
  btConnected: boolean; setBt: (v: boolean) => void;
  haptic: AlertHaptic; setHaptic: (v: AlertHaptic) => void;
  profile: PersonalProfile; setProfile: (profile: PersonalProfile) => void; maxDailyDose: number | null;
}) {
  const [units, setUnits] = useState<"metric" | "imperial">("metric");
  const [battery] = useState(81);

  const Toggle = ({ on, onToggle }: { on: boolean; onToggle: () => void }) => (
    <button
      onClick={onToggle}
      className="w-12 h-6.5 rounded-full relative transition-colors flex-shrink-0"
      style={{ background: on ? "#16a34a" : "#e2e8f0", height: 28, minWidth: 48 }}
    >
      <div
        className="absolute top-0.5 w-6 h-6 rounded-full shadow-sm transition-transform"
        style={{ background: "#fff", transform: on ? "translateX(22px)" : "translateX(2px)" }}
      />
    </button>
  );

  return (
    <div className="flex-1 overflow-y-auto pb-24 px-4 pt-4 space-y-4">
      <div>
        <p className="text-xs font-medium tracking-wide uppercase" style={{ color: "#94a3b8" }}>Wristband</p>
        <h2 className="font-display font-bold text-2xl" style={{ color: "#0f172a" }}>Device & Settings</h2>
      </div>

      {/* wristband card */}
      <div
        className="rounded-2xl p-4"
        style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
      >
        <p className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: "#94a3b8" }}>Connected Device</p>
        <div className="flex items-center gap-3">
          <div
            className="w-12 h-12 rounded-2xl flex items-center justify-center"
            style={{ background: btConnected ? "#dcfce7" : "#f1f5f9" }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill={btConnected ? "#16a34a" : "#94a3b8"}>
              <path d="M17.71 7.71L12 2h-1v7.59L6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 11 14.41V22h1l5.71-5.71-4.3-4.29 4.3-4.29zM13 5.83l1.88 1.88L13 9.59V5.83zm1.88 10.46L13 18.17v-3.76l1.88 1.88z" />
            </svg>
          </div>
          <div className="flex-1">
            <p className="font-semibold text-sm" style={{ color: "#0f172a" }}>AirBand Pro</p>
            <p className="text-xs" style={{ color: btConnected ? "#16a34a" : "#94a3b8" }}>
              {btConnected ? "Connected · Syncing every 5 min" : "Disconnected — tap to pair"}
            </p>
            {btConnected && (
              <div className="flex items-center gap-1.5 mt-1.5">
                <div className="flex gap-0.5">
                  {Array.from({ length: 5 }, (_, i) => (
                    <div
                      key={i}
                      className="rounded-sm"
                      style={{
                        width: 6, height: 10,
                        background: i < Math.round(battery / 20) ? "#16a34a" : "#e2e8f0",
                      }}
                    />
                  ))}
                </div>
                <span className="font-mono text-xs font-semibold" style={{ color: "#16a34a" }}>{battery}%</span>
              </div>
            )}
          </div>
          <Toggle on={btConnected} onToggle={() => setBt(!btConnected)} />
        </div>
      </div>

      {/* alert type */}
      <div
        className="rounded-2xl p-4"
        style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
      >
        <p className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: "#94a3b8" }}>Alert Type</p>
        <div className="grid grid-cols-3 gap-2">
          {([
            { id: "vibration" as AlertHaptic, label: "Vibration", icon: "📳" },
            { id: "led" as AlertHaptic, label: "LED Flash", icon: "💡" },
            { id: "both" as AlertHaptic, label: "Both", icon: "🔔" },
          ]).map(({ id, label, icon }) => (
            <button
              key={id}
              onClick={() => setHaptic(id)}
              className="py-3 rounded-xl text-center transition-all"
              style={{
                background: haptic === id ? "#eff6ff" : "#f8fafc",
                border: `1.5px solid ${haptic === id ? "#3b82f6" : "#e2e8f0"}`,
              }}
            >
              <span className="text-xl">{icon}</span>
              <p className="text-xs font-semibold mt-1.5" style={{ color: haptic === id ? "#1d4ed8" : "#64748b" }}>{label}</p>
            </button>
          ))}
        </div>
      </div>

      {/* personal info */}
      <div
        className="rounded-2xl p-4"
        style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
      >
        <p className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: "#94a3b8" }}>Personal Profile</p>
        <p className="text-xs mb-4" style={{ color: "#94a3b8" }}>Used to personalise safe exposure limits.</p>
        <form className="space-y-3" onSubmit={(event) => event.preventDefault()}>
          {[
            { label: "Age", key: "age" as const, value: profile.age, unit: "years", min: 1, max: 120, step: 1 },
            { label: "Daily outdoor hours", key: "outdoorHours" as const, value: profile.outdoorHours, unit: "hours", min: 0, max: 24, step: 0.5 },
          ].map(({ label, key, value, unit, min, max, step }) => (
            <div key={label} className="flex items-center justify-between">
              <label className="text-sm" style={{ color: "#475569" }}>{label}</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={min}
                  max={max}
                  step={step}
                  value={value}
                  onChange={(event) => setProfile({ ...profile, [key]: event.target.value })}
                  onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                  className="w-16 text-right rounded-xl px-3 py-2 text-sm font-semibold outline-none"
                  style={{ background: "#f8fafc", color: "#0f172a", border: "1.5px solid #e2e8f0" }}
                />
                <span className="text-xs" style={{ color: "#94a3b8" }}>{unit}</span>
              </div>
            </div>
          ))}
        </form>
        <div className="mt-4 rounded-xl p-3" style={{ background: "#f8fafc" }}>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-medium" style={{ color: "#64748b" }}>Estimated daily dose limit</p>
            <p className="font-display font-bold text-sm" style={{ color: "#0f172a" }}>
              {maxDailyDose !== null ? `${maxDailyDose.toFixed(1)} µg` : "Enter valid values"}
            </p>
          </div>
          <p className="text-xs mt-1" style={{ color: "#94a3b8" }}>
            Based on outdoor hours; estimated limit is reduced by 20% under age 18 or age 65 and over.
          </p>
        </div>
      </div>

      {/* units */}
      <div
        className="rounded-2xl p-4"
        style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold" style={{ color: "#0f172a" }}>Units</p>
            <p className="text-xs" style={{ color: "#94a3b8" }}>Concentration display units</p>
          </div>
          <div className="flex rounded-xl p-0.5" style={{ background: "#f1f5f9" }}>
            {(["metric", "imperial"] as const).map((u) => (
              <button
                key={u}
                onClick={() => setUnits(u)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
                style={{
                  background: units === u ? "#fff" : "transparent",
                  color: units === u ? "#0f172a" : "#64748b",
                  boxShadow: units === u ? "0 1px 3px rgba(0,0,0,.1)" : "none",
                }}
              >
                {u === "metric" ? "µg/m³" : "AQI"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* data sources */}
      <div
        className="rounded-2xl p-4"
        style={{ background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05)" }}
      >
        <p className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: "#94a3b8" }}>Data Sources</p>
        <div className="space-y-2.5">
          {[
            { label: "PM2.5 data", value: "OpenAQ / PurpleAir (nearest sensor)" },
            { label: "Update interval", value: "Every 5 minutes" },
            { label: "Heart rate sync", value: "BLE — AirBand Pro" },
            { label: "Location", value: "GPS (foreground permission)" },
          ].map(({ label, value }) => (
            <div key={label} className="flex justify-between gap-4">
              <span className="text-sm" style={{ color: "#94a3b8" }}>{label}</span>
              <span className="text-sm font-medium text-right" style={{ color: "#475569" }}>{value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Auth screens ──────────────────────────────────────────────────────────
function AuthScreen({ onAuth }: { onAuth: (name: string, email: string) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState("");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password.trim()) { setError("Please fill in all fields."); return; }
    if (mode === "signup" && !name.trim()) { setError("Please enter your name."); return; }
    if (password.length < 6) { setError("Password must be at least 6 characters."); return; }
    setError("");
    onAuth(mode === "signup" ? name.trim() : email.split("@")[0], email.trim());
  }

  return (
    <div className="min-h-screen flex justify-center" style={{ background: "#e2e8f0" }}>
      <div
        className="relative flex flex-col w-full overflow-hidden"
        style={{ maxWidth: 430, minHeight: "100vh", background: "#f1f5f9" }}
      >
        {/* branded header — teal gradient */}
        <div
          className="flex flex-col items-center justify-end pb-10"
          style={{
            background: "linear-gradient(160deg, #0e4f6b 0%, #0891b2 55%, #22d3ee 100%)",
            minHeight: 260,
            paddingTop: 64,
          }}
        >
          {/* shield logo */}
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center mb-4"
            style={{ background: "rgba(255,255,255,0.18)", backdropFilter: "blur(8px)", border: "1.5px solid rgba(255,255,255,0.3)" }}
          >
            <svg width="34" height="34" viewBox="0 0 24 24" fill="white">
              <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 4.18l5 2.23V11c0 3.49-2.33 6.79-5 7.93-2.67-1.14-5-4.44-5-7.93V7.41l5-2.23zM10.41 14L8 11.59 9.41 10.17 10.41 11.17 14.59 7 16 8.42 10.41 14z" />
            </svg>
          </div>
          <h1 className="font-display font-bold text-white" style={{ fontSize: "1.75rem", letterSpacing: "-0.02em" }}>
            AirGuard
          </h1>
          <p className="text-sm mt-1" style={{ color: "rgba(255,255,255,0.75)" }}>
            Breathe smarter. Live better.
          </p>
        </div>

        {/* form card — slides up over the gradient */}
        <div
          className="flex-1 -mt-6 rounded-t-3xl flex flex-col px-6 pt-8 pb-8"
          style={{ background: "#fff", boxShadow: "0 -4px 24px rgba(0,0,0,.08)" }}
        >
          {/* mode toggle */}
          <div
            className="flex rounded-2xl p-1 mb-8 self-center"
            style={{ background: "#f1f5f9", width: "100%" }}
          >
            {(["login", "signup"] as const).map((m) => (
              <button
                key={m}
                onClick={() => { setMode(m); setError(""); }}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all"
                style={{
                  background: mode === m ? "#fff" : "transparent",
                  color: mode === m ? "#0f172a" : "#94a3b8",
                  boxShadow: mode === m ? "0 1px 4px rgba(0,0,0,.1)" : "none",
                }}
              >
                {m === "login" ? "Sign In" : "Create Account"}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {mode === "signup" && (
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide block mb-1.5" style={{ color: "#64748b" }}>
                  Full Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jordan Lee"
                  className="w-full px-4 py-3 rounded-2xl text-sm outline-none transition-all"
                  style={{
                    background: "#f8fafc",
                    border: "1.5px solid #e2e8f0",
                    color: "#0f172a",
                    fontFamily: "Inter, sans-serif",
                  }}
                  onFocus={(e) => { e.target.style.borderColor = "#0891b2"; e.target.style.background = "#fff"; }}
                  onBlur={(e) => { e.target.style.borderColor = "#e2e8f0"; e.target.style.background = "#f8fafc"; }}
                />
              </div>
            )}

            <div>
              <label className="text-xs font-semibold uppercase tracking-wide block mb-1.5" style={{ color: "#64748b" }}>
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-4 py-3 rounded-2xl text-sm outline-none transition-all"
                style={{
                  background: "#f8fafc",
                  border: "1.5px solid #e2e8f0",
                  color: "#0f172a",
                  fontFamily: "Inter, sans-serif",
                }}
                onFocus={(e) => { e.target.style.borderColor = "#0891b2"; e.target.style.background = "#fff"; }}
                onBlur={(e) => { e.target.style.borderColor = "#e2e8f0"; e.target.style.background = "#f8fafc"; }}
              />
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wide block mb-1.5" style={{ color: "#64748b" }}>
                Password
              </label>
              <div className="relative">
                <input
                  type={showPass ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-4 py-3 rounded-2xl text-sm outline-none transition-all pr-12"
                  style={{
                    background: "#f8fafc",
                    border: "1.5px solid #e2e8f0",
                    color: "#0f172a",
                    fontFamily: "Inter, sans-serif",
                  }}
                  onFocus={(e) => { e.target.style.borderColor = "#0891b2"; e.target.style.background = "#fff"; }}
                  onBlur={(e) => { e.target.style.borderColor = "#e2e8f0"; e.target.style.background = "#f8fafc"; }}
                />
                <button
                  type="button"
                  onClick={() => setShowPass(!showPass)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1"
                  style={{ color: "#94a3b8" }}
                >
                  {showPass ? (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z" />
                    </svg>
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {error && (
              <p className="text-xs font-medium px-1" style={{ color: "#dc2626" }}>{error}</p>
            )}

            <button
              type="submit"
              className="w-full py-4 rounded-2xl font-semibold text-white text-sm mt-2 transition-opacity active:opacity-80"
              style={{ background: "linear-gradient(135deg, #0e7490, #0891b2)" }}
            >
              {mode === "login" ? "Sign In" : "Create Account"}
            </button>
          </form>

          {mode === "login" && (
            <div className="text-center mt-6">
              <p className="text-sm" style={{ color: "#94a3b8" }}>
                Don&apos;t have an account?{" "}
                <button
                  onClick={() => { setMode("signup"); setError(""); }}
                  className="font-semibold"
                  style={{ color: "#0891b2" }}
                >
                  Sign up
                </button>
              </p>
            </div>
          )}

          {mode === "signup" && (
            <div className="text-center mt-6">
              <p className="text-sm" style={{ color: "#94a3b8" }}>
                Already have an account?{" "}
                <button
                  onClick={() => { setMode("login"); setError(""); }}
                  className="font-semibold"
                  style={{ color: "#0891b2" }}
                >
                  Sign in
                </button>
              </p>
            </div>
          )}

          <p className="text-center text-xs mt-8" style={{ color: "#cbd5e1" }}>
            By continuing you agree to our Terms &amp; Privacy Policy
          </p>
        </div>
      </div>
    </div>
  );
}

// ── Nav bar ────────────────────────────────────────────────────────────────
const NAV: { id: Screen; label: string; path: string }[] = [
  { id: "dashboard", label: "Home", path: "M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z" },
  { id: "history", label: "History", path: "M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 3c1.93 0 3.5 1.57 3.5 3.5S13.93 13 12 13s-3.5-1.57-3.5-3.5S10.07 6 12 6zm7 13H5v-.23c0-.62.28-1.2.76-1.58C7.47 15.82 9.64 15 12 15s4.53.82 6.24 2.19c.48.38.76.97.76 1.58V19z" },
  { id: "alerts", label: "Alerts", path: "M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z" },
  { id: "health", label: "Health", path: "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" },
  { id: "device", label: "Device", path: "M17 1H7c-1.1 0-2 .9-2 2v2H3v2h2v2H3v2h2v2H3v2h2v2c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V3c0-1.1-.9-2-2-2zm0 18H7V5h10v14zm-5-1c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1 .45 1 1 1zm0-4c1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3 1.34 3 3 3z" },
];

// ── Root App ───────────────────────────────────────────────────────────────
export default function App() {
  const [userName, setUserName] = useState<string | null>(null);
  const [profile, setProfile] = useState<PersonalProfile>(loadPersonalProfile);
  const [screen, setScreen] = useState<Screen>("dashboard");
  const [pm25, setPm25] = useState(22.4);
  const [hr, setHr] = useState(74);
  const [cumDose, setCumDose] = useState(68.3);
  const [btConnected, setBt] = useState(true);
  const [sensitivity, setSensitivity] = useState<Sensitivity>("standard");
  const [haptic, setHaptic] = useState<AlertHaptic>("vibration");
  const tickRef = useRef(0);
  const maxDailyDose = calculateMaxDailyDose(profile);

  useEffect(() => {
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // Keep profile edits available in memory when browser storage is unavailable.
    }
  }, [profile]);

  useEffect(() => {
    if (!userName) return;

    const id = setInterval(() => {
      tickRef.current++;
      const newPm25 = Math.max(2, Math.min(140, pm25 + (Math.random() - 0.48) * 2.8));
      const newHr = Math.max(52, Math.min(148, hr + (Math.random() - 0.5) * 3));
      setPm25(+newPm25.toFixed(1));
      setHr(Math.round(newHr));
      const act = hrToActivity(newHr);
      setCumDose((d) => +(d + doseRate(newPm25, act) / 60).toFixed(2));
    }, 2500);
    return () => clearInterval(id);
  }, [userName, pm25, hr]);

  if (!userName) {
    return (
      <AuthScreen
        onAuth={(name, _email) => {
          setUserName(name);
          setScreen("dashboard");
        }}
      />
    );
  }

  const alertCount = ALERT_LOG.filter((a) => a.pm25 > SENSITIVITY_THRESHOLDS[sensitivity]).length;

  return (
    <div className="min-h-screen flex justify-center" style={{ background: "#e2e8f0" }}>
      <div
        className="relative flex flex-col w-full overflow-hidden"
        style={{ maxWidth: 430, minHeight: "100vh", background: "#f1f5f9" }}
      >
        {/* top status bar */}
        <div
          className="flex items-center justify-between px-4 py-3"
          style={{ background: "#fff", borderBottom: "1px solid #f1f5f9" }}
        >
          <span className="font-display font-bold text-base tracking-tight" style={{ color: "#0f172a" }}>
            AirGuard
          </span>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1">
              <div className="live-dot w-1.5 h-1.5 rounded-full" style={{ background: "#16a34a" }} />
              <span className="font-mono text-xs font-medium" style={{ color: "#16a34a" }}>LIVE</span>
            </div>
            <div
              className="font-mono text-xs font-semibold px-2 py-0.5 rounded-full"
              style={{ background: getAqi(pm25).bg, color: getAqi(pm25).color }}
            >
              {pm25.toFixed(1)} µg/m³
            </div>
          </div>
        </div>

        {/* screen */}
        <div className="flex-1 overflow-hidden flex flex-col">
          {screen === "dashboard" && (
            <Dashboard pm25={pm25} hr={hr} cumDose={cumDose} btConnected={btConnected} userName={userName ?? "there"} maxDailyDose={maxDailyDose ?? 0} />
          )}
          {screen === "history" && <HistoryScreen />}
          {screen === "alerts" && (
            <AlertsScreen sensitivity={sensitivity} setSensitivity={setSensitivity} />
          )}
          {screen === "health" && <HealthScreen />}
          {screen === "device" && (
            <DeviceScreen btConnected={btConnected} setBt={setBt} haptic={haptic} setHaptic={setHaptic} profile={profile} setProfile={setProfile} maxDailyDose={maxDailyDose} />
          )}
        </div>

        {/* bottom nav */}
        <div
          className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full flex justify-around items-center py-2 pb-5"
          style={{
            maxWidth: 430,
            background: "#fff",
            borderTop: "1px solid #f1f5f9",
            boxShadow: "0 -4px 20px rgba(0,0,0,.06)",
          }}
        >
          {NAV.map(({ id, label, path }) => {
            const active = screen === id;
            const showBadge = id === "alerts" && alertCount > 0;
            return (
              <button
                key={id}
                onClick={() => setScreen(id)}
                className="relative flex flex-col items-center gap-1 px-3 py-1 transition-all"
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill={active ? "#0f172a" : "#94a3b8"}>
                  <path d={path} />
                </svg>
                <span
                  className="text-xs font-medium"
                  style={{ color: active ? "#0f172a" : "#94a3b8" }}
                >
                  {label}
                </span>
                {active && (
                  <div
                    className="absolute -top-1 w-1 h-1 rounded-full"
                    style={{ background: "#0f172a" }}
                  />
                )}
                {showBadge && (
                  <div
                    className="absolute top-0 right-2 w-4 h-4 rounded-full flex items-center justify-center"
                    style={{ background: "#dc2626" }}
                  >
                    <span className="text-white font-bold" style={{ fontSize: 9 }}>{alertCount}</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
