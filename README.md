# AirGuard

AirGuard (BKK) is a mobile-first web app for tracking personal exposure to fine particulate matter (PM2.5). It is designed around a companion wristband, the AirBand Pro, and estimates how much PM2.5 you have inhaled by combining air quality with your heart rate and activity level.

> **Status: front-end prototype.** All readings, history and alerts are simulated or hard-coded. There is no backend, real authentication, Bluetooth connection or live air quality feed yet. The app is not a medical device, so don't use it for health decisions.

## Features

| Screen | What it shows |
| --- | --- |
| **Sign in / Create account** | Demo form with basic validation |
| **Home** | Current PM2.5, a recommendation, inhaled dose against your daily limit, heart rate, activity and an hourly chart |
| **History** | 24-hour and 7-day PM2.5 charts, with an hourly breakdown for each day |
| **Alerts** | Alert sensitivity (conservative, standard or relaxed) and an alert log |
| **Health** | How PM2.5 affects the body, the color scale, WHO and EPA guidelines, and an FAQ |
| **Device** | Wristband status, alert type, personal profile and units |

## Getting started

You need Node.js 22 and pnpm 10. Both versions are pinned in [`.mise.toml`](.mise.toml), so if you use [mise](https://mise.jdx.dev/), `mise install` sets them up.

```bash
pnpm install
pnpm dev
```

Open <http://localhost:8443>. To sign in, enter any email address and a password of at least 6 characters.

The dev server fails to start if its port is taken. To use another one, run `PORT=3000 pnpm dev`.

### Scripts

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start the dev server with hot reload |
| `pnpm build` | Build for production into `dist/` |
| `pnpm preview` | Serve the production build locally |
| `pnpm format` | Format the code with oxfmt |

### Environment variables

All are optional.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8443` | Port for the dev and preview servers |
| `FIGMA_DEV_SERVER_HOST` | `0.0.0.0` | Host the servers bind to; the default is reachable from your local network |
| `FIGMA_PUBLIC_URL` | none | Base URL for built assets |

## How exposure is estimated

```text
dose rate (µg/min) = PM2.5 (µg/m³) × breathing rate (L/min) × 0.001 × 0.70
```

The `0.001` converts litres to cubic metres, and `0.70` is the assumed fraction of particles deposited in the lungs. Breathing rate is inferred from heart rate:

| Activity | Heart rate (BPM) | Breathing rate (L/min) |
| --- | --- | --- |
| Resting | 50–70 | 7.5 |
| Light | 71–100 | 15 |
| Moderate | 101–140 | 30 |
| Intense | 141–190 | 50 |

The daily limit starts from 252 µg and is scaled by `outdoor hours / 24`. It is reduced by 20% for people under 18 or aged 65 and over.

## What is simulated

- **Live readings:** PM2.5 and heart rate change randomly every 2.5 seconds.
- **History, alerts and location:** these are fixed sample data in `src/App.tsx`.
- **Sign-in:** credentials are not checked, sent or stored, and refreshing the page signs you out.
- **Wristband:** the connection toggle, battery level and alert type only affect the interface.
- **Units:** the µg/m³ and AQI switch does not convert values yet.
- **Data sources:** the OpenAQ, PurpleAir, GPS and Bluetooth entries on the Device screen describe intended integrations.

Only the personal profile (age and daily outdoor hours) is saved, in the browser's `localStorage`.

## Project structure

```text
src/
  App.tsx        All screens, sample data and exposure calculations
  main.tsx       React entry point
  index.css      Tailwind import, fonts and global styles
index.html       HTML shell
vite.config.ts   Vite, Tailwind and Figma Make configuration
.figma/make/     Figma Make scripts and site settings
```

Built with React 19, TypeScript, Vite 8, Tailwind CSS 4 and Recharts. The project runs inside [Figma Make](https://www.figma.com/make/); see [AGENTS.md](AGENTS.md) for its conventions.
