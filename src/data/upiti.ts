// SQL upiti koje koriste ekrani. Sve sume su bez PDV-a (firma nije u sistemu PDV-a).
import { db } from "./db";
import { danaIzmedju, grupaRoka, opisRoka, procijeniRok, type Grupa } from "../lib/rokovi";
import { fmtBrojFakture, fmtDatum, isoDatum } from "../lib/format";

/**
 * Servisi sa iznosom, uplatama i stanjem fakture (bez obrisanih). `vlasnik_id` = ko je bio vlasnik
 * vozila u trenutku servisa (migracija v6) — historija i dug ostaju kod njega i kad proda vozilo.
 */
const SERVIS_CTE = `
WITH sv AS (
  SELECT s.id, s.vozilo_id, s.datum, s.km, s.opis, s.nacin_placanja,
         s.klijent_id AS vlasnik_id,
         COALESCE((SELECT SUM(iznos) FROM servis_stavka WHERE servis_id = s.id), 0) AS iznos,
         COALESCE((SELECT SUM(iznos) FROM uplata WHERE servis_id = s.id), 0) AS uplaceno,
         f.id AS f_id, f.broj AS f_broj, f.godina AS f_godina, f.status AS f_status, f.datum AS f_datum,
         f.kupac_ime AS f_kupac
  FROM servis s
  LEFT JOIN faktura f ON f.id = s.faktura_id
  WHERE s.obrisan_at IS NULL
)`;

/**
 * Ostatak duga po servisu (README „Dug“): faktura neplaćena/djelimična, ili servis bez fakture
 * sa načinom „plaća kasnije“/„djelimično“ — minus sve uplate. Stornirana se ne računa.
 */
const OSTATAK = `
  CASE
    WHEN f_status IN ('neplacena', 'djelimicno') THEN iznos - uplaceno
    WHEN f_status IS NULL AND nacin_placanja IN ('kasnije', 'djelimicno') THEN iznos - uplaceno
    ELSE 0
  END`;

export type StatistikaPregleda = {
  servisaMjesec: number;
  prometMjesec: number;
  dugujuKlijenata: number;
  dugujuUkupno: number;
  /** 0 = prazna knjiga (npr. novi računar) → Pregled nudi vraćanje iz kopije. */
  klijenata: number;
};

export async function statistikaPregleda(danas = new Date()): Promise<StatistikaPregleda> {
  const d = await db();
  const mjesec = isoDatum(danas).slice(0, 7);
  const [m] = await d.select<{ n: number; promet: number | null }[]>(
    `${SERVIS_CTE}
     SELECT SUM(CASE WHEN f_status = 'stornirana' THEN 0 ELSE 1 END) AS n,
            SUM(CASE WHEN f_status = 'stornirana' THEN 0 ELSE iznos END) AS promet
     FROM sv WHERE substr(datum, 1, 7) = $1`,
    [mjesec],
  );
  const [dug] = await d.select<{ klijenata: number; ukupno: number | null }[]>(
    `${SERVIS_CTE}
     SELECT COUNT(DISTINCT x.vlasnik_id) AS klijenata, SUM(x.ostatak) AS ukupno
     FROM (SELECT vlasnik_id, ${OSTATAK} AS ostatak FROM sv) x
     JOIN klijent k ON k.id = x.vlasnik_id AND k.obrisan_at IS NULL
     WHERE x.ostatak > 0.005`,
  );
  const [k] = await d.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM klijent WHERE obrisan_at IS NULL");
  return {
    klijenata: k.n,
    servisaMjesec: m.n ?? 0,
    prometMjesec: m.promet ?? 0,
    dugujuKlijenata: dug.klijenata,
    dugujuUkupno: dug.ukupno ?? 0,
  };
}

export type ZadnjiServis = {
  id: number;
  datum: string;
  vozilo_id: number;
  registracija: string;
  model: string;
  ime: string;
  opis: string;
  iznos: number;
};

export async function zadnjiServisi(limit = 6): Promise<ZadnjiServis[]> {
  const d = await db();
  return d.select<ZadnjiServis[]>(
    `${SERVIS_CTE}
     SELECT sv.id, sv.datum, sv.vozilo_id, v.registracija, v.model, k.ime, sv.opis, sv.iznos
     FROM sv
     JOIN vozilo v ON v.id = sv.vozilo_id
     JOIN klijent k ON k.id = sv.vlasnik_id
     ORDER BY sv.datum DESC, sv.id DESC
     LIMIT $1`,
    [limit],
  );
}

// ───────────── Podsjetnici / pozivi ─────────────

export type RezultatPoziva = "dolazi" | "mjesec" | "netreba" | "nije";
/** „uradjeno“ = servis za ovaj razlog je upisan danas (postavlja se automatski, ne bira se). */
export type StanjePoziva = RezultatPoziva | "uradjeno";

export const IZBORI_POZIVA: [RezultatPoziva, string][] = [
  ["dolazi", "Dolazi"],
  ["mjesec", "Zvati za mjesec"],
  ["netreba", "Ne treba mu"],
  ["nije", "Nije se javio"],
];

export type Poziv = {
  id: number;
  razlog: string;
  grupa: Grupa;
  opisRoka: string;
  /** Rok (ISO) — iz datuma ili procijenjen iz kilometraže; null = nema roka. */
  rokDatum: string | null;
  /** Rok je procijenjen iz kilometraže (prikazuje se sa „≈“). */
  poKm: boolean;
  rezultat: StanjePoziva | null;
  datumPoziva: string | null;
  /** Datum zakazanog termina iz ovog poziva („Dolazi 15.12.“). */
  terminDatum: string | null;
  /** Poziv obavljen (ili servis urađen) danas — red se prikazuje zatamnjen sa „Poništi“. */
  nazvanDanas: boolean;
  klijent_id: number;
  ime: string;
  telefon: string;
  vozilo_id: number;
  registracija: string;
  model: string;
  zadnjiDatum: string | null;
  zadnjiKm: number | null;
};

