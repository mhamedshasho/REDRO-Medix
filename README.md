# REDRO Medix — Offline Foundation

Arabic-first, offline-first clinic management desktop application.

## Source package
Download `REDRO-Medix-Offline-Foundation-v2.zip` from this repository and extract it. The archive contains the complete initial source tree, including the React/Vite UI, Electron desktop shell, SQLite bridge, and README.

## Current scope
- Local-first patient records, appointments, and financial transactions.
- SQLite storage in Electron; IndexedDB fallback for browser development.
- Local JSON backup and restore.
- Arabic RTL responsive interface.

## Development
Requires Node.js 20+ and npm. Extract the source archive, then run:

```bash
npm install
npm run dev
```

For Electron development:

```bash
npm run electron:dev
```

Build a Windows installer with:

```bash
npm run dist
```

> Foundation stage only: not a production medical release. Patient document management, full roles/permissions, PDF reports, audit logging, backup encryption, and security/privacy review remain necessary. Do not store real patient data in this foundation build.

## Roadmap
1. Complete and validate offline workflows.
2. Add secure authentication and role-based access.
3. Add the connected edition with backend synchronization, keeping offline mode available.

Never embed privileged backend secrets in the Electron renderer or distributable.