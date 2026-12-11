# SmartDrop Admin Dashboard

The admin dashboard is a React and TypeScript web client for managing the SmartDrop delivery network. It uses the Django REST API as its data source.

## Features

- JWT sign-in and protected admin routes
- Dashboard summary, orders, products, categories, locker stations, devices, users, notifications, and audit activity
- Courier availability and order assignment workflows
- English and Arabic interface localization
- Browser-only 3D SmartDrop Digital Twin with interactive doors, component assemblies, wiring, virtual GPIO monitoring, and Django QR workflow integration
- Periodic refresh of operational data while the dashboard tab is visible

## Local development

```powershell
npm install
npm run dev
```

Vite serves the app at `http://localhost:5173` by default. The API defaults to `http://127.0.0.1:8000`. To override it, create `.env.local`:

```env
VITE_API_BASE_URL=http://127.0.0.1:8000
```

## Browser Digital Twin

Open `/digital-twin` after signing in as an administrator. The page is entirely browser-based and does not use Wokwi, a serial bridge, or a physical ESP32 connection. It uses Three.js through React Three Fiber. The shared Rust locker state core can be compiled to WASM with `../../scripts/build-locker-wasm.ps1` (Windows) or `../../scripts/build-locker-wasm.sh` (POSIX). Without the generated WASM artifact the page uses its matching TypeScript adapter.

See [`../../docs/digital-twin-browser.md`](../../docs/digital-twin-browser.md) for hardware profile, WASM build, API boundaries and simulation limitations.

## Build

```powershell
npm run typecheck
npm run build
npm run preview
```

The production bundle is generated in `dist/`. For deployment, set `VITE_API_BASE_URL` to the public HTTPS address of the backend before building.

See the repository [README](../../README.md) for the complete project architecture and setup.
