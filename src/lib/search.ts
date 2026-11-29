// Pretraga neosjetljiva na velika/mala slova i dijakritike (č ć š ž đ);
// registracija bez crtica i razmaka; telefon po ciframa.

export function normalizuj(s: string): string {
  return s
    .toLowerCase()
    .replace(/đ/g, "dj")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/** "A12-K-345" → "a12k345" */
export const normalizujRegistraciju = (s: string) => normalizuj(s).replace(/[\s-]/g, "");

/** "+387 61 063-942" → "38761063942" */
export const samoCifre = (s: string) => s.replace(/\D/g, "");

/** Da li vozilo odgovara pretrazi: registracija (bez crtica/razmaka), model ili ime vlasnika. */
export function odgovaraVozilu(v: { registracija: string; model: string; ime: string }, upit: string): boolean {
  const q = normalizuj(upit.trim());
  if (!q) return true;
  const qReg = q.replace(/[\s-]/g, "");
  return (
    (qReg.length > 0 && normalizujRegistraciju(v.registracija).includes(qReg)) ||
    normalizuj(v.model).includes(q) ||
    normalizuj(v.ime).includes(q)
  );
}

type ZaPretraguServisa = {
  ime: string;
  f_kupac?: string | null;
  registracija: string;
  model: string;
  opis: string;
  datum: string;
  f_broj: number | null;
  f_godina: number | null;
};

/** Tekst po kojem se traži servis/faktura (izračuna se jednom po redu, ne za svako slovo). */
export const kljucServisa = (x: ZaPretraguServisa) =>
  [x.ime, x.f_kupac ?? "", x.model, x.opis].map(normalizuj).join("|") +
  `|${normalizujRegistraciju(x.registracija)}|${x.datum.split("-").reverse().join(".")}`;

/**
 * Pretraga historije: broj fakture („113“, „113/2026“, „7/26“), ime (i kupac zapamćen na fakturi),
 * registracija (bez crtica), model, opis ili datum („15.03.2026“).
 */
export function odgovaraServisu(x: ZaPretraguServisa, kljuc: string, upit: string): boolean {
  const q = upit.trim();
  if (!q) return true;
  const broj = q.match(/^(\d{1,4})\s*\/\s*(\d{2}|\d{4})$/);
  if (broj) {
    const g = broj[2].length === 2 ? 2000 + Number(broj[2]) : Number(broj[2]);
    return x.f_broj === Number(broj[1]) && x.f_godina === g;
  }
  if (/^\d{1,4}$/.test(q) && x.f_broj === Number(q)) return true;
  const qn = normalizuj(q);
  const qReg = qn.replace(/[\s-]/g, "");
  return kljuc.includes(qn) || (qReg.length > 0 && kljuc.includes(qReg));
}