type RedPodsjetnika = {
  id: number;
  razlog: string;
  rok_datum: string | null;
  rok_km: number | null;
  rezultat_poziva: RezultatPoziva | null;
  datum_poziva: string | null;
  klijent_id: number;
  ime: string;
  telefon: string;
  vozilo_id: number;
  registracija: string;
  model: string;
  vozilo_km: number | null;
  prosjek_km_god: number | null;
  zadnji_datum: string | null;
  zadnji_km: number | null;
  uradjen_datum: string | null;
  termin_datum: string | null;
};

/** „Dolazi“ bez zakazanog termina važi ovoliko dana; ako ne dođe, opet ga treba nazvati. */
export const DOLAZI_BEZ_TERMINA_DANA = 14;

/** Da li poziv od ranije još važi (pa ga ne treba ponovo zvati)? */
function pozivJosVazi(
  rezultat: RezultatPoziva,
  datumPoziva: string,
  danas: Date,
  /** Najraniji zakazani termin iz ovog poziva (i propušten). */
  terminDatum: string | null,
): boolean {
  const proslo = danaIzmedju(new Date(datumPoziva + "T00:00:00"), danas);
  if (rezultat === "nije") return proslo < 1; // ne javlja se → probati opet sutra
  if (rezultat === "mjesec") return proslo < 30; // zvati opet za mjesec
  if (rezultat === "dolazi") {
    // Termin još nije prošao → čekamo ga. Propušten termin → zvati ponovo.
    if (terminDatum) return terminDatum >= isoDatum(danas);
    return proslo < DOLAZI_BEZ_TERMINA_DANA;
  }
  return true; // ne treba mu
}

/** Svi aktivni podsjetnici sa izračunatim rokom i grupom (za Pregled, Obavijesti i bedž). */
export async function podsjetnici(
  danaPrije: number,
  danas = new Date(),
  /** Obavijesti: prikaži i one gdje je poziv od ranije još važeći (sa rezultatom). */
  ukljuciPozvane = false,
): Promise<Poziv[]> {
  const d = await db();
  const redovi = await d.select<RedPodsjetnika[]>(`
    SELECT p.id, p.razlog, p.rok_datum, p.rok_km, p.rezultat_poziva, p.datum_poziva,
           k.id AS klijent_id, k.ime, k.telefon,
           v.id AS vozilo_id, v.registracija, v.model, v.km AS vozilo_km, v.prosjek_km_god,
           z.datum AS zadnji_datum, z.km AS zadnji_km, u.datum AS uradjen_datum,
           (SELECT MIN(datum) FROM termin WHERE podsjetnik_id = p.id AND status = 'zakazan') AS termin_datum
    FROM podsjetnik p
    JOIN vozilo v ON v.id = p.vozilo_id AND v.obrisan_at IS NULL
    JOIN klijent k ON k.id = v.klijent_id AND k.obrisan_at IS NULL
    LEFT JOIN servis z ON z.id = (
      SELECT id FROM servis WHERE vozilo_id = v.id AND obrisan_at IS NULL ORDER BY datum DESC, id DESC LIMIT 1
    )
    LEFT JOIN servis u ON u.id = p.uradjen_servis_id
    WHERE p.obrisan_at IS NULL AND (p.uradjen_servis_id IS NULL OR u.datum = $1)`, [isoDatum(danas)]);

  const danasIso = isoDatum(danas);
  const rez: (Poziv & { _dana: number })[] = [];
  for (const r of redovi) {
    const ulaz = {
      rok_datum: r.rok_datum,
      rok_km: r.rok_km,
      km: r.zadnji_km ?? r.vozilo_km,
      km_datum: r.zadnji_datum,
      prosjek_km_god: r.prosjek_km_god,
    };
    const uradjenDanas = r.uradjen_datum === danasIso;
    const nazvanDanas = uradjenDanas || (!!r.rezultat_poziva && r.datum_poziva === danasIso);
    const pozivVazi =
      !uradjenDanas && !!r.rezultat_poziva && !!r.datum_poziva && !nazvanDanas &&
      pozivJosVazi(r.rezultat_poziva, r.datum_poziva, danas, r.termin_datum);
    if (pozivVazi && !ukljuciPozvane) continue;
    // Urađen podsjetnik ostaje na listi samo danas (zatamnjen) — i to ako je bio za zvanje.
    const { datum, poKm } = procijeniRok(ulaz);
    const dana = datum ? danaIzmedju(danas, datum) : null;
    rez.push({
      id: r.id,
      razlog: r.razlog,
      grupa: grupaRoka(dana, danaPrije),
      opisRoka: opisRoka(ulaz, danas),
      rokDatum: datum ? isoDatum(datum) : null,
      poKm,
      rezultat: uradjenDanas ? "uradjeno" : nazvanDanas || pozivVazi ? r.rezultat_poziva : null,
      nazvanDanas,
      datumPoziva: r.datum_poziva,
      terminDatum: r.termin_datum,
      klijent_id: r.klijent_id,
      ime: r.ime,
      telefon: r.telefon,
      vozilo_id: r.vozilo_id,
      registracija: r.registracija,
      model: r.model,
      zadnjiDatum: r.zadnji_datum,
      zadnjiKm: r.zadnji_km,
      _dana: dana ?? Number.MAX_SAFE_INTEGER,
    });
  }
  rez.sort((a, b) => a._dana - b._dana);
  return rez.map(({ _dana, ...p }) => p);
}

