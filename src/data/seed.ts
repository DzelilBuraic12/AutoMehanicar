// Primjer-podaci iz prototipa (Servisna knjiga v3: K, V, SERV, FS, POD, S, INV111, INV112).
// Ubacuju se SAMO u razvoju i samo u praznu bazu — prava aplikacija kreće prazna.
import { db } from "./db";

type Red = (string | number | null)[];

const K: Red[] = [
  [1, "Emir Hodžić", "061 234 567", "Viteška 14, 74250 Maglaj", "Najbolje zvati poslije 16 h. Ima i Caddy za firmu.", "2019-01-01"],
  [2, "Amra Begić", "062 118 904", "Liješnica b.b., 74250 Maglaj", "", "2021-01-01"],
  [3, "Senad Mehmedović", "063 445 210", "Novi Šeher b.b., 74250 Maglaj", "", "2018-01-01"],
  [4, "Jasmin Čolić", "061 902 331", "Misurići b.b., 74250 Maglaj", "", "2020-01-01"],
  [5, "Nermina Avdić", "062 557 018", "Prijeko 22, 74250 Maglaj", "", "2022-01-01"],
  [6, "Haris Delić", "061 330 772", "Kosova b.b., 74250 Maglaj", "", "2019-01-01"],
  [7, "Mirza Selimović", "063 781 456", "Stjepana Radića 5, 72230 Žepče", "", "2023-01-01"],
  [8, "Drvo-Prom d.o.o.", "032 465 120", "Industrijska zona b.b., 74250 Maglaj", "Fakture žiralno, rok 15 dana. Za sve pitati Mehmeda.", "2017-01-01"],
  [9, "Dragan Petrović", "065 214 889", "Kralja Petra I 31, 74000 Doboj", "", "2024-01-01"],
  [10, "Ivana Jurić", "063 600 145", "Zenička 9, 72230 Žepče", "", "2020-01-01"],
  [11, "Kenan Mujić", "061 447 093", "Aleja ljiljana 3, 74250 Maglaj", "", "2016-01-01"],
  [12, "Lejla Husić", "061 158 620", "Bočinja b.b., 74250 Maglaj", "", "2022-01-01"],
  [13, "Adnan Smajlović", "062 904 512", "Alije Izetbegovića 40, 72220 Zavidovići", "", "2021-01-01"],
];

// id, klijent, reg, model, godište, šasija, motor, km, prosjek km/god
const V: Red[] = [
  [1, 1, "A12-B-345", "VW Golf 7 1.6 TDI", 2015, "WVWZZZAUZFW123456", "1.6 TDI · 77 kW · dizel", 188950, 16000],
  [2, 1, "A12-K-778", "VW Caddy 2.0 TDI", 2019, "WV2ZZZ2KZKX045612", "2.0 TDI · 75 kW · dizel", 96100, 21000],
  [3, 2, "K45-E-218", "Škoda Octavia 2.0 TDI", 2017, "TMBJG7NE5H0123987", "2.0 TDI · 110 kW · dizel", 142300, 14000],
  [4, 3, "J07-M-901", "Renault Clio 1.5 dCi", 2012, "VF1BR1F0H45678123", "1.5 dCi · 66 kW · dizel", 231050, 12000],
  [5, 4, "T33-O-552", "Opel Astra J 1.7 CDTI", 2011, "W0LPE6EB2BG061234", "1.7 CDTI · 81 kW · dizel", 244880, 15000],
  [6, 5, "E19-K-640", "Peugeot 308 1.6 HDi", 2014, "VF34C9HR8ES051122", "1.6 HDi · 68 kW · dizel", 152400, 11000],
  [7, 6, "M88-A-127", "Toyota Corolla 1.4 D-4D", 2010, "SB1KV56E30F012345", "1.4 D-4D · 66 kW · dizel", 221400, 25000],
  [8, 7, "A54-T-883", "Audi A4 2.0 TDI", 2013, "WAUZZZ8K7DA098765", "2.0 TDI · 105 kW · dizel", 205610, 18000],
  [9, 8, "K21-J-406", "VW Passat B8 2.0 TDI", 2016, "WVWZZZ3CZGE098765", "2.0 TDI · 110 kW · dizel", 312940, 38000],
  [10, 9, "O90-E-215", "Dacia Logan 1.0 SCe", 2018, "UU14SDAB456123789", "1.0 SCe · 54 kW · benzin", 87300, 10000],
  [11, 10, "E62-M-370", "Fiat Punto 1.2", 2009, "ZFA19900001234567", "1.2 · 48 kW · benzin", 176540, 9000],
  [12, 11, "T15-A-904", "Mercedes-Benz C 220 CDI", 2008, "WDD2040081A123456", "2.2 CDI · 125 kW · dizel", 298100, 17000],
  [13, 12, "M40-O-662", "Hyundai i30 1.6 CRDi", 2016, "TMAD381UAGJ012345", "1.6 CRDi · 81 kW · dizel", 151020, 15000],
  [14, 13, "J73-K-519", "Ford Focus 1.6 TDCi", 2013, "WF0LXXGCBLDA12345", "1.6 TDCi · 85 kW · dizel", 199400, 19000],
  [15, 13, "A08-E-237", "Kia Ceed 1.4", 2020, "U5YH2511AML012345", "1.4 · 73 kW · benzin", 64900, 11000],
  [16, 8, "K21-J-407", "Škoda Superb 2.0 TDI", 2019, "TMBJJ7NP4K7012345", "2.0 TDI · 140 kW · dizel", 241300, 45000],
  [17, 8, "K38-T-120", "VW Transporter T6 2.0 TDI", 2018, "WV1ZZZ7HZJH112233", "2.0 TDI · 110 kW · dizel", 276500, 40000],
];

