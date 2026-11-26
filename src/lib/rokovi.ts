// Rokovi podsjetnika — README „Poslovna pravila → Podsjetnik“.
// Rok je datum ili kilometraža; za km se datum procjenjuje po prosječnoj godišnjoj kilometraži vozila.
// Grupa: rok prošao → kasni; ≤ X dana → uskoro (na red); inače kasnije.

import { fmtDatum, fmtKm } from "./format";

export type Grupa = "kasni" | "uskoro" | "kasnije";

const DAN_MS = 86_400_000;

export function danaIzmedju(od: Date, doo: Date): number {
  const a = Date.UTC(od.getFullYear(), od.getMonth(), od.getDate());
  const b = Date.UTC(doo.getFullYear(), doo.getMonth(), doo.getDate());
  return Math.round((b - a) / DAN_MS);
}

export const izIso = (s: string) => new Date(s + "T00:00:00");

type UlazRoka = {
  rok_datum: string | null;
  rok_km: number | null;
  /** Zadnja poznata kilometraža vozila i datum kad je zabilježena. */
  km: number | null;
  km_datum: string | null;
  prosjek_km_god: number | null;
};

/** Datum roka: zadani datum, ili procjena po kilometraži. Uzima raniji ako postoje oba. */
export function procijeniRok(p: UlazRoka): { datum: Date | null; poKm: boolean } {
  const izDatuma = p.rok_datum ? izIso(p.rok_datum) : null;
  let izKm: Date | null = null;
  if (p.rok_km != null && p.km != null && p.km_datum && p.prosjek_km_god) {
    const dana = ((p.rok_km - p.km) / p.prosjek_km_god) * 365;
    izKm = new Date(izIso(p.km_datum).getTime() + dana * DAN_MS);
  }
  if (izDatuma && izKm) return izKm < izDatuma ? { datum: izKm, poKm: true } : { datum: izDatuma, poKm: false };
  if (izDatuma) return { datum: izDatuma, poKm: false };
  return { datum: izKm, poKm: !!izKm };
}

export function grupaRoka(dana: number | null, danaPrije: number): Grupa {
  if (dana === null) return "kasnije";
  if (dana < 0) return "kasni";
  return dana <= danaPrije ? "uskoro" : "kasnije";
}

/** Tekst roka kao u prototipu: „05.11.2026 · kasni 20 dana“ ili „≈ 240.000 km · po procjeni oko 07.12.“ */
export function opisRoka(p: UlazRoka, danas: Date): string {
  const { datum, poKm } = procijeniRok(p);
  if (!datum) return p.rok_km != null ? `≈ ${fmtKm(p.rok_km)} km` : "bez roka";
  const dana = danaIzmedju(danas, datum);
  if (poKm && p.rok_km != null) {
    const kad = dana < 0 ? "po procjeni prešao oko" : "po procjeni oko";
    return `≈ ${fmtKm(p.rok_km)} km · ${kad} ${fmtDatum(datum).slice(0, 6)}`;
  }
  const rel =
    dana < 0 ? `kasni ${-dana} ${dana === -1 ? "dan" : "dana"}`
    : dana === 0 ? "danas"
    : dana === 1 ? "sutra"
    : `za ${dana} dana`;
  return `${fmtDatum(datum)} · ${rel}`;
}
