# Servisna knjiga — Autoservis Arnel

Desktop aplikacija (Tauri 2 + React + TypeScript + SQLite) za vođenje klijenata, vozila, servisa, faktura, dugova i podsjetnika.

Dizajn i specifikacija: `~/Documents/dizajnovi/arnel/design_handoff_servisna_knjiga/` (`README.md` + `Servisna knjiga v3.dc.html`).

## Pokretanje

```bash
npm install
npm run tauri dev
```

U razvoju se prazna baza automatski puni primjer-podacima iz prototipa (`src/data/seed.ts`).
Baza na Macu: `~/Library/Application Support/ba.arnel.servisna-knjiga/knjiga.db` — obrišite je za svjež početak.

## Struktura

```
src/
  app/         Shell, Sidebar
  screens/     ekrani (Pregled, …)
  components/  Ikona, Tablica (BiH registarska), …
  data/        db.ts, upiti.ts (SQL), seed.ts, useUpit.ts, postavke.ts
  lib/         format.ts, search.ts, rokovi.ts
src-tauri/     Rust: shema baze (migracije) u src/lib.rs
```