// id, šifra, naziv, vrsta, jm, cijena, interval_mj, interval_km, razlog,
// česta (redoslijed brze pilule, 0 = nije), kratki naziv pilule, zadana količina
const S: Red[] = [
  [1, "001", "Zamjena motornog ulja i filtera", "rad", "usl.", 25, 12, 10000, "Ulje + filteri", 1, "Zamjena ulja", 1],
  [2, "002", "Zamjena filtera zraka i kabine", "rad", "usl.", 10, null, null, null, 0, null, 1],
  [3, "003", "Zamjena kočionih pločica (osovina)", "rad", "usl.", 30, null, null, null, 7, "Rad na kočnicama", 1],
  [4, "004", "Zamjena zupčastog remena", "rad", "usl.", 150, 60, 90000, "Zupčasti remen", 0, null, 1],
  [5, "005", "Kompjuterska dijagnostika", "rad", "usl.", 30, null, null, null, 9, "Dijagnostika", 1],
  [6, "006", "Montaža i balansiranje guma (4 kom)", "rad", "usl.", 60, 6, null, "Zamjena guma", 0, null, 1],
  [7, "007", "Punjenje klime", "rad", "usl.", 70, 24, null, "Servis klime", 0, null, 1],
  [8, "008", "Radni sat mehaničara", "rad", "h", 35, null, null, null, 10, "Radni sat", 1],
  [9, "101", "Motorno ulje 5W-30", "dio", "l", 14, null, null, null, 2, "Ulje 5W-30", 4.5],
  [10, "102", "Motorno ulje 10W-40", "dio", "l", 9.5, null, null, null, 0, null, 4],
  [11, "103", "Filter ulja", "dio", "kom", 18, null, null, null, 3, "Filter ulja", 1],
  [12, "104", "Filter zraka", "dio", "kom", 24, null, null, null, 4, "Filter zraka", 1],
  [13, "105", "Filter kabine (polen)", "dio", "kom", 22, null, null, null, 5, "Filter kabine", 1],
  [14, "106", "Filter goriva", "dio", "kom", 35, null, null, null, 0, null, 1],
  [15, "107", "Kočione pločice prednje (set)", "dio", "set", 65, null, null, null, 6, "Pločice prednje", 1],
  [16, "108", "Kočiona tečnost DOT4", "dio", "l", 12, 24, null, "Kočiona tečnost", 8, "Kočiona tečnost", 1],
  [17, "109", "Antifriz G12", "dio", "l", 8, null, null, null, 0, null, 1],
  [18, "110", "Brtva čepa kartera", "dio", "kom", 2, null, null, null, 0, null, 1],
  [19, "111", "Metlice brisača (par)", "dio", "par", 28, null, null, null, 0, null, 1],
  [20, "112", "Kočioni diskovi prednji (par)", "dio", "par", 110, null, null, null, 0, null, 1],
];

