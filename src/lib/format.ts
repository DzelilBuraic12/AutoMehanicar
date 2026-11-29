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

/**
 * Broj koji je korisnik upisao → number. Prihvata „1.234,56“, „4,5“ i „4.5“.
 * Ako ima zarez, tačke su hiljade; ako nema, jedna tačka sa 1–2 cifre iza je decimalna.
 */
export function parseBroj(s: string): number {
  let t = s.trim().replace(/\s/g, "");
  if (!t) return 0;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (!/^\d*\.\d{1,2}$/.test(t)) t = t.replace(/\./g, "");
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : 0;
}

/** Broj za polje za unos: 4.5 → "4,5", 14 → "14,00" (sa decimale=2) */
export function zaPolje(n: number, decimale?: number): string {
  return decimale === undefined ? String(n).replace(".", ",") : n.toFixed(decimale).replace(".", ",");
}

const DANI = ["Nedjelja", "Ponedjeljak", "Utorak", "Srijeda", "Četvrtak", "Petak", "Subota"];
const mjeseci = ["januar", "februar", "mart", "april", "maj", "juni", "juli", "august", "septembar", "oktobar", "novembar", "decembar"];

/** Date → "Srijeda, 25. novembar 2026." */
export const fmtDugiDatum = (dt: Date) =>
  `${DANI[dt.getDay()]}, ${dt.getDate()}. ${mjeseci[dt.getMonth()]} ${dt.getFullYear()}.`;

/** Date → "novembar 2026." */
export const fmtMjesec = (dt: Date) => `${mjeseci[dt.getMonth()]} ${dt.getFullYear()}.`;

/** Broj faktura iz baze → "112/2026" */
export const fmtBrojFakture = (broj: number, godina: number) => `${String(broj).padStart(3, "0")}/${godina}`;

/** Date → "2026-11-26" (format za bazu) */
export function isoDatum(dt: Date = new Date()): string {
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${dt.getFullYear()}-${mm}-${dd}`;
}

/** "2026-11-26" + 12 mjeseci → "2027-11-26" */
export function dodajDane(iso: string, dana: number): string {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + dana);
  return isoDatum(d);
}

export function dodajMjesece(iso: string, mjeseci: number): string {
  const d = new Date(iso + "T00:00:00");
  d.setMonth(d.getMonth() + mjeseci);
  return isoDatum(d);
}

/** Bosanska množina: mnozina(1,"vozilo","vozila","vozila"), 2–4 → drugi oblik, inače treći (11–14 → treći). */
export function mnozina(n: number, jedan: string, dvaDoCetiri: string, pet: string): string {
  const d = n % 10, s = n % 100;
  if (d === 1 && s !== 11) return jedan;
  if (d >= 2 && d <= 4 && (s < 12 || s > 14)) return dvaDoCetiri;
  return pet;
}

/** "2026-12-15" → "Utorak, 15. decembar" (bez godine ako je tekuća) */
/** Nazivi mjeseci velikim početnim slovom (naslovi, tabele). */
export const MJESECI = ["Januar", "Februar", "Mart", "April", "Maj", "Juni", "Juli", "August", "Septembar", "Oktobar", "Novembar", "Decembar"];

/** "2027-01" → "Januar 2027" */
export const fmtMjesecGodina = (m: string) => `${MJESECI[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

export function fmtDan(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  const s = fmtDugiDatum(d);
  return d.getFullYear() === new Date().getFullYear() ? s.replace(/ \d{4}\.$/, "") : s;
}

/** Datum za n dana od danas, ISO */
export function zaDana(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return isoDatum(d);
}