/** Tekst rezultata poziva: „Dolazi na servis“, „Zvati opet 27.12.“, „Urađeno danas“ … */
export function labelaPoziva(r: StanjePoziva, datumPoziva?: string | null, terminDatum?: string | null): string {
  if (r === "uradjeno") return "Urađeno danas";
  if (r === "dolazi" && terminDatum) return `Dolazi ${fmtDatum(terminDatum).slice(0, 6)}`;
  if (r === "mjesec") {
    const d = datumPoziva ? new Date(datumPoziva + "T00:00:00") : new Date();
    d.setDate(d.getDate() + 30);
    return `Zvati opet ${fmtDatum(d).slice(0, 6)}`;
  }
  return { dolazi: "Dolazi na servis", netreba: "Ne treba mu", nije: "Nije se javio" }[r];
}

/**
 * Obriši podsjetnik (iz Obavijesti): nestaje sa liste za zvanje, Pregleda, Termina i „Sljedeće na
 * redu“ na vozilu, a ostaje u historiji vozila. Zakazani termin (ako ga ima) ostaje.
 */
export async function obrisiPodsjetnik(id: number) {
  const d = await db();
  await d.execute("UPDATE podsjetnik SET obrisan_at = datetime('now', 'localtime') WHERE id = $1 AND obrisan_at IS NULL", [id]);
}

/** Obriši više podsjetnika odjednom (Obavijesti → „Obriši sve…“); svi dobiju isto vrijeme brisanja. */
export async function obrisiPodsjetnike(ids: number[]) {
  const d = await db();
  await d.execute(
    `UPDATE podsjetnik SET obrisan_at = datetime('now', 'localtime')
     WHERE obrisan_at IS NULL AND id IN (SELECT value FROM json_each($1))`,
    [JSON.stringify(ids)],
  );
}

/** Zadnje brisanje (jedan ili više podsjetnika obrisanih u istom trenutku). */
export async function zadnjeBrisanjePodsjetnika(): Promise<{ kada: string; n: number } | null> {
  const d = await db();
  const [r] = await d.select<{ kada: string | null; n: number }[]>(
    `SELECT obrisan_at AS kada, COUNT(*) AS n FROM podsjetnik
     WHERE obrisan_at = (SELECT MAX(obrisan_at) FROM podsjetnik)`,
  );
  return r?.kada ? { kada: r.kada, n: r.n } : null;
}

/** Poništi zadnje brisanje: podsjetnici se vraćaju tačno kakvi su bili (i sa rezultatom poziva). */
export async function vratiBrisanjePodsjetnika(kada: string) {
  const d = await db();
  await d.execute("UPDATE podsjetnik SET obrisan_at = NULL WHERE obrisan_at = $1", [kada]);
}

/** Vrati obrisan podsjetnik — opet je na listi za zvanje, kao da još nije zvan. */
export async function vratiPodsjetnik(id: number) {
  const d = await db();
  await d.execute(
    "UPDATE podsjetnik SET obrisan_at = NULL, rezultat_poziva = NULL, datum_poziva = NULL WHERE id = $1",
    [id],
  );
}

export async function upisiPoziv(podsjetnikId: number, rezultat: RezultatPoziva | null) {
  const d = await db();
  await d.execute(
    "UPDATE podsjetnik SET rezultat_poziva = $1, datum_poziva = $2 WHERE id = $3",
    [rezultat, rezultat ? isoDatum() : null, podsjetnikId],
  );
}

// ───────────── Novi servis ─────────────

export type VoziloZaIzbor = {
  id: number;
  registracija: string;
  model: string;
  godiste: number | null;
  km: number | null;
  klijent_id: number;
  ime: string;
  telefon: string;
  zadnji_datum: string | null;
};

/** Sva aktivna vozila sa vlasnikom — filtriraju se u aplikaciji (pretraga bez dijakritika). */
export async function vozilaZaIzbor(): Promise<VoziloZaIzbor[]> {
  const d = await db();
  return d.select<VoziloZaIzbor[]>(`
    SELECT v.id, v.registracija, v.model, v.godiste, v.km, k.id AS klijent_id, k.ime, k.telefon,
           (SELECT MAX(datum) FROM servis WHERE vozilo_id = v.id AND obrisan_at IS NULL) AS zadnji_datum
    FROM vozilo v
    JOIN klijent k ON k.id = v.klijent_id AND k.obrisan_at IS NULL
    WHERE v.obrisan_at IS NULL
    ORDER BY zadnji_datum DESC NULLS LAST, v.id DESC`);
}

export type StavkaSifarnika = {
  id: number;
  sifra: string;
  naziv: string;
  vrsta: "rad" | "dio";
  jm: string;
  cijena: number;
  interval_mj: number | null;
  interval_km: number | null;
  razlog: string | null;
  cesta: number;
  kratko: string | null;
  zadana_kolicina: number;
};

export async function sifarnik(): Promise<StavkaSifarnika[]> {
  const d = await db();
  return d.select<StavkaSifarnika[]>(
    `SELECT id, sifra, naziv, vrsta, jm, cijena, interval_mj, interval_km, razlog, cesta, kratko, zadana_kolicina
     FROM stavka WHERE obrisan_at IS NULL ORDER BY sifra`,
  );
}

// ───────────── Faktura ─────────────

export type StatusFakture = "placena" | "neplacena" | "djelimicno" | "stornirana";

export const STATUS_FAKTURE: Record<StatusFakture, { labela: string; boja: string }> = {
  placena: { labela: "Plaćena", boja: "var(--zeleno)" },
  neplacena: { labela: "Neplaćena", boja: "var(--crveno)" },
  djelimicno: { labela: "Djelimično plaćena", boja: "var(--djelimicno)" },
  stornirana: { labela: "Stornirana", boja: "var(--stornirano)" },
};

/** Kako piše na fakturi. „Plaća kasnije“ je na fakturi „Odgođeno“ (kao u prototipu). */
export const NACIN_NA_FAKTURI: Record<string, string> = {
  gotovina: "Gotovina",
  ziralno: "Žiralno",
  djelimicno: "Djelimično",
  kasnije: "Odgođeno",
};

