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
export const zadaniFolderKopija = () => invoke<string>("zadani_folder_kopija");
export const napraviKopiju = (vrsta: "pokretanje" | "rucna") => invoke<Kopija>("napravi_kopiju", { vrsta });
export const listaKopija = () => invoke<Kopija[]>("lista_kopija");
export const vratiKopiju = (putanja: string) => invoke<void>("vrati_kopiju", { putanja });

export const OPIS_KOPIJE: Record<string, string> = {
  pokretanje: "automatska, pri pokretanju",
  zatvaranje: "automatska, pri zatvaranju",
  rucna: "ručna",
  "prije-vracanja": "automatska, prije vraćanja kopije",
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
