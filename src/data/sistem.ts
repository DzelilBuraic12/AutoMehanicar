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
