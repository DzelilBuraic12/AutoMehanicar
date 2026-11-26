// Formati iz README „Poslovna pravila“: novac 1.234,56 · km 188.950 · datum DD.MM.YYYY

const novac = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cijeli = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });

/** 1234.5 → "1.234,50" */
export const fmtKM = (iznos: number) => novac.format(iznos);

/** 188950 → "188.950" */
export const fmtKm = (km: number) => cijeli.format(km);

/** "2026-11-26" ili Date → "26.11.2026" */
export function fmtDatum(d: string | Date): string {
  const dt = typeof d === "string" ? new Date(d + (d.length === 10 ? "T00:00:00" : "")) : d;
  const dd = String(dt.getDate()).padStart(2, "0");
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${dt.getFullYear()}`;
}

const DANI = ["Nedjelja", "Ponedjeljak", "Utorak", "Srijeda", "Četvrtak", "Petak", "Subota"];
const MJESECI = ["januar", "februar", "mart", "april", "maj", "juni", "juli", "august", "septembar", "oktobar", "novembar", "decembar"];

/** Date → "Srijeda, 25. novembar 2026." */
export const fmtDugiDatum = (dt: Date) =>
  `${DANI[dt.getDay()]}, ${dt.getDate()}. ${MJESECI[dt.getMonth()]} ${dt.getFullYear()}.`;

/** Date → "novembar 2026." */
export const fmtMjesec = (dt: Date) => `${MJESECI[dt.getMonth()]} ${dt.getFullYear()}.`;

/** Broj faktura iz baze → "112/2026" */
export const fmtBrojFakture = (broj: number, godina: number) => `${String(broj).padStart(3, "0")}/${godina}`;

/** Date → "2026-11-26" (format za bazu) */
export function isoDatum(dt: Date = new Date()): string {
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${dt.getFullYear()}-${mm}-${dd}`;
}