export type FakturaDetalj = {
  id: number;
  broj: number;
  godina: number;
  datum: string;
  status: StatusFakture;
  nacin_placanja: string;
  servis_id: number;
  km: number | null;
  vozilo_id: number;
  registracija: string;
  model: string;
  ime: string;
  adresa: string;
  /** Datum servisa (može biti raniji od datuma izdavanja fakture). */
  datum_servisa: string;
  /** Podaci firme zapamćeni pri izdavanju (JSON); null = stara faktura, koriste se Postavke. */
  firma: string | null;
  iznos: number;
  uplaceno: number;
  /** 1 = zadnja izdana faktura u svojoj godini (samo ona se može obrisati, da brojevi ostanu redom). */
  zadnja: number;
  /** Poslije storna: kad je i koliko novca vraćeno kupcu. */
  povrat_datum: string | null;
  povrat_iznos: number | null;
  /** Napomena ispod iznosa (npr. garancija). */
  napomena: string | null;
  /** iznos = cijena cijele stavke (od v0.4 količina ne množi; stare stavke = količina × cijena). */
  stavke: { opis: string; kolicina: number; jm: string; cijena: number; iznos: number }[];
};

/** Napomena na fakturi (prazno = bez napomene). */
export async function sacuvajNapomenuFakture(id: number, napomena: string) {
  const d = await db();
  await d.execute("UPDATE faktura SET napomena = NULLIF(TRIM($1), '') WHERE id = $2", [napomena, id]);
}

export async function fakturaDetalj(id: number): Promise<FakturaDetalj | null> {
  const d = await db();
  const [f] = await d.select<Omit<FakturaDetalj, "stavke">[]>(
    `SELECT f.id, f.broj, f.godina, f.datum, f.status, f.nacin_placanja, f.servis_id,
            s.km, s.datum AS datum_servisa, f.firma, v.id AS vozilo_id,
            COALESCE(f.registracija, v.registracija) AS registracija, COALESCE(f.model, v.model) AS model,
            COALESCE(f.kupac_ime, k.ime) AS ime, COALESCE(f.kupac_adresa, k.adresa) AS adresa,
            COALESCE((SELECT SUM(iznos) FROM servis_stavka WHERE servis_id = s.id), 0) AS iznos,
            COALESCE((SELECT SUM(iznos) FROM uplata WHERE servis_id = s.id), 0) AS uplaceno,
            (f.broj = (SELECT MAX(broj) FROM faktura WHERE godina = f.godina)) AS zadnja,
            f.povrat_datum, f.povrat_iznos, f.napomena
     FROM faktura f
     JOIN servis s ON s.id = f.servis_id
     JOIN vozilo v ON v.id = s.vozilo_id
     JOIN klijent k ON k.id = v.klijent_id
     WHERE f.id = $1`,
    [id],
  );
  if (!f) return null;
  const stavke = await d.select<FakturaDetalj["stavke"]>(
    "SELECT opis, kolicina, jm, cijena, iznos FROM servis_stavka WHERE servis_id = $1 ORDER BY id",
    [f.servis_id],
  );
  // Neplaćena sa barem jednom uplatom se prikazuje kao djelimično plaćena.
  const status: StatusFakture = f.status === "neplacena" && f.uplaceno > 0.005 ? "djelimicno" : f.status;
  return { ...f, status, stavke };
}

// ───────────── Servisna knjiga (vozilo / klijent) ─────────────

export type UpisKnjige = {
  id: number;
  datum: string;
  km: number | null;
  opis: string;
  /** Dijelovi spojeni sa „ · “ (drugi red opisa). */
  dijelovi: string | null;
  iznos: number;
  vozilo_id: number;
  registracija: string;
  faktura_id: number | null;
  f_broj: number | null;
  f_godina: number | null;
  f_status: StatusFakture | null;
  /** Ko je bio vlasnik vozila kad je servis urađen (može biti raniji vlasnik). */
  vlasnik_id: number;
  vlasnik: string;
};

const UPISI_SQL = `
  SELECT s.id, s.datum, s.km, s.opis, s.vozilo_id, v.registracija,
         s.klijent_id AS vlasnik_id,
         (SELECT ime FROM klijent WHERE id = s.klijent_id) AS vlasnik,
         (SELECT GROUP_CONCAT(opis, ' · ') FROM servis_stavka WHERE servis_id = s.id AND vrsta = 'dio') AS dijelovi,
         COALESCE((SELECT SUM(iznos) FROM servis_stavka WHERE servis_id = s.id), 0) AS iznos,
         f.id AS faktura_id, f.broj AS f_broj, f.godina AS f_godina, f.status AS f_status
  FROM servis s
  JOIN vozilo v ON v.id = s.vozilo_id
  LEFT JOIN faktura f ON f.id = s.faktura_id
  WHERE s.obrisan_at IS NULL`;

export type PodsjetnikVozila = { id: number; razlog: string; opisRoka: string; kasni: boolean };

/** Podsjetnik obrisan iz Obavijesti — ostaje u historiji vozila i može se vratiti. */
export type ObrisanPodsjetnik = {
  id: number;
  razlog: string;
  rok_datum: string | null;
  rok_km: number | null;
  obrisan_at: string;
  /** Na profilu klijenta: za koje vozilo. */
  registracija?: string;
};

export type VoziloDetalj = {
  id: number;
  registracija: string;
  model: string;
  godiste: number | null;
  sasija: string;
  motor: string;
  km: number | null;
  prosjek_km_god: number | null;
  klijent_id: number;
  ime: string;
  telefon: string;
  /** Obrisano vozilo se još može otvoriti — samo za čitanje historije. */
  obrisan_at: string | null;
  upisi: UpisKnjige[];
  podsjetnici: PodsjetnikVozila[];
  obrisaniPodsjetnici: ObrisanPodsjetnik[];
};

