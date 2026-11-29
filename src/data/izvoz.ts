// Izvještaj za knjigovođu (src-tauri/src/izvoz.rs): isti podaci za Excel i za PDF/štampu.
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";

export type MjesecIzvjestaja = {
  mjesec: number;
  servisa: number;
  rad: number;
  dijelovi: number;
  promet: number;
  fakturisano: number;
  nenaplaceno: number;
};

export type FakturaIzvjestaja = {
  broj: number;
  godina: number;
  datum: string;
  datum_usluge: string;
  kupac: string;
  adresa: string;
  registracija: string;
  model: string;
  nacin: string;
  status: "placena" | "neplacena" | "djelimicno" | "stornirana";
  iznos: number;
  placeno: number;
  ostatak: number;
};

export type UplataIzvjestaja = {
  datum: string;
  iznos: number;
  kupac: string;
  registracija: string;
  faktura: string | null;
  opis: string;
};

export type Izvjestaj = {
  godina: number;
  mjeseci: MjesecIzvjestaja[];
  fakture: FakturaIzvjestaja[];
  uplate: UplataIzvjestaja[];
};

export const izvjestajGodine = (godina: number) => invoke<Izvjestaj>("izvjestaj_godine", { godina });

/** Excel za knjigovođu: prozor „Sačuvaj kao“, pa fajl. Vraća putanju, ili null ako je odustao. */
export async function sacuvajExcel(godina: number, firma: string): Promise<string | null> {
  const putanja = await save({
    title: `Excel za knjigovođu — ${godina}.`,
    defaultPath: `Knjigovođa ${godina} - ${firma.replace(/[\\/:*?"<>|]/g, "-")}.xlsx`,
    filters: [{ name: "Excel", extensions: ["xlsx"] }],
  });
  if (!putanja) return null;
  return invoke<string>("izvoz_excel", { godina, firma, putanja });
}
