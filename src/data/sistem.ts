// Pozivi Rust komandi iz src-tauri/src/sistem.rs: lozinka, štampači, rezervne kopije.
import { invoke } from "@tauri-apps/api/core";

export const hashLozinke = (lozinka: string) => invoke<string>("hash_lozinke", { lozinka });
export const provjeriLozinku = (lozinka: string, hash: string) => invoke<boolean>("provjeri_lozinku", { lozinka, hash });

export type Stampac = {
  naziv: string;
  sistemski_naziv: string;
  zadani: boolean;
  stanje: "spreman" | "offline" | "pauziran" | "stampa" | "nepoznato";
};
export const listaStampaca = () => invoke<Stampac[]>("lista_stampaca");

export type Kopija = { putanja: string; vrijeme: string; vrsta: string };
/** usb: null = drugi folder nije podešen; false = USB nije priključen (kopija samo na računaru). */
export type NapravljenaKopija = Kopija & { usb: boolean | null };
export type ListaKopija = { glavne: Kopija[]; usb: Kopija[] | null; usb_dostupan: boolean };

export const zadaniFolderKopija = () => invoke<string>("zadani_folder_kopija");
export const listaKopija = () => invoke<ListaKopija>("lista_kopija");
/** Vraća podatke iz kopije; rezultat su Postavke iz kopije (null = starija kopija bez njih). */
export const vratiKopiju = (putanja: string) => invoke<Record<string, unknown> | null>("vrati_kopiju", { putanja });

// ── Automatske kopije ──
// Pri pokretanju, pri zatvaranju (Rust) i nakon izmjena: najviše jednom u RAZMAK minuta,
// a izmjena unutar tog vremena dobije kopiju čim razmak istekne (ništa se ne preskače).
const RAZMAK_MS = 5 * 60_000;
let zadnjaKopija = 0;
let zakazana: ReturnType<typeof setTimeout> | null = null;
let zakazanoZa = 0;

export async function napraviKopiju(vrsta: "pokretanje" | "rucna" | "promjena") {
  zadnjaKopija = Date.now();
  if (zakazana) clearTimeout(zakazana); // ova kopija već sadrži sve izmjene
  zakazana = null;
  return invoke<NapravljenaKopija>("napravi_kopiju", { vrsta });
}

/** Poziva se nakon svake izmjene (osvjezi). */
export function kopijaNakonPromjene() {
  if (!zadnjaKopija) return; // prije prve kopije (pri pokretanju) nema čega
  const razmak = (globalThis as { __RAZMAK_KOPIJE_MS?: number }).__RAZMAK_KOPIJE_MS ?? RAZMAK_MS;
  const kada = Math.max(Date.now() + 3000, zadnjaKopija + razmak);
  if (zakazana && zakazanoZa <= kada) return; // već zakazana, i to ranije
  if (zakazana) clearTimeout(zakazana);
  zakazanoZa = kada;
  zakazana = setTimeout(() => {
    zakazana = null;
    napraviKopiju("promjena").catch((e) => console.error("Kopija nakon izmjene:", e));
  }, kada - Date.now());
}

export const OPIS_KOPIJE: Record<string, string> = {
  pokretanje: "automatska, pri pokretanju",
  zatvaranje: "automatska, pri zatvaranju",
  promjena: "automatska, nakon izmjena",
  rucna: "ručna",
  "prije-vracanja": "automatska, prije vraćanja kopije",
  "prije-azuriranja": "automatska, prije nove verzije aplikacije",
};

// ── Štampa (src-tauri/src/stampa.rs) ──
export type IshodStampe = { nacin: "direktno" | "dijalog" } | { greska: string };

/**
 * Štampa trenutnu stranicu (samo A4 list) na izabrani štampač, bez prozora za štampu.
 * Gdje direktna štampa ne postoji (macOS), otvara sistemski prozor za štampu.
 */
export async function stampajStranicu(stampac: string | null): Promise<IshodStampe> {
  try {
    await invoke("stampaj", { stampac });
    return { nacin: "direktno" };
  } catch (e) {
    if (String(e) === "NEPODRZANO") {
      window.print();
      return { nacin: "dijalog" };
    }
    if (String(e) === "STAMPAC_NEDOSTUPAN")
      return { greska: `Štampač ${stampac ? `„${stampac}“ ` : ""}nije dostupan. Uključite ga ili izaberite drugi u Postavkama → Štampač.` };
    return { greska: String(e) };
  }
}

/** Snima trenutnu stranicu kao PDF u Dokumenti/Fakture. Vraća putanju, ili null ako je otvoren prozor za štampu. */
export async function sacuvajPdf(naziv: string): Promise<string | null> {
  try {
    return await invoke<string>("sacuvaj_pdf", { naziv });
  } catch (e) {
    if (String(e) === "NEPODRZANO") {
      window.print();
      return null;
    }
    throw e;
  }
}