/** Prosjek km godišnje: upisan na vozilu, ili procjena iz prvog i zadnjeg servisa (bar ~3 mjeseca razmaka). */
function procijeniProsjek(upisi: UpisKnjige[]): number | null {
  const sKm = upisi.filter((u) => u.km != null);
  if (sKm.length < 2) return null;
  const novi = sKm[0], stari = sKm[sKm.length - 1];
  const dana = (new Date(novi.datum).getTime() - new Date(stari.datum).getTime()) / 86_400_000;
  if (dana < 90) return null;
  return Math.round((((novi.km! - stari.km!) / dana) * 365) / 1000) * 1000;
}

export async function voziloDetalj(id: number, danas = new Date()): Promise<VoziloDetalj | null> {
  const d = await db();
  const [v] = await d.select<Omit<VoziloDetalj, "upisi" | "podsjetnici" | "obrisaniPodsjetnici">[]>(
    `SELECT v.id, v.registracija, v.model, v.godiste, v.sasija, v.motor, v.km, v.prosjek_km_god,
            k.id AS klijent_id, k.ime, k.telefon, v.obrisan_at
     FROM vozilo v JOIN klijent k ON k.id = v.klijent_id
     WHERE v.id = $1`,
    [id],
  );
  if (!v) return null;
  const upisi = await d.select<UpisKnjige[]>(`${UPISI_SQL} AND s.vozilo_id = $1 ORDER BY s.datum DESC, s.id DESC`, [id]);
  const prosjek = v.prosjek_km_god ?? procijeniProsjek(upisi);
  const zadnji = upisi.find((u) => u.km != null);

  const pods = v.obrisan_at
    ? []
    : await d.select<{ id: number; razlog: string; rok_datum: string | null; rok_km: number | null }[]>(
        "SELECT id, razlog, rok_datum, rok_km FROM podsjetnik WHERE vozilo_id = $1 AND uradjen_servis_id IS NULL AND obrisan_at IS NULL",
        [id],
      );
  const obrisaniPodsjetnici = await d.select<ObrisanPodsjetnik[]>(
    "SELECT id, razlog, rok_datum, rok_km, obrisan_at FROM podsjetnik WHERE vozilo_id = $1 AND obrisan_at IS NOT NULL ORDER BY obrisan_at DESC, id DESC",
    [id],
  );
  const podsjetnici = pods
    .map((p) => {
      const ulaz = { ...p, km: zadnji?.km ?? v.km, km_datum: zadnji?.datum ?? null, prosjek_km_god: prosjek };
      const { datum } = procijeniRok(ulaz);
      const dana = datum ? danaIzmedju(danas, datum) : Number.MAX_SAFE_INTEGER;
      return { id: p.id, razlog: p.razlog, opisRoka: opisRoka(ulaz, danas), kasni: dana < 0, _dana: dana };
    })
    .sort((a, b) => a._dana - b._dana)
    .map(({ _dana, ...p }) => p);

  return { ...v, prosjek_km_god: prosjek, upisi, podsjetnici, obrisaniPodsjetnici };
}

export type KlijentDetalj = {
  id: number;
  ime: string;
  telefon: string;
  adresa: string;
  napomena: string;
  klijent_od: string;
  /** Obrisan klijent se još može otvoriti — samo za čitanje historije. */
  obrisan_at: string | null;
  vozila: { id: number; registracija: string; model: string; godiste: number | null; km: number | null }[];
  upisi: UpisKnjige[];
  /** Podsjetnici obrisani iz Obavijesti, za sva vozila klijenta (historija). */
  obrisaniPodsjetnici: ObrisanPodsjetnik[];
  dug: number;
  /** Broj servisa koji nisu (potpuno) plaćeni. */
  dugServisa: number;
};

export async function klijentDetalj(id: number): Promise<KlijentDetalj | null> {
  const d = await db();
  const [k] = await d.select<Omit<KlijentDetalj, "vozila" | "upisi" | "dug" | "dugServisa" | "obrisaniPodsjetnici">[]>(
    "SELECT id, ime, telefon, adresa, napomena, klijent_od, obrisan_at FROM klijent WHERE id = $1",
    [id],
  );
  if (!k) return null;
  // Obrisan klijent: vozila koja su obrisana zajedno s njim (historija).
  const vozila = await d.select<KlijentDetalj["vozila"]>(
    `SELECT id, registracija, model, godiste, km FROM vozilo WHERE klijent_id = $1 ${k.obrisan_at ? "" : "AND obrisan_at IS NULL"} ORDER BY id`,
    [id],
  );
  // Historija: servisi dok je bio vlasnik — i vozila koja je prodao ili su obrisana.
  const upisi = await d.select<UpisKnjige[]>(
    `${UPISI_SQL} AND s.klijent_id = $1 ORDER BY s.datum DESC, s.id DESC`,
    [id],
  );
  const [dug] = await d.select<{ ukupno: number | null; n: number }[]>(
    `${SERVIS_CTE}
     SELECT SUM(x.ostatak) AS ukupno, COUNT(*) AS n
     FROM (SELECT vlasnik_id, ${OSTATAK} AS ostatak FROM sv) x
     WHERE x.vlasnik_id = $1 AND x.ostatak > 0.005`,
    [id],
  );
  const obrisaniPodsjetnici = await d.select<ObrisanPodsjetnik[]>(
    `SELECT p.id, p.razlog, p.rok_datum, p.rok_km, p.obrisan_at, v.registracija
     FROM podsjetnik p JOIN vozilo v ON v.id = p.vozilo_id
     WHERE v.klijent_id = $1 AND p.obrisan_at IS NOT NULL
     ORDER BY p.obrisan_at DESC, p.id DESC`,
    [id],
  );
  return { ...k, vozila, upisi, obrisaniPodsjetnici, dug: dug.ukupno ?? 0, dugServisa: dug.n };
}

