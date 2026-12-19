# FLOOD NIGHT: WHO GETS HELP FIRST?

An academic flood emergency decision-support prototype powered by Google Gemini AI. Designed for midnight flood scenarios where rapid, repeated, late, incomplete, and contradictory reports arrive across multiple channels while rescue boats and teams are strictly limited.

> **Academic Prototype Disclaimer:** All neighbourhoods, coordinates, incident reports, and rescue resources in this application are synthetic demonstration data. This system is **not** connected to real emergency services and never executes automatic rescue dispatch.

---

## Project Overview

At midnight, floods impact multiple neighbourhoods simultaneously. Reports stream in from WhatsApp messages, phone calls, field volunteers, and emergency control rooms—often containing duplicate incident descriptions, missing GPS coordinates, outdated timestamps, or conflicting severity claims.

**FLOOD NIGHT: WHO GETS HELP FIRST?** assists emergency command officers by combining server-side Google Gemini AI structured extraction with deterministic backend rules for duplicate clustering, reliability scoring, contradiction detection, priority ranking, fair resource allocation, and mandatory human-in-the-loop officer approvals.

---

## Objectives

1. Convert unstructured flood messages into validated structured JSON without inventing missing facts or coordinates.
2. Group duplicate reports into common incident clusters while preserving all original report IDs and channels.
3. Score report reliability transparently (0–100) using source verification, location completeness, corroboration, freshness, and consistency.
4. Quarantine missing-location and contradictory reports into dedicated officer verification queues rather than guessing map positions.
5. Distribute limited boats and rescue teams fairly across multiple high-priority areas instead of exhausting resources on one location.
6. Require explicit officer approval or rejection for every suggested rescue action.

---

## Key Features

- **Multi-Channel Report Collection & Dynamic Simulation:** Supports WhatsApp, Phone Calls, Volunteers, and Emergency Control Room logs, plus manual submission and live simulated incoming reports.
- **Google Gemini AI Integration (`@google/genai`):**
  - Extracts structured JSON (location, affected people, severity, emergency status, missing info, verification steps) from unstructured messages.
  - Summarizes multiple reports per neighbourhood and flags contradictions.
  - Generates concise situation briefs for the command officer with graceful fallback handling if the API key is unavailable.
- **Duplicate Report Detection:** Links reports describing the same incident by area/coordinate proximity, message token overlap, and time window while preserving every source ID.
- **Transparent Reliability Scoring (0–100):** Rule-based scoring with explicit point-by-point reasons (clearly presented as a heuristic index, not a scientific probability).
- **Missing, Late & Contradictory Information Handling:** Separate verification queue for unlocated reports, report age/lateness indicators, and side-by-side conflicting report resolution.
- **Interactive Flood Map (Leaflet + OpenStreetMap):** Severity-coded markers (Red = High, Orange = Medium, Yellow = Low), verification alert rings, interactive popups, and a separate list for unmapped reports.
- **Priority & Fair Resource Allocation:** Transparent priority calculation (keeping unverified high-risk reports visible) and multi-pass fair allocation across 3 Boats and 2 Rescue Teams with shortage reporting and double-allocation prevention.
- **Mandatory Officer Approval System:** Every recommended allocation remains `Pending approval` until an officer clicks **Approve Allocation** or **Reject**, logging timestamps and officer notes in an audit history.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Map & Charts:** Leaflet + OpenStreetMap, Recharts
- **Backend:** Node.js, Express, TypeScript (`tsx`)
- **AI Integration:** Google Gemini API (`@google/genai` Interactions API using `gemini-4-hydrogen` on the server)
- **Data Storage:** Lightweight persistent JSON state (`server/data/flood-state.json`)
- **Version Control:** Git & GitHub (feature-branch and pull-request workflow)

---

## Installation Instructions

1. **Clone the repository:**
   ```bash
   git clone <your-github-repo-url>
   cd flood-night
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables:**
   Copy `.env.example` to `.env` and set your Gemini API key securely on the server:
   ```env
   GEMINI_API_KEY="your_google_ai_studio_api_key"
   ```
   *(Never expose `GEMINI_API_KEY` in frontend code.)*

---

## Execution Instructions

- **Development Mode (Express API + Vite middleware on port 3000):**
  ```bash
  npm run dev
  ```
- **Type Check & Production Build:**
  ```bash
  npm run lint
  npm run build
  ```
- **Production Mode:**
  ```bash
  NODE_ENV=production npm start
  ```

---

## Project Folder Structure

```text
├── server.ts                              # Express API server + Vite middleware
├── server/
│   ├── types.ts                           # Shared backend domain types
│   ├── data/
│   │   └── store.ts                       # Synthetic midnight dataset & JSON persistence
│   └── services/
│       ├── geminiService.ts               # Swarna: Gemini AI extraction & briefing
│       ├── reportProcessor.ts             # Swarna: Duplicate, missing/late & reliability engine
│       ├── contradictionDetector.ts       # Hasini: Contradiction comparison & detection
│       ├── priorityAndAllocation.ts       # Hasini: Priority scoring & fair resource allocation
│       └── approvalManager.ts             # Hasini: Officer approval & audit log manager
├── src/
│   ├── App.tsx                            # Sreeja: Main dark-navy command dashboard & navigation
│   ├── types.ts                           # Frontend TypeScript interfaces
│   ├── services/api.ts                    # Typed REST API client
│   └── components/
│       ├── FloodMap.tsx                   # Sreeja: Leaflet + OSM interactive flood map
│       ├── FloodCharts.tsx                # Sreeja: Recharts severity & reliability charts
│       ├── IncomingReportsView.tsx        # Sreeja: Manual submission, AI inspector & duplicate view
│       ├── VerificationView.tsx           # Verification queue & side-by-side contradictions
│       ├── ResourceAllocationView.tsx     # Resource pool, shortages & allocation table
│       └── OfficerApprovalsView.tsx       # Officer approval cards & decision audit log
├── .env.example
├── package.json
└── README.md
```

---

## Team Member Responsibilities

- **SWARNA:**
  - Google Gemini API integration (`server/services/geminiService.ts`)
  - Unstructured flood report processing and JSON validation
  - Duplicate report clustering (`server/services/reportProcessor.ts`)
  - Transparent rule-based reliability scoring (0–100)
  - Missing and late information detection
- **SREEJA:**
  - Frontend architecture and dark navy/blue emergency command UI (`src/App.tsx`)
  - Main dashboard KPI cards and layout
  - Interactive Leaflet + OpenStreetMap flood map (`src/components/FloodMap.tsx`)
  - Recharts severity and reliability visualizations (`src/components/FloodCharts.tsx`)
  - Incoming report form and cluster visualization (`src/components/IncomingReportsView.tsx`)
- **HASINI:**
  - Emergency priority calculation (`server/services/priorityAndAllocation.ts`)
  - Deterministic fair resource allocation algorithm and shortage tracking
  - Contradiction detection and side-by-side management (`server/services/contradictionDetector.ts`, `src/components/VerificationView.tsx`)
  - Officer approval workflow and audit history (`server/services/approvalManager.ts`, `src/components/OfficerApprovalsView.tsx`)
  - End-to-end integration and testing
