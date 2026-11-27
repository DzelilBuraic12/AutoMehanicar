// Postavke aplikacije — tauri-plugin-store (postavke.json u AppData folderu aplikacije).
// README „Model podataka → Postavke“: firma, dana_prije, velicina_slova, …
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

export type Postavke = {
  firma: Firma;
  /** Koliko dana prije roka klijent ulazi u „Treba nazvati“ (0–90). */
  dana_prije: number;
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
};

let store: Promise<Store> | null = null;
const otvori = () => (store ??= load("postavke.json", { autoSave: true, defaults: {} }));

export async function ucitajPostavke(): Promise<Postavke> {
  const s = await otvori();
  const firma = (await s.get<Partial<Firma>>("firma")) ?? {};
  const danaPrije = await s.get<number>("dana_prije");
  return {
    firma: { ...ZADANE_POSTAVKE.firma, ...firma },
    dana_prije: typeof danaPrije === "number" ? danaPrije : ZADANE_POSTAVKE.dana_prije,
  };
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
