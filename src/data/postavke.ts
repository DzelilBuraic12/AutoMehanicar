// Postavke aplikacije — tauri-plugin-store (postavke.json u AppData folderu aplikacije).
// README „Model podataka → Postavke“.
import { load, type Store } from "@tauri-apps/plugin-store";
import { osvjezi, useUpit } from "./useUpit";

export type Firma = {
  naziv: string;
  adresa: string;
  telefon: string;
  mjesto: string;
  id_broj: string;
  ziro: string;
};

export type VelicinaSlova = "normalna" | "veca" | "najveca";
export const ZOOM: Record<VelicinaSlova, number> = { normalna: 1, veca: 1.12, najveca: 1.25 };

export type Postavke = {
  firma: Firma;
  /** Koliko dana prije roka klijent ulazi u „Treba nazvati“ (0–90). */
  dana_prije: number;
  velicina_slova: VelicinaSlova;
  /** Sistemski naziv izabranog štampača; null = zadani u sistemu. */
  stampac: string | null;
  /** argon2 hash; null = lozinka još nije postavljena. */
  lozinka_hash: string | null;
  trazi_lozinku: boolean;
  zapamcen_racunar: boolean;
  /** argon2 hash koda za oporavak (uklanja zaboravljenu lozinku); null = nema koda. */
  kod_oporavka_hash: string | null;
  /** Folder za rezervne kopije; null = zadani (Windows: C:\\Servisna knjiga\\Kopije, Mac: Dokumenti/Servisna knjiga/Kopije). */
  folder_kopija: string | null;
  /** Drugi folder za kopije (USB stik); null = samo glavni folder. */
  folder_kopija_usb: string | null;
};

// ID broj i žiro račun iz prototipa su izmišljeni — u pravoj aplikaciji kreću prazni,
// da se na fakturu nikad ne odštampa tuđi/lažni račun. Upisuju se u Postavkama.
const PRIMJER = import.meta.env.DEV;

export const ZADANE_POSTAVKE: Postavke = {
  firma: {
    naziv: "Autoservis Arnel",
    adresa: "Mosevac b.b., 74250 Maglaj",
    telefon: "+387 61 063 942",
    mjesto: "Maglaj",
    id_broj: PRIMJER ? "4218123450007" : "",
    ziro: PRIMJER ? "1342 0110 0123 4567" : "",
  },
  dana_prije: 7,
  velicina_slova: "normalna",
  stampac: null,
  lozinka_hash: null,
  trazi_lozinku: true,
  zapamcen_racunar: false,
  kod_oporavka_hash: null,
  folder_kopija: null,
  folder_kopija_usb: null,
};

/** Postavke vezane za ovaj računar — ne preuzimaju se iz kopije (isto kao POSTAVKE_SAMO_OVDJE u Rustu). */
const SAMO_OVAJ_RACUNAR: (keyof Postavke)[] = ["folder_kopija", "folder_kopija_usb", "stampac", "zapamcen_racunar"];

/** Postavke iz rezervne kopije (npr. na novom računaru): podaci firme, lozinka, … */
export async function primijeniPostavkeIzKopije(iz: Record<string, unknown>) {
  const p: Partial<Postavke> = {};
  for (const k of Object.keys(ZADANE_POSTAVKE) as (keyof Postavke)[]) {
    if (k in iz && !SAMO_OVAJ_RACUNAR.includes(k)) (p as Record<string, unknown>)[k] = iz[k];
  }
  if (Object.keys(p).length) await sacuvajPostavke(p);
}

let store: Promise<Store> | null = null;
const otvori = () => (store ??= load("postavke.json", { autoSave: true, defaults: {} }));

export async function ucitajPostavke(): Promise<Postavke> {
  const s = await otvori();
  const p = { ...ZADANE_POSTAVKE };
  for (const k of Object.keys(ZADANE_POSTAVKE) as (keyof Postavke)[]) {
    const v = await s.get(k);
    if (v !== undefined && v !== null) (p as Record<string, unknown>)[k] = v;
  }
  p.firma = { ...ZADANE_POSTAVKE.firma, ...p.firma };
  return p;
}

export async function sacuvajPostavke(p: Partial<Postavke>) {
  const s = await otvori();
  for (const [k, v] of Object.entries(p)) await s.set(k, v);
  await s.save();
  osvjezi();
}

/** Postavke za ekrane; dok se ne učitaju, vraća zadane vrijednosti. */
export function usePostavke(): Postavke {
  return useUpit(ucitajPostavke).podaci ?? ZADANE_POSTAVKE;
}

/** Novi kod za oporavak: 8 slučajnih cifara, prikazuje se kao „1234-5678“. */
export function noviKodOporavka(): string {
  const b = crypto.getRandomValues(new Uint32Array(2));
  const c = (String(b[0] % 10000).padStart(4, "0") + String(b[1] % 10000).padStart(4, "0"));
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

/** Kod se poredi samo po ciframa („1234 5678“ = „1234-5678“). */
export const ciframaKoda = (kod: string) => kod.replace(/\D/g, "");

/** Da li pri pokretanju treba tražiti lozinku. */
export const trebaLozinka = (p: Postavke) => p.trazi_lozinku && !!p.lozinka_hash && !p.zapamcen_racunar;
