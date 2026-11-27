// SQL upiti koje koriste ekrani. Sve sume su bez PDV-a (firma nije u sistemu PDV-a).
import { db } from "./db";
import { danaIzmedju, grupaRoka, opisRoka, procijeniRok, type Grupa } from "../lib/rokovi";
import { isoDatum } from "../lib/format";

/** Servisi sa iznosom, uplatama i stanjem fakture (bez obrisanih). */
const SERVIS_CTE = `
WITH sv AS (
  SELECT s.id, s.vozilo_id, s.datum, s.km, s.opis, s.nacin_placanja,
         COALESCE((SELECT SUM(kolicina * cijena) FROM servis_stavka WHERE servis_id = s.id), 0) AS iznos,
         COALESCE((SELECT SUM(iznos) FROM uplata WHERE servis_id = s.id), 0) AS uplaceno,
         f.broj AS f_broj, f.godina AS f_godina, f.status AS f_status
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
};

export async function statistikaPregleda(danas = new Date()): Promise<StatistikaPregleda> {
  const d = await db();
  const mjesec = isoDatum(danas).slice(0, 7);
  const [m] = await d.select<{ n: number; promet: number | null }[]>(
    `${SERVIS_CTE}
     SELECT COUNT(*) AS n,
            SUM(CASE WHEN f_status = 'stornirana' THEN 0 ELSE iznos END) AS promet
     FROM sv WHERE substr(datum, 1, 7) = $1`,
    [mjesec],
  );
  const [dug] = await d.select<{ klijenata: number; ukupno: number | null }[]>(
    `${SERVIS_CTE}
     SELECT COUNT(DISTINCT v.klijent_id) AS klijenata, SUM(x.ostatak) AS ukupno
     FROM (SELECT vozilo_id, ${OSTATAK} AS ostatak FROM sv) x
     JOIN vozilo v ON v.id = x.vozilo_id
     WHERE x.ostatak > 0.005`,
  );
  return {
    servisaMjesec: m.n,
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
     JOIN klijent k ON k.id = v.klijent_id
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
  rezultat: StanjePoziva | null;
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
};

/** Da li poziv od ranije još važi (pa ga ne treba ponovo zvati)? */
function pozivJosVazi(rezultat: RezultatPoziva, datumPoziva: string, danas: Date): boolean {
  const proslo = danaIzmedju(new Date(datumPoziva + "T00:00:00"), danas);
  if (rezultat === "nije") return proslo < 1; // ne javlja se → probati opet sutra
  if (rezultat === "mjesec") return proslo < 30; // zvati opet za mjesec
  return true; // dolazi / ne treba mu
}

/** Svi aktivni podsjetnici sa izračunatim rokom i grupom (za Pregled, Obavijesti i bedž). */
export async function podsjetnici(danaPrije: number, danas = new Date()): Promise<Poziv[]> {
  const d = await db();
  const redovi = await d.select<RedPodsjetnika[]>(`
    SELECT p.id, p.razlog, p.rok_datum, p.rok_km, p.rezultat_poziva, p.datum_poziva,
           k.id AS klijent_id, k.ime, k.telefon,
           v.id AS vozilo_id, v.registracija, v.model, v.km AS vozilo_km, v.prosjek_km_god,
           z.datum AS zadnji_datum, z.km AS zadnji_km, u.datum AS uradjen_datum
    FROM podsjetnik p
    JOIN vozilo v ON v.id = p.vozilo_id AND v.obrisan_at IS NULL
    JOIN klijent k ON k.id = v.klijent_id AND k.obrisan_at IS NULL
    LEFT JOIN servis z ON z.id = (
      SELECT id FROM servis WHERE vozilo_id = v.id AND obrisan_at IS NULL ORDER BY datum DESC, id DESC LIMIT 1
    )
    LEFT JOIN servis u ON u.id = p.uradjen_servis_id
    WHERE p.uradjen_servis_id IS NULL OR u.datum = $1`, [isoDatum(danas)]);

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
    if (!uradjenDanas && r.rezultat_poziva && r.datum_poziva && !nazvanDanas && pozivJosVazi(r.rezultat_poziva, r.datum_poziva, danas))
      continue;
    // Urađen podsjetnik ostaje na listi samo danas (zatamnjen) — i to ako je bio za zvanje.
    const { datum } = procijeniRok(ulaz);
    const dana = datum ? danaIzmedju(danas, datum) : null;
    rez.push({
      id: r.id,
      razlog: r.razlog,
      grupa: grupaRoka(dana, danaPrije),
      opisRoka: opisRoka(ulaz, danas),
      rezultat: uradjenDanas ? "uradjeno" : nazvanDanas ? r.rezultat_poziva : null,
      nazvanDanas,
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
    SELECT v.id, v.registracija, v.model, v.km, k.id AS klijent_id, k.ime, k.telefon,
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
  iznos: number;
  uplaceno: number;
  stavke: { opis: string; kolicina: number; jm: string; cijena: number }[];
};

export async function fakturaDetalj(id: number): Promise<FakturaDetalj | null> {
  const d = await db();
  const [f] = await d.select<Omit<FakturaDetalj, "stavke">[]>(
    `SELECT f.id, f.broj, f.godina, f.datum, f.status, f.nacin_placanja, f.servis_id,
            s.km, v.id AS vozilo_id, v.registracija, v.model, k.ime, k.adresa,
            COALESCE((SELECT SUM(kolicina * cijena) FROM servis_stavka WHERE servis_id = s.id), 0) AS iznos,
            COALESCE((SELECT SUM(iznos) FROM uplata WHERE servis_id = s.id), 0) AS uplaceno
     FROM faktura f
     JOIN servis s ON s.id = f.servis_id
     JOIN vozilo v ON v.id = s.vozilo_id
     JOIN klijent k ON k.id = v.klijent_id
     WHERE f.id = $1`,
    [id],
  );
  if (!f) return null;
  const stavke = await d.select<FakturaDetalj["stavke"]>(
    "SELECT opis, kolicina, jm, cijena FROM servis_stavka WHERE servis_id = $1 ORDER BY id",
    [f.servis_id],
  );
  // Neplaćena sa barem jednom uplatom se prikazuje kao djelimično plaćena.
  const status: StatusFakture = f.status === "neplacena" && f.uplaceno > 0.005 ? "djelimicno" : f.status;
  return { ...f, status, stavke };
}