// ── Jednostavne izmjene (jedna naredba = atomično) ──

export async function urediKlijenta(id: number, p: { ime: string; telefon: string; adresa: string; napomena: string }) {
  const d = await db();
  await d.execute("UPDATE klijent SET ime = $1, telefon = $2, adresa = $3, napomena = $4 WHERE id = $5", [
    p.ime.trim(), p.telefon.trim(), p.adresa.trim(), p.napomena.trim(), id,
  ]);
}

/** Ista tablica ne smije biti na dva vozila (isto pravilo kao provjeri_registraciju u Rustu). */
async function provjeriRegistraciju(registracija: string, osimVozila?: number) {
  if (!registracija.replace(/[\s-]/g, "")) return; // vozilo bez tablica
  const d = await db();
  const [v] = await d.select<{ ime: string }[]>(
    `SELECT k.ime FROM vozilo v JOIN klijent k ON k.id = v.klijent_id
     WHERE v.obrisan_at IS NULL AND v.id <> $2
       AND REPLACE(REPLACE(UPPER(v.registracija), '-', ''), ' ', '') = $1
     LIMIT 1`,
    [registracija.replace(/[\s-]/g, "").toUpperCase(), osimVozila ?? 0],
  );
  if (v) throw `Vozilo ${registracija.trim().toUpperCase()} je već u knjizi (vlasnik ${v.ime}). Potražite ga u pretrazi.`;
}

export async function urediVozilo(
  id: number,
  p: { registracija: string; model: string; godiste: number | null; sasija: string; km: number | null },
) {
  const d = await db();
  await provjeriRegistraciju(p.registracija, id);
  await d.execute(
    "UPDATE vozilo SET registracija = $1, model = $2, godiste = $3, sasija = $4, km = COALESCE($5, km) WHERE id = $6",
    [p.registracija.trim().toUpperCase(), p.model.trim(), p.godiste, p.sasija.trim().toUpperCase(), p.km, id],
  );
}

export async function dodajVozilo(
  klijentId: number,
  p: { registracija: string; model: string; godiste: number | null; sasija: string },
) {
  const d = await db();
  await provjeriRegistraciju(p.registracija);
  await d.execute(
    "INSERT INTO vozilo (klijent_id, registracija, model, godiste, sasija) VALUES ($1, $2, $3, $4, $5)",
    [klijentId, p.registracija.trim().toUpperCase(), p.model.trim(), p.godiste, p.sasija.trim().toUpperCase()],
  );
}

// ───────────── Klijenti (lista) ─────────────

export type KlijentUListi = {
  id: number;
  ime: string;
  telefon: string;
  registracije: string | null;
  zadnji_datum: string | null;
};

/** Abecedno po bosanskom (C, Č, Ć, D, Dž, Đ … S, Š … Z, Ž) — SQLite to ne zna. */
const abeceda = new Intl.Collator("bs", { sensitivity: "base" });

export async function listaKlijenata(): Promise<KlijentUListi[]> {
  const d = await db();
  const redovi = await d.select<KlijentUListi[]>(`
    SELECT k.id, k.ime, k.telefon,
           (SELECT GROUP_CONCAT(registracija, '|') FROM vozilo WHERE klijent_id = k.id AND obrisan_at IS NULL) AS registracije,
           (SELECT MAX(datum) FROM servis WHERE klijent_id = k.id AND obrisan_at IS NULL) AS zadnji_datum
    FROM klijent k
    WHERE k.obrisan_at IS NULL`);
  return redovi.sort((a, b) => abeceda.compare(a.ime, b.ime));
}

// ───────────── Servisi i fakture ─────────────

export type ServisURedu = {
  id: number;
  datum: string;
  km: number | null;
  opis: string;
  nacin_placanja: string;
  vozilo_id: number;
  registracija: string;
  model: string;
  klijent_id: number;
  ime: string;
  telefon: string;
  iznos: number;
  uplaceno: number;
  ostatak: number;
  faktura_id: number | null;
  f_broj: number | null;
  f_godina: number | null;
  f_status: StatusFakture | null;
  /** Datum izdavanja fakture (može biti kasniji od datuma servisa). */
  f_datum: string | null;
  /** Kupac zapamćen na fakturi u trenutku izdavanja. */
  f_kupac: string | null;
};

/**
 * Svi servisi svih godina (najnoviji prvi) sa iznosom, uplatama, ostatkom duga i stanjem fakture.
 * Klijent = vlasnik u trenutku servisa; uključeni su i servisi obrisanih klijenata/vozila (historija).
 */
export async function sviServisi(): Promise<ServisURedu[]> {
  const d = await db();
  const redovi = await d.select<ServisURedu[]>(`
    ${SERVIS_CTE}
    SELECT sv.id, sv.datum, sv.km, sv.opis, sv.nacin_placanja, sv.iznos, sv.uplaceno,
           ${OSTATAK} AS ostatak,
           v.id AS vozilo_id, v.registracija, v.model, k.id AS klijent_id, k.ime, k.telefon,
           sv.f_id AS faktura_id, sv.f_broj, sv.f_godina, sv.f_status, sv.f_datum, sv.f_kupac
    FROM sv
    JOIN vozilo v ON v.id = sv.vozilo_id
    JOIN klijent k ON k.id = sv.vlasnik_id
    ORDER BY sv.datum DESC, sv.id DESC`);
  // Neplaćena faktura sa uplatom = djelimično plaćena.
  return redovi.map((r) =>
    r.f_status === "neplacena" && r.uplaceno > 0.005 ? { ...r, f_status: "djelimicno" as const } : r,
  );
}

// ───────────── Stavke i cijene ─────────────