// datum, vozilo, opis, km, iznos, faktura "NNN/GGGG" | null
const SERV: [string, number, string, number, number, string | null][] = [
  ["2026-11-23", 1, "Ulje i filteri, filter zraka i kabine", 188950, 191.88, "112/2026"],
  ["2026-11-21", 9, "Veliki servis, remen dodatnih uređaja", 312940, 486.72, "111/2026"],
  ["2026-11-20", 14, "Zamjena akumulatora", 199400, 198.9, "110/2026"],
  ["2026-11-18", 13, "Zimske gume: montaža i balansiranje", 151020, 70.2, "109/2026"],
  ["2026-11-18", 17, "Kočione pločice i diskovi zadnji", 276500, 224.64, "108/2026"],
  ["2026-11-15", 11, "Dijagnostika, svjećice", 176540, 81.9, "107/2026"],
  ["2026-11-13", 15, "Mali servis", 64900, 163.8, "106/2026"],
  ["2026-11-11", 3, "Amortizeri naprijed", 142300, 421.2, "105/2026"],
  ["2026-11-07", 10, "Ulje i filteri", 87300, 128.7, "104/2026"],
  ["2026-11-05", 4, "Zamjena kvačila", 231050, 655.2, "103/2026"],
  ["2026-11-04", 16, "Ulje i filteri", 241300, 210.6, "102/2026"],
  ["2026-11-02", 12, "Dijagnostika", 298100, 35.1, null],
  ["2026-10-30", 8, "Kočione pločice naprijed, kočiona tečnost", 205610, 312.48, "101/2026"],
  ["2026-10-14", 1, "Kočione pločice i diskovi naprijed", 186420, 287.04, "098/2026"],
  ["2026-09-02", 2, "Ulje i filteri", 96100, 152.1, "079/2026"],
  ["2026-05-12", 1, "Ulje i filteri, filter zraka", 178900, 175.5, "041/2026"],
  ["2026-03-11", 7, "Ulje i filteri, grijači", 221400, 198.9, "019/2026"],
  ["2025-11-20", 1, "Ulje i filteri, filter kabine", 170150, 168.48, "118/2025"],
  ["2025-11-20", 6, "Godišnji servis", 152400, 187.2, "117/2025"],
  ["2025-11-05", 5, "Ulje i filteri", 244880, 134.55, "110/2025"],
  ["2025-08-08", 2, "Klima: punjenje i dezinfekcija", 84300, 93.6, "076/2025"],
  ["2025-06-03", 1, "Zupčasti remen, pumpa vode, termostat", 162300, 702.0, "057/2025"],
  ["2024-11-11", 1, "Ulje i filteri", 151800, 140.4, "109/2024"],
];

// Statusi faktura koji nisu „plaćena gotovinom“: [status, način, već uplaćeno]
const FS: Record<string, [string, string, number]> = {
  "111/2026": ["neplacena", "ziralno", 0],
  "108/2026": ["stornirana", "ziralno", 0],
  "106/2026": ["djelimicno", "kasnije", 100],
  "104/2026": ["neplacena", "kasnije", 0],
  "103/2026": ["djelimicno", "kasnije", 400],
  "102/2026": ["placena", "ziralno", 0],
};

// Detaljne stavke za dvije fakture iz prototipa (ostali servisi dobiju jednu zbirnu stavku).
const STAVKE: Record<string, [string, "rad" | "dio", number, string, number, number | null][]> = {
  "112/2026": [
    ["Zamjena motornog ulja i filtera", "rad", 1, "usl.", 25, 1],
    ["Zamjena filtera zraka i kabine", "rad", 1, "usl.", 10, 2],
    ["Motorno ulje 5W-30", "dio", 4.5, "l", 14, 9],
    ["Filter ulja", "dio", 1, "kom", 18, 11],
    ["Filter zraka", "dio", 1, "kom", 24, 12],
    ["Filter kabine (polen)", "dio", 1, "kom", 22, 13],
    ["Brtva čepa kartera", "dio", 1, "kom", 2, 18],
  ],
  "111/2026": [
    ["Zamjena motornog ulja i filtera", "rad", 1, "usl.", 25, 1],
    ["Motorno ulje 5W-30", "dio", 5.5, "l", 14, 9],
    ["Filter ulja", "dio", 1, "kom", 18, 11],
    ["Filter zraka", "dio", 1, "kom", 24, 12],
    ["Filter goriva", "dio", 1, "kom", 35, 14],
    ["Filter kabine (polen)", "dio", 1, "kom", 22, 13],
    ["Remen dodatnih uređaja", "dio", 1, "kom", 95, null],
    ["Zatezač remena", "dio", 1, "kom", 50, null],
    ["Radni sat mehaničara", "rad", 2, "h", 35, 8],
  ],
};

// vozilo, razlog, rok_datum, rok_km
const POD: [number, string, string | null, number | null][] = [
  [5, "Ulje + filteri", "2026-11-05", null],
  [7, "Zupčasti remen", null, 237600],
  [6, "Godišnji servis", "2026-11-20", null],
  [8, "Zimske gume", "2026-11-26", null],
  [16, "Provjera kočionih pločica", "2026-11-28", null],
  [2, "Ulje + filteri", null, 101200],
  [4, "Provjera kvačila (garancija)", "2026-12-02", null],
  [8, "Zupčasti remen + pumpa vode", "2027-01-15", null],
  [4, "Ulje + filteri", null, 241050],
  [10, "Kočiona tečnost", "2027-02-10", null],
  [12, "Antifriz i kočiona tečnost", "2027-03-05", null],
  [13, "Ljetne gume", "2027-04-15", null],
  [15, "Mali servis", "2027-05-13", null],
  [11, "Priprema za tehnički pregled", "2027-05-15", null],
  [3, "Ulje + filteri", null, 152300],
  [17, "Ulje + filteri", null, 286500],
  [1, "Ulje + filteri", "2027-11-23", 198950],
  [1, "Kočiona tečnost", "2027-10-14", null],
  [1, "Zupčasti remen", "2029-06-03", 282300],
];

