// Vraćanje podataka iz rezervne kopije (Postavke → Rezervna kopija, i Pregled na praznoj bazi).
import { primijeniPostavkeIzKopije, ucitajPostavke } from "./postavke";
import { vratiKopiju } from "./sistem";
import { zamrzniPodatkeNaFakturama } from "./upiti";
import { osvjezi } from "./useUpit";

/** Vrati podatke (i Postavke, ako su u kopiji). Vraća true ako su vraćene i Postavke. */
export async function vratiPodatkeIzKopije(putanja: string): Promise<boolean> {
  const postavke = await vratiKopiju(putanja);
  if (postavke) await primijeniPostavkeIzKopije(postavke);
  // Starija kopija možda nema zapamćene podatke na fakturama.
  await zamrzniPodatkeNaFakturama((await ucitajPostavke()).firma);
  osvjezi();
  return !!postavke;
}