/**
 * Nova stavka šifarnika. Šifra se dodjeljuje sama: rad 001–099, dijelovi 101 i dalje
 * (sljedeća iza najveće postojeće, i obrisane se broje da se šifra nikad ne ponovi).
 */
export type PodsjetnikStavke = { razlog: string; interval_mj: number | null; interval_km: number | null };

export async function dodajStavku(p: {
  naziv: string;
  vrsta: "rad" | "dio";
  jm: string;
  cijena: number;
  podsjetnik?: PodsjetnikStavke | null;
}) {
  const d = await db();
  const [od, doo] = p.vrsta === "rad" ? [1, 100] : [101, 100000];
  const ps = p.podsjetnik;
  await d.execute(
    `INSERT INTO stavka (sifra, naziv, vrsta, jm, cijena, razlog, interval_mj, interval_km)
     SELECT printf('%03d', COALESCE(MAX(CAST(sifra AS INTEGER)), $5 - 1) + 1), $1, $2, $3, $4, $7, $8, $9
     FROM stavka WHERE CAST(sifra AS INTEGER) BETWEEN $5 AND $6`,
    [
      p.naziv.trim(), p.vrsta, p.jm.trim() || (p.vrsta === "dio" ? "kom" : "usl."), p.cijena, od, doo - 1,
      ps ? ps.razlog.trim() || p.naziv.trim() : null, ps?.interval_mj ?? null, ps?.interval_km ?? null,
    ],
  );
}

/**
 * Podsjetnik za sljedeći put kod stavke (null = bez podsjetnika). Važi za nove servise;
 * već upisani podsjetnici ostaju kakvi jesu.
 */
export async function sacuvajPodsjetnikStavke(id: number, p: PodsjetnikStavke | null) {
  const d = await db();
  await d.execute("UPDATE stavka SET razlog = $1, interval_mj = $2, interval_km = $3 WHERE id = $4", [
    p ? p.razlog.trim() : null, p?.interval_mj ?? null, p?.interval_km ?? null, id,
  ]);
}

export async function obrisiStavku(id: number) {
  const d = await db();
  await d.execute("UPDATE stavka SET obrisan_at = datetime('now', 'localtime') WHERE id = $1", [id]);
}

/** Sljedeći broj fakture za ovu godinu (redom, od 001 svake godine). */
export async function sljedeciBrojFakture(godina = new Date().getFullYear()): Promise<string> {
  const d = await db();
  const [r] = await d.select<{ broj: number }[]>(
    "SELECT COALESCE(MAX(broj), 0) + 1 AS broj FROM faktura WHERE godina = $1",
    [godina],
  );
  return fmtBrojFakture(r.broj, godina);
}

// ───────────── Promet po mjesecima ─────────────

export type MjesecPrometa = {
  /** "2026-11" */
  mjesec: string;
  servisa: number;
  rad: number;
  dijelovi: number;
  /** Bez storniranih faktura (isto kao kartica na Pregledu). */
  promet: number;
  /** Koliko od servisa tog mjeseca još nije naplaćeno. */
  nenaplaceno: number;
};

export async function prometPoMjesecima(): Promise<MjesecPrometa[]> {
  const d = await db();
  return d.select<MjesecPrometa[]>(`
    ${SERVIS_CTE},
    st AS (
      SELECT servis_id,
             SUM(CASE WHEN vrsta = 'rad' THEN iznos ELSE 0 END) AS rad,
             SUM(CASE WHEN vrsta = 'dio' THEN iznos ELSE 0 END) AS dijelovi
      FROM servis_stavka GROUP BY servis_id
    )
    SELECT substr(sv.datum, 1, 7) AS mjesec,
           SUM(CASE WHEN sv.f_status = 'stornirana' THEN 0 ELSE 1 END) AS servisa,
           COALESCE(SUM(CASE WHEN sv.f_status = 'stornirana' THEN 0 ELSE st.rad END), 0) AS rad,
           COALESCE(SUM(CASE WHEN sv.f_status = 'stornirana' THEN 0 ELSE st.dijelovi END), 0) AS dijelovi,
           COALESCE(SUM(CASE WHEN sv.f_status = 'stornirana' THEN 0 ELSE sv.iznos END), 0) AS promet,
           COALESCE(SUM(CASE WHEN ${OSTATAK} > 0.005 THEN ${OSTATAK} ELSE 0 END), 0) AS nenaplaceno
    FROM sv LEFT JOIN st ON st.servis_id = sv.id
    GROUP BY mjesec
    ORDER BY mjesec`);
}

// ───────────── Termini ─────────────

export type Termin = {
  id: number;
  datum: string;
  vrijeme: string | null;
  opis: string;
  status: "zakazan" | "dosao" | "otkazan";
  podsjetnik_id: number | null;
  servis_id: number | null;
  vozilo_id: number;
  registracija: string;
  model: string;
  klijent_id: number;
  ime: string;
  telefon: string;
};

const TERMIN_SQL = `
  SELECT t.id, t.datum, t.vrijeme, t.opis, t.status, t.podsjetnik_id, t.servis_id,
         v.id AS vozilo_id, v.registracija, v.model, k.id AS klijent_id, k.ime, k.telefon
  FROM termin t
  JOIN vozilo v ON v.id = t.vozilo_id AND v.obrisan_at IS NULL
  JOIN klijent k ON k.id = v.klijent_id AND k.obrisan_at IS NULL`;

/** Svi zakazani termini (i propušteni), plus oni koji su danas došli. */
export async function termini(danas = isoDatum()): Promise<Termin[]> {
  const d = await db();
  return d.select<Termin[]>(
    `${TERMIN_SQL}
     WHERE t.status = 'zakazan' OR (t.status = 'dosao' AND t.datum = $1)
     ORDER BY t.datum, COALESCE(t.vrijeme, '99:99'), t.id`,
    [danas],
  );
}