const sql = (v: string | number | null) =>
  v === null ? "NULL" : typeof v === "number" ? String(v) : `'${v.replace(/'/g, "''")}'`;
const values = (r: Red) => `(${r.map(sql).join(", ")})`;

let uToku: Promise<boolean> | null = null;

/** Ubaci primjer-podatke ako je baza prazna. Vraća true ako je ubacio. Sigurno za više poziva. */
export function ubaciPrimjerPodatke(): Promise<boolean> {
  // React StrictMode u razvoju pokreće efekte dva puta — drugi poziv čeka prvi.
  if (!uToku) uToku = ubaci();
  return uToku;
}

async function ubaci(): Promise<boolean> {
  const d = await db();
  const [{ n }] = await d.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM klijent");
  if (n > 0) return false;

  const q: string[] = ["BEGIN;"];
  q.push(`INSERT INTO klijent (id, ime, telefon, adresa, napomena, klijent_od) VALUES ${K.map(values).join(",\n")};`);
  q.push(`INSERT INTO vozilo (id, klijent_id, registracija, model, godiste, sasija, motor, km, prosjek_km_god) VALUES ${V.map(values).join(",\n")};`);
  // Šifarnik (S) ubacuje migracija v3 u src-tauri/src/lib.rs — ovdje samo ako je prazan.
  const [{ n: stavki }] = await d.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM stavka");
  if (stavki === 0)
    q.push(`INSERT INTO stavka (id, sifra, naziv, vrsta, jm, cijena, interval_mj, interval_km, razlog, cesta, kratko, zadana_kolicina) VALUES ${S.map(values).join(",\n")};`);

  SERV.forEach(([datum, vozilo, opis, km, iznos, fak], i) => {
    const id = i + 1;
    const [status, nacin, uplaceno] = fak ? FS[fak] ?? ["placena", "gotovina", 0] : ["placena", "gotovina", 0];
    q.push(`INSERT INTO servis (id, vozilo_id, datum, km, opis, nacin_placanja) VALUES ${values([id, vozilo, datum, km, opis, nacin])};`);
    const linije = fak && STAVKE[fak];
    if (linije) {
      for (const [o, vr, kol, jm, c, sid] of linije)
        q.push(`INSERT INTO servis_stavka (servis_id, stavka_id, opis, vrsta, kolicina, jm, cijena) VALUES ${values([id, sid, o, vr, kol, jm, c])};`);
    } else {
      // Iznosi u prototipu su upisani sa 17% PDV-a, a prikazuju se bez (osn = iz / 1,17).
      const bezPdv = Math.round((iznos / 1.17) * 100) / 100;
      q.push(`INSERT INTO servis_stavka (servis_id, opis, vrsta, kolicina, jm, cijena) VALUES ${values([id, opis, "rad", 1, "usl.", bezPdv])};`);
    }
    if (fak) {
      const [broj, godina] = fak.split("/").map(Number);
      q.push(`INSERT INTO faktura (id, broj, godina, servis_id, datum, status, nacin_placanja) VALUES ${values([id, broj, godina, id, datum, status, nacin])};`);
      q.push(`UPDATE servis SET faktura_id = ${id} WHERE id = ${id};`);
    }
    if (uplaceno > 0) q.push(`INSERT INTO uplata (servis_id, datum, iznos) VALUES ${values([id, datum, uplaceno])};`);
  });

  q.push(`INSERT INTO podsjetnik (vozilo_id, razlog, rok_datum, rok_km) VALUES ${POD.map(values).join(",\n")};`);
  // Primjer-termini relativno na danas: danas u 10:00, za 3 dana, za 17 dana.
  const za = (n: number) => {
    const t = new Date();
    t.setDate(t.getDate() + n);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  };
  const TERMINI: Red[] = [
    [12, za(0), "10:00", "Dijagnostika — pali lampica motora"],
    [9, za(3), "08:30", "Veliki servis"],
    [11, za(17), null, "Priprema za tehnički pregled"],
  ];
  q.push(`INSERT INTO termin (vozilo_id, datum, vrijeme, opis) VALUES ${TERMINI.map(values).join(",\n")};`);
  q.push("COMMIT;");

  try {
    await d.execute(q.join("\n"));
  } catch (e) {
    await d.execute("ROLLBACK;").catch(() => {});
    throw e;
  }
  return true;
}
