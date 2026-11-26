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
