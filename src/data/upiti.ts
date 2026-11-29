// SQL upiti koje koriste ekrani. Sve sume su bez PDV-a (firma nije u sistemu PDV-a).
import { db } from "./db";
import { danaIzmedju, grupaRoka, opisRoka, procijeniRok, type Grupa } from "../lib/rokovi";
import { fmtBrojFakture, fmtDatum, isoDatum } from "../lib/format";

/** Servisi sa iznosom, uplatama i stanjem fakture (bez obrisanih). */
const SERVIS_CTE = `
WITH sv AS (
  SELECT s.id, s.vozilo_id, s.datum, s.km, s.opis, s.nacin_placanja,
         COALESCE((SELECT SUM(kolicina * cijena) FROM servis_stavka WHERE servis_id = s.id), 0) AS iznos,
         COALESCE((SELECT SUM(iznos) FROM uplata WHERE servis_id = s.id), 0) AS uplaceno,
         f.id AS f_id, f.broj AS f_broj, f.godina AS f_godina, f.status AS f_status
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

/** Da li poziv od ranije još važi (pa ga ne treba ponovo zvati)? */
function pozivJosVazi(rezultat: RezultatPoziva, datumPoziva: string, danas: Date): boolean {
  const proslo = danaIzmedju(new Date(datumPoziva + "T00:00:00"), danas);
  if (rezultat === "nije") return proslo < 1; // ne javlja se → probati opet sutra
  if (rezultat === "mjesec") return proslo < 30; // zvati opet za mjesec
  return true; // dolazi / ne treba mu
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
    const pozivVazi =
      !uradjenDanas && !!r.rezultat_poziva && !!r.datum_poziva && !nazvanDanas &&
      pozivJosVazi(r.rezultat_poziva, r.datum_poziva, danas);
    if (pozivVazi && !ukljuciPozvane) continue;
    // Urađen podsjetnik ostaje na listi samo danas (zatamnjen) — i to ako je bio za zvanje.
    const { datum } = procijeniRok(ulaz);
    const dana = datum ? danaIzmedju(danas, datum) : null;
    rez.push({
      id: r.id,
      razlog: r.razlog,
      grupa: grupaRoka(dana, danaPrije),
      opisRoka: opisRoka(ulaz, danas),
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
};

const UPISI_SQL = `
  SELECT s.id, s.datum, s.km, s.opis, s.vozilo_id, v.registracija,
         (SELECT GROUP_CONCAT(opis, ' · ') FROM servis_stavka WHERE servis_id = s.id AND vrsta = 'dio') AS dijelovi,
         COALESCE((SELECT SUM(kolicina * cijena) FROM servis_stavka WHERE servis_id = s.id), 0) AS iznos,
         f.id AS faktura_id, f.broj AS f_broj, f.godina AS f_godina, f.status AS f_status
  FROM servis s
  JOIN vozilo v ON v.id = s.vozilo_id
  LEFT JOIN faktura f ON f.id = s.faktura_id
  WHERE s.obrisan_at IS NULL`;

export type PodsjetnikVozila = { id: number; razlog: string; opisRoka: string; kasni: boolean };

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
  upisi: UpisKnjige[];
  podsjetnici: PodsjetnikVozila[];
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
  const [v] = await d.select<Omit<VoziloDetalj, "upisi" | "podsjetnici">[]>(
    `SELECT v.id, v.registracija, v.model, v.godiste, v.sasija, v.motor, v.km, v.prosjek_km_god,
            k.id AS klijent_id, k.ime, k.telefon
     FROM vozilo v JOIN klijent k ON k.id = v.klijent_id
     WHERE v.id = $1 AND v.obrisan_at IS NULL`,
    [id],
  );
  if (!v) return null;
  const upisi = await d.select<UpisKnjige[]>(`${UPISI_SQL} AND s.vozilo_id = $1 ORDER BY s.datum DESC, s.id DESC`, [id]);
  const prosjek = v.prosjek_km_god ?? procijeniProsjek(upisi);
  const zadnji = upisi.find((u) => u.km != null);

  const pods = await d.select<{ id: number; razlog: string; rok_datum: string | null; rok_km: number | null }[]>(
    "SELECT id, razlog, rok_datum, rok_km FROM podsjetnik WHERE vozilo_id = $1 AND uradjen_servis_id IS NULL",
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

  return { ...v, prosjek_km_god: prosjek, upisi, podsjetnici };
}

export type KlijentDetalj = {
  id: number;
  ime: string;
  telefon: string;
  adresa: string;
  napomena: string;
  klijent_od: string;
  vozila: { id: number; registracija: string; model: string; godiste: number | null; km: number | null }[];
  upisi: UpisKnjige[];
  dug: number;
  /** Broj servisa koji nisu (potpuno) plaćeni. */
  dugServisa: number;
};

export async function klijentDetalj(id: number): Promise<KlijentDetalj | null> {
  const d = await db();
  const [k] = await d.select<Omit<KlijentDetalj, "vozila" | "upisi" | "dug" | "dugServisa">[]>(
    "SELECT id, ime, telefon, adresa, napomena, klijent_od FROM klijent WHERE id = $1 AND obrisan_at IS NULL",
    [id],
  );
  if (!k) return null;
  const vozila = await d.select<KlijentDetalj["vozila"]>(
    "SELECT id, registracija, model, godiste, km FROM vozilo WHERE klijent_id = $1 AND obrisan_at IS NULL ORDER BY id",
    [id],
  );
  // Historija uključuje i servise vozila koja su u međuvremenu obrisana.
  const upisi = await d.select<UpisKnjige[]>(
    `${UPISI_SQL} AND v.klijent_id = $1 ORDER BY s.datum DESC, s.id DESC`,
    [id],
  );
  const [dug] = await d.select<{ ukupno: number | null; n: number }[]>(
    `${SERVIS_CTE}
     SELECT SUM(x.ostatak) AS ukupno, COUNT(*) AS n
     FROM (SELECT vozilo_id, ${OSTATAK} AS ostatak FROM sv) x
     JOIN vozilo v ON v.id = x.vozilo_id
     WHERE v.klijent_id = $1 AND x.ostatak > 0.005`,
    [id],
  );
  return { ...k, vozila, upisi, dug: dug.ukupno ?? 0, dugServisa: dug.n };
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

export async function obrisiVozilo(id: number) {
  const d = await db();
  await d.execute("UPDATE vozilo SET obrisan_at = datetime('now', 'localtime') WHERE id = $1", [id]);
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

export async function listaKlijenata(): Promise<KlijentUListi[]> {
  const d = await db();
  return d.select<KlijentUListi[]>(`
    SELECT k.id, k.ime, k.telefon,
           (SELECT GROUP_CONCAT(registracija, '|') FROM vozilo WHERE klijent_id = k.id AND obrisan_at IS NULL) AS registracije,
           (SELECT MAX(s.datum) FROM servis s JOIN vozilo v ON v.id = s.vozilo_id
             WHERE v.klijent_id = k.id AND s.obrisan_at IS NULL) AS zadnji_datum
    FROM klijent k
    WHERE k.obrisan_at IS NULL
    ORDER BY k.ime COLLATE NOCASE`);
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
};

/** Svi servisi (najnoviji prvi) sa iznosom, uplatama, ostatkom duga i stanjem fakture. */
export async function sviServisi(): Promise<ServisURedu[]> {
  const d = await db();
  const redovi = await d.select<ServisURedu[]>(`
    ${SERVIS_CTE}
    SELECT sv.id, sv.datum, sv.km, sv.opis, sv.nacin_placanja, sv.iznos, sv.uplaceno,
           ${OSTATAK} AS ostatak,
           v.id AS vozilo_id, v.registracija, v.model, k.id AS klijent_id, k.ime, k.telefon,
           sv.f_id AS faktura_id, sv.f_broj, sv.f_godina, sv.f_status
    FROM sv
    JOIN vozilo v ON v.id = sv.vozilo_id
    JOIN klijent k ON k.id = v.klijent_id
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
export async function dodajStavku(p: { naziv: string; vrsta: "rad" | "dio"; jm: string; cijena: number }) {
  const d = await db();
  const [od, doo] = p.vrsta === "rad" ? [1, 100] : [101, 100000];
  await d.execute(
    `INSERT INTO stavka (sifra, naziv, vrsta, jm, cijena)
     SELECT printf('%03d', COALESCE(MAX(CAST(sifra AS INTEGER)), $5 - 1) + 1), $1, $2, $3, $4
     FROM stavka WHERE CAST(sifra AS INTEGER) BETWEEN $5 AND $6`,
    [p.naziv.trim(), p.vrsta, p.jm.trim() || (p.vrsta === "dio" ? "kom" : "usl."), p.cijena, od, doo - 1],
  );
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
             SUM(CASE WHEN vrsta = 'rad' THEN kolicina * cijena ELSE 0 END) AS rad,
             SUM(CASE WHEN vrsta = 'dio' THEN kolicina * cijena ELSE 0 END) AS dijelovi
      FROM servis_stavka GROUP BY servis_id
    )
    SELECT substr(sv.datum, 1, 7) AS mjesec,
           COUNT(*) AS servisa,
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

export async function otkaziTermin(id: number) {
  const d = await db();
  await d.execute("UPDATE termin SET status = 'otkazan' WHERE id = $1 AND status = 'zakazan'", [id]);
}