/** Zakazani termini jednog vozila ili klijenta (za stranice Vozilo i Klijent). */
export async function zakazaniTermini(p: { vozilo_id?: number; klijent_id?: number }): Promise<Termin[]> {
  const d = await db();
  const [uslov, vrijednost] = p.vozilo_id ? ["v.id = $1", p.vozilo_id] : ["k.id = $1", p.klijent_id];
  return d.select<Termin[]>(
    `${TERMIN_SQL} WHERE t.status = 'zakazan' AND ${uslov} ORDER BY t.datum, COALESCE(t.vrijeme, '99:99')`,
    [vrijednost],
  );
}

export async function pomjeriTermin(id: number, datum: string, vrijeme: string | null) {
  const d = await db();
  await d.execute("UPDATE termin SET datum = $1, vrijeme = $2 WHERE id = $3", [datum, vrijeme || null, id]);
}

/** Poslije storna: novac je vraćen kupcu (ide i u izvještaj za knjigovođu kao povrat). */
export async function upisiPovrat(fakturaId: number, iznos: number, datum: string) {
  const d = await db();
  await d.execute(
    "UPDATE faktura SET povrat_datum = $1, povrat_iznos = $2 WHERE id = $3 AND status = 'stornirana'",
    [datum, iznos, fakturaId],
  );
}

/**
 * Fakture bez zapamćenih podataka (izdane prije migracije v5, primjer-podaci, vraćena starija kopija)
 * dobiju sadašnje podatke kupca, vozila i firme — poslije toga se više ne mijenjaju.
 */
export async function zamrzniPodatkeNaFakturama(firma: object) {
  const d = await db();
  await d.execute(
    `UPDATE faktura SET
       kupac_ime    = COALESCE(kupac_ime, (SELECT k.ime FROM servis s JOIN vozilo v ON v.id = s.vozilo_id JOIN klijent k ON k.id = v.klijent_id WHERE s.id = faktura.servis_id)),
       kupac_adresa = COALESCE(kupac_adresa, (SELECT k.adresa FROM servis s JOIN vozilo v ON v.id = s.vozilo_id JOIN klijent k ON k.id = v.klijent_id WHERE s.id = faktura.servis_id)),
       registracija = COALESCE(registracija, (SELECT v.registracija FROM servis s JOIN vozilo v ON v.id = s.vozilo_id WHERE s.id = faktura.servis_id)),
       model        = COALESCE(model, (SELECT v.model FROM servis s JOIN vozilo v ON v.id = s.vozilo_id WHERE s.id = faktura.servis_id)),
       firma        = COALESCE(firma, $1)
     WHERE kupac_ime IS NULL OR registracija IS NULL OR firma IS NULL`,
    [JSON.stringify(firma)],
  );
}

/** Klijent sa istim brojem telefona (poređenje samo po ciframa), za upozorenje na duplikat. */
export async function klijentSaTelefonom(telefon: string): Promise<{ id: number; ime: string } | null> {
  const cifre = telefon.replace(/\D/g, "");
  if (cifre.length < 6) return null;
  const d = await db();
  const [k] = await d.select<{ id: number; ime: string }[]>(
    `SELECT id, ime FROM klijent
     WHERE obrisan_at IS NULL
       AND REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(telefon, ' ', ''), '-', ''), '/', ''), '.', ''), '+', ''), '(', '') = $1
     LIMIT 1`,
    [cifre],
  );
  return k ?? null;
}

// ───────────── Ručno upisane stavke (nisu iz cjenovnika) ─────────────

export type RucnaStavka = {
  opis: string;
  /** Koliko puta je upisana (u neobrisanim servisima). */
  n: number;
  iznos: number;
  /** Koliko puta je upisana kao rad, a koliko kao dio. */
  kao_rad: number;
  kao_dio: number;
  jm: string;
  zadnji: string;
};

/** Stavke upisane rukom na Novom servisu, grupisane po nazivu (najčešće prve). */
export async function rucneStavke(): Promise<RucnaStavka[]> {
  const d = await db();
  return d.select<RucnaStavka[]>(`
    SELECT ss.opis, COUNT(*) AS n, ROUND(SUM(ss.iznos), 2) AS iznos,
           SUM(ss.vrsta = 'rad') AS kao_rad, SUM(ss.vrsta = 'dio') AS kao_dio,
           GROUP_CONCAT(DISTINCT ss.jm) AS jm, MAX(s.datum) AS zadnji
    FROM servis_stavka ss JOIN servis s ON s.id = ss.servis_id AND s.obrisan_at IS NULL
    WHERE ss.stavka_id IS NULL
    GROUP BY ss.opis
    ORDER BY n DESC, ss.opis`);
}

/**
 * Ručno upisana stavka se u svim servisima računa kao rad ili kao dio (promet, izvještaj).
 * Mijenja se samo vrsta — iznos i jedinica na izdanim fakturama ostaju isti.
 */
export async function postaviVrstuRucneStavke(opis: string, vrsta: "rad" | "dio") {
  const d = await db();
  await d.execute("UPDATE servis_stavka SET vrsta = $1 WHERE stavka_id IS NULL AND opis = $2", [vrsta, opis]);
  // Ista stavka u cjenovniku (ručne stavke ulaze u cjenovnik) — i jedinica mora odgovarati vrsti.
  await d.execute(
    `UPDATE stavka SET vrsta = $1,
            jm = CASE WHEN $1 = 'dio' AND jm IN ('usl.', 'h') THEN 'kom'
                      WHEN $1 = 'rad' AND jm IN ('kom', 'l', 'set', 'par') THEN 'usl.' ELSE jm END
     WHERE obrisan_at IS NULL AND LOWER(TRIM(naziv)) = LOWER(TRIM($2))`,
    [vrsta, opis],
  );
}
