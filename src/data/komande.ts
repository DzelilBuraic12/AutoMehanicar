// Pozivi Rust komandi (src-tauri/src/komande.rs) — izmjene više tabela u jednoj transakciji.
import { invoke } from "@tauri-apps/api/core";

export type NacinPlacanja = "gotovina" | "ziralno" | "djelimicno" | "kasnije";

export type NoviKlijent = {
  ime: string;
  telefon: string;
  adresa: string;
  vozilo: { registracija: string; model: string; godiste: number | null; sasija: string } | null;
};

export const dodajKlijenta = (k: NoviKlijent) =>
  invoke<{ klijent_id: number; vozilo_id: number | null }>("dodaj_klijenta", { k });

export type NoviServis = {
  vozilo_id: number;
  datum: string;
  km: number | null;
  opis: string;
  nacin: NacinPlacanja;
  placeno_sada: number;
  /** cijena = cijena cijele stavke (količina je samo informacija, ne množi). */
  stavke: { stavka_id: number | null; opis: string; vrsta: "rad" | "dio"; kolicina: number; jm: string; cijena: number }[];
  podsjetnici: { razlog: string; rok_datum: string | null; rok_km: number | null }[];
  razlozi: string[];
  napravi_fakturu: boolean;
  /** Današnji datum: faktura se izdaje danas; servis ne smije biti u budućnosti. */
  danas: string;
  /** Podaci firme (JSON) koji se pamte na fakturi. */
  firma: string | null;
  /** Napomena ispod iznosa na fakturi. */
  napomena?: string | null;
};

export const sacuvajServis = (s: NoviServis) =>
  invoke<{ servis_id: number; faktura_id: number | null; broj_fakture: string | null; ostaje_dug: boolean }>(
    "sacuvaj_servis",
    { s },
  );

export const oznaciPlacenu = (fakturaId: number, datum: string) =>
  invoke<void>("oznaci_placenu", { fakturaId, datum });

export const stornirajFakturu = (fakturaId: number) => invoke<void>("storniraj_fakturu", { fakturaId });

export const obrisiKlijenta = (klijentId: number) => invoke<void>("obrisi_klijenta", { klijentId });

export const obrisiUpis = (servisId: number) => invoke<void>("obrisi_upis", { servisId });
/** Briše zadnju izdanu fakturu u godini sa servisom; vraća oslobođeni broj („550/2026“). */
export const obrisiZadnjuFakturu = (fakturaId: number) => invoke<string>("obrisi_zadnju_fakturu", { fakturaId });

/** Uplata duga; iznos null = platio cijeli ostatak. Više servisa odjednom = „Platio sve“. */
export const upisiUplate = (uplate: { servis_id: number; iznos: number | null }[], datum: string) =>
  invoke<{ servis_id: number; uplaceno: number; ostatak: number }[]>("upisi_uplate", { uplate, datum });

export const sacuvajCijene = (cijene: { stavka_id: number; cijena: number }[]) =>
  invoke<void>("sacuvaj_cijene", { cijene });

export type NoviTermin = {
  vozilo_id: number;
  datum: string;
  vrijeme: string | null;
  opis: string;
  podsjetnik_id: number | null;
  danas: string;
};

/** Zakaži termin; ako je iz poziva (podsjetnik_id), poziv se upiše kao „Dolazi“. */
export const zakaziTermin = (t: NoviTermin) => invoke<number>("zakazi_termin", { t });

/** Otkaži termin; termin iz poziva („Dolazi“) vraća klijenta na listu za zvanje. */
export const otkaziTermin = (terminId: number) => invoke<void>("otkazi_termin", { terminId });

/** Obriši vozilo (ne može dok ima neplaćenih servisa); zakazani termini se otkazuju. */
export const obrisiVozilo = (voziloId: number) => invoke<void>("obrisi_vozilo", { voziloId });

/** Prodaja vozila: servisna knjiga ide novom vlasniku (ne može dok sadašnji duguje). */
export const promijeniVlasnika = (voziloId: number, klijentId: number) =>
  invoke<void>("promijeni_vlasnika", { voziloId, klijentId });
