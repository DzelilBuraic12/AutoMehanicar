use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

/// Shema baze — prema README (design_handoff_servisna_knjiga v3, „Model podataka“).
/// Novac se čuva kao REAL u KM, datumi kao ISO tekst (YYYY-MM-DD).
pub const SHEMA_V1: &str = r#"
CREATE TABLE klijent (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    ime         TEXT NOT NULL,
    telefon     TEXT NOT NULL DEFAULT '',
    adresa      TEXT NOT NULL DEFAULT '',
    napomena    TEXT NOT NULL DEFAULT '',
    klijent_od  TEXT NOT NULL DEFAULT (date('now')),
    obrisan_at  TEXT
);

CREATE TABLE vozilo (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    klijent_id      INTEGER NOT NULL REFERENCES klijent(id),
    registracija    TEXT NOT NULL,
    model           TEXT NOT NULL,
    godiste         INTEGER,
    sasija          TEXT NOT NULL DEFAULT '',
    motor           TEXT NOT NULL DEFAULT '',
    km              INTEGER,
    prosjek_km_god  INTEGER,
    obrisan_at      TEXT
);
CREATE INDEX vozilo_klijent ON vozilo(klijent_id);

CREATE TABLE faktura (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    broj            INTEGER NOT NULL,
    godina          INTEGER NOT NULL,
    servis_id       INTEGER NOT NULL,
    datum           TEXT NOT NULL,
    status          TEXT NOT NULL CHECK (status IN ('placena','neplacena','djelimicno','stornirana')),
    nacin_placanja  TEXT NOT NULL,
    storno_at       TEXT,
    UNIQUE (godina, broj)
);

CREATE TABLE servis (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    vozilo_id       INTEGER NOT NULL REFERENCES vozilo(id),
    datum           TEXT NOT NULL,
    km              INTEGER,
    opis            TEXT NOT NULL DEFAULT '',
    nacin_placanja  TEXT NOT NULL CHECK (nacin_placanja IN ('gotovina','ziralno','djelimicno','kasnije')),
    faktura_id      INTEGER REFERENCES faktura(id),
    obrisan_at      TEXT
);
CREATE INDEX servis_vozilo ON servis(vozilo_id);
CREATE INDEX servis_datum ON servis(datum);

CREATE TABLE stavka (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    sifra        TEXT NOT NULL,
    naziv        TEXT NOT NULL,
    vrsta        TEXT NOT NULL CHECK (vrsta IN ('rad','dio')),
    jm           TEXT NOT NULL,
    cijena       REAL NOT NULL DEFAULT 0,
    interval_mj  INTEGER,
    interval_km  INTEGER,
    razlog       TEXT,
    cesta        INTEGER NOT NULL DEFAULT 0,
    obrisan_at   TEXT
);

CREATE TABLE servis_stavka (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    servis_id  INTEGER NOT NULL REFERENCES servis(id),
    stavka_id  INTEGER REFERENCES stavka(id),
    opis       TEXT NOT NULL,
    vrsta      TEXT NOT NULL CHECK (vrsta IN ('rad','dio')),
    kolicina   REAL NOT NULL DEFAULT 1,
    jm         TEXT NOT NULL,
    cijena     REAL NOT NULL
);
CREATE INDEX servis_stavka_servis ON servis_stavka(servis_id);

CREATE TABLE uplata (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    servis_id  INTEGER NOT NULL REFERENCES servis(id),
    datum      TEXT NOT NULL,
    iznos      REAL NOT NULL
);
CREATE INDEX uplata_servis ON uplata(servis_id);

CREATE TABLE podsjetnik (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    vozilo_id          INTEGER NOT NULL REFERENCES vozilo(id),
    razlog             TEXT NOT NULL,
    rok_datum          TEXT,
    rok_km             INTEGER,
    rezultat_poziva    TEXT,
    datum_poziva       TEXT,
    uradjen_servis_id  INTEGER REFERENCES servis(id)
);
CREATE INDEX podsjetnik_vozilo ON podsjetnik(vozilo_id);
"#;

/// Šifarnik: kratki naziv za brze pilule u Novom servisu („+ Zamjena ulja“) i
/// zadana količina (npr. ulje 4,5 l). `cesta` > 0 je redoslijed pilule.
pub const SHEMA_V2: &str = r#"
ALTER TABLE stavka ADD COLUMN kratko TEXT;
ALTER TABLE stavka ADD COLUMN zadana_kolicina REAL NOT NULL DEFAULT 1;
"#;

/// Početni šifarnik (usluge i dijelovi sa cijenama iz prototipa) — ubacuje se SAMO ako je
/// šifarnik prazan, pa nikad ne dira stavke koje je korisnik već upisao. Cijene se mijenjaju
/// u „Stavke i cijene“.
pub const SHEMA_V3: &str = r#"
INSERT INTO stavka (id, sifra, naziv, vrsta, jm, cijena, interval_mj, interval_km, razlog, cesta, kratko, zadana_kolicina)
SELECT * FROM (VALUES
    (1, '001', 'Zamjena motornog ulja i filtera', 'rad', 'usl.', 25, 12, 10000, 'Ulje + filteri', 1, 'Zamjena ulja', 1),
    (2, '002', 'Zamjena filtera zraka i kabine', 'rad', 'usl.', 10, NULL, NULL, NULL, 0, NULL, 1),
    (3, '003', 'Zamjena kočionih pločica (osovina)', 'rad', 'usl.', 30, NULL, NULL, NULL, 7, 'Rad na kočnicama', 1),
    (4, '004', 'Zamjena zupčastog remena', 'rad', 'usl.', 150, 60, 90000, 'Zupčasti remen', 0, NULL, 1),
    (5, '005', 'Kompjuterska dijagnostika', 'rad', 'usl.', 30, NULL, NULL, NULL, 9, 'Dijagnostika', 1),
    (6, '006', 'Montaža i balansiranje guma (4 kom)', 'rad', 'usl.', 60, 6, NULL, 'Zamjena guma', 0, NULL, 1),
    (7, '007', 'Punjenje klime', 'rad', 'usl.', 70, 24, NULL, 'Servis klime', 0, NULL, 1),
    (8, '008', 'Radni sat mehaničara', 'rad', 'h', 35, NULL, NULL, NULL, 10, 'Radni sat', 1),
    (9, '101', 'Motorno ulje 5W-30', 'dio', 'l', 14, NULL, NULL, NULL, 2, 'Ulje 5W-30', 4.5),
    (10, '102', 'Motorno ulje 10W-40', 'dio', 'l', 9.5, NULL, NULL, NULL, 0, NULL, 4),
    (11, '103', 'Filter ulja', 'dio', 'kom', 18, NULL, NULL, NULL, 3, 'Filter ulja', 1),
    (12, '104', 'Filter zraka', 'dio', 'kom', 24, NULL, NULL, NULL, 4, 'Filter zraka', 1),
    (13, '105', 'Filter kabine (polen)', 'dio', 'kom', 22, NULL, NULL, NULL, 5, 'Filter kabine', 1),
    (14, '106', 'Filter goriva', 'dio', 'kom', 35, NULL, NULL, NULL, 0, NULL, 1),
    (15, '107', 'Kočione pločice prednje (set)', 'dio', 'set', 65, NULL, NULL, NULL, 6, 'Pločice prednje', 1),
    (16, '108', 'Kočiona tečnost DOT4', 'dio', 'l', 12, 24, NULL, 'Kočiona tečnost', 8, 'Kočiona tečnost', 1),
    (17, '109', 'Antifriz G12', 'dio', 'l', 8, NULL, NULL, NULL, 0, NULL, 1),
    (18, '110', 'Brtva čepa kartera', 'dio', 'kom', 2, NULL, NULL, NULL, 0, NULL, 1),
    (19, '111', 'Metlice brisača (par)', 'dio', 'par', 28, NULL, NULL, NULL, 0, NULL, 1),
    (20, '112', 'Kočioni diskovi prednji (par)', 'dio', 'par', 110, NULL, NULL, NULL, 0, NULL, 1)
)
WHERE NOT EXISTS (SELECT 1 FROM stavka);
"#;

/// Zakazani termini: ko kad dolazi na servis. Vezani za vozilo (vlasnik se zna preko vozila).
/// status: zakazan → dosao (upisan servis) ili otkazan.
pub const SHEMA_V4: &str = r#"
CREATE TABLE termin (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    vozilo_id     INTEGER NOT NULL REFERENCES vozilo(id),
    datum         TEXT NOT NULL,
    vrijeme       TEXT,
    opis          TEXT NOT NULL DEFAULT '',
    podsjetnik_id INTEGER REFERENCES podsjetnik(id),
    status        TEXT NOT NULL DEFAULT 'zakazan' CHECK (status IN ('zakazan','dosao','otkazan')),
    servis_id     INTEGER REFERENCES servis(id),
    kreiran_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX termin_datum ON termin(datum);
CREATE INDEX termin_vozilo ON termin(vozilo_id);
"#;

/// Izdana faktura pamti kupca, vozilo i podatke firme u trenutku izdavanja (kasnija izmjena
/// klijenta ili Postavki je ne mijenja). Postojeće fakture dobiju današnje podatke.
/// Podsjetnik pamti servis iz kojeg je nastao (storno/brisanje servisa ga poništava).
pub const SHEMA_V5: &str = r#"
ALTER TABLE faktura ADD COLUMN kupac_ime TEXT;
ALTER TABLE faktura ADD COLUMN kupac_adresa TEXT;
ALTER TABLE faktura ADD COLUMN registracija TEXT;
ALTER TABLE faktura ADD COLUMN model TEXT;
ALTER TABLE faktura ADD COLUMN firma TEXT;
ALTER TABLE podsjetnik ADD COLUMN iz_servisa_id INTEGER REFERENCES servis(id);

UPDATE faktura SET
    kupac_ime    = (SELECT k.ime FROM servis s JOIN vozilo v ON v.id = s.vozilo_id JOIN klijent k ON k.id = v.klijent_id WHERE s.id = faktura.servis_id),
    kupac_adresa = (SELECT k.adresa FROM servis s JOIN vozilo v ON v.id = s.vozilo_id JOIN klijent k ON k.id = v.klijent_id WHERE s.id = faktura.servis_id),
    registracija = (SELECT v.registracija FROM servis s JOIN vozilo v ON v.id = s.vozilo_id WHERE s.id = faktura.servis_id),
    model        = (SELECT v.model FROM servis s JOIN vozilo v ON v.id = s.vozilo_id WHERE s.id = faktura.servis_id);
"#;

/// Historija: servis pamti ko je bio vlasnik vozila u trenutku servisa. Kad se vozilo proda,
/// stari servisi (i dug) ostaju kod starog vlasnika, a servisna knjiga vozila ide sa vozilom.
/// Postojeći servisi dobiju sadašnjeg vlasnika; trigger to radi i za svaki novi servis upisan bez
/// vlasnika (vraćena starija kopija, primjer-podaci), pa upiti mogu koristiti indeks na klijent_id.
pub const SHEMA_V6: &str = r#"
ALTER TABLE servis ADD COLUMN klijent_id INTEGER REFERENCES klijent(id);
UPDATE servis SET klijent_id = (SELECT klijent_id FROM vozilo WHERE vozilo.id = servis.vozilo_id);
CREATE INDEX servis_klijent ON servis(klijent_id);
CREATE TRIGGER servis_vlasnik AFTER INSERT ON servis WHEN NEW.klijent_id IS NULL
BEGIN
    UPDATE servis SET klijent_id = (SELECT klijent_id FROM vozilo WHERE id = NEW.vozilo_id) WHERE id = NEW.id;
END;
CREATE INDEX faktura_servis ON faktura(servis_id);
CREATE INDEX termin_status ON termin(status);
"#;

/// Podsjetnik se može obrisati iz Obavijesti (npr. klijent kasni mjesecima, ne dolazi više).
/// Obrisan nestaje iz Obavijesti, Pregleda, Termina i „Sljedeće na redu“, a ostaje u historiji
/// vozila („Obrisani podsjetnici“) odakle se može vratiti.
pub const SHEMA_V7: &str = r#"
ALTER TABLE podsjetnik ADD COLUMN obrisan_at TEXT;
"#;

/// Poslije storna plaćene fakture: kad je i koliko novca vraćeno kupcu (ide i u izvještaj za knjigovođu).
pub const SHEMA_V8: &str = r#"
ALTER TABLE faktura ADD COLUMN povrat_datum TEXT;
ALTER TABLE faktura ADD COLUMN povrat_iznos REAL;
"#;

/// Stavka servisa ima svoj iznos: od verzije 0.4 upisana cijena je cijena cijele stavke (količina
/// je samo informacija i ne množi cijenu). Stare stavke dobiju iznos = količina × cijena, pa se
/// stare fakture ne mijenjaju. Upis bez iznosa (vraćena starija kopija) ga dobije isto tako.
/// Faktura dobija napomenu (npr. garancija). Ručno upisane stavke iz starih servisa ulaze u cjenovnik.
pub const SHEMA_V9: &str = r#"
ALTER TABLE servis_stavka ADD COLUMN iznos REAL;
UPDATE servis_stavka SET iznos = kolicina * cijena;
CREATE TRIGGER servis_stavka_iznos AFTER INSERT ON servis_stavka WHEN NEW.iznos IS NULL
BEGIN
    UPDATE servis_stavka SET iznos = NEW.kolicina * NEW.cijena WHERE id = NEW.id;
END;
ALTER TABLE faktura ADD COLUMN napomena TEXT;

WITH zadnje AS (
    SELECT ss.opis, ss.vrsta, ss.jm, ss.cijena,
           ROW_NUMBER() OVER (PARTITION BY LOWER(TRIM(ss.opis)) ORDER BY ss.id DESC) AS rn
    FROM servis_stavka ss JOIN servis s ON s.id = ss.servis_id AND s.obrisan_at IS NULL
    WHERE ss.stavka_id IS NULL AND TRIM(ss.opis) <> ''
),
nove AS (
    SELECT z.*, ROW_NUMBER() OVER (ORDER BY z.opis) AS n FROM zadnje z
    WHERE z.rn = 1 AND NOT EXISTS
        (SELECT 1 FROM stavka st WHERE st.obrisan_at IS NULL AND LOWER(TRIM(st.naziv)) = LOWER(TRIM(z.opis)))
)
INSERT INTO stavka (sifra, naziv, vrsta, jm, cijena)
SELECT printf('%03d', (SELECT MAX(COALESCE(MAX(CAST(sifra AS INTEGER)), 0), 100) FROM stavka) + n),
       TRIM(opis), vrsta, jm, cijena
FROM nove;
"#;

/// Servisi bez zapamćenog vlasnika (vraćena kopija iz starije verzije, primjer-podaci) dobiju
/// sadašnjeg vlasnika vozila.
pub const POPUNI_VLASNIKA_SERVISA: &str =
    "UPDATE servis SET klijent_id = (SELECT klijent_id FROM vozilo WHERE vozilo.id = servis.vozilo_id) WHERE klijent_id IS NULL";

pub mod izvoz;
pub mod komande;
pub mod sistem;
pub mod stampa;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migracije = vec![
        Migration {
            version: 1,
            description: "pocetna_shema",
            sql: SHEMA_V1,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "stavka_kratko_kolicina",
            sql: SHEMA_V2,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "pocetni_sifarnik",
            sql: SHEMA_V3,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "termini",
            sql: SHEMA_V4,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "faktura_pamti_podatke_podsjetnik_iz_servisa",
            sql: SHEMA_V5,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "servis_pamti_vlasnika",
            sql: SHEMA_V6,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "podsjetnik_obrisan",
            sql: SHEMA_V7,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "faktura_povrat_novca",
            sql: SHEMA_V8,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "iznos_stavke_napomena_fakture",
            sql: SHEMA_V9,
            kind: MigrationKind::Up,
        },
    ];

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(komande::DB_URL, migracije)
                .build(),
        )
        // Nova verzija: kopija baze prije nego što je frontend otvori (i migracije je nadograde).
        .setup(|app| {
            sistem::prenesi_stare_kopije(app.handle());
            sistem::kopija_prije_azuriranja(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            komande::dodaj_klijenta,
            komande::sacuvaj_servis,
            komande::oznaci_placenu,
            komande::storniraj_fakturu,
            komande::obrisi_klijenta,
            komande::obrisi_upis,
            komande::upisi_uplate,
            komande::sacuvaj_cijene,
            komande::zakazi_termin,
            komande::otkazi_termin,
            komande::obrisi_vozilo,
            komande::promijeni_vlasnika,
            komande::obrisi_zadnju_fakturu,
            sistem::hash_lozinke,
            sistem::provjeri_lozinku,
            sistem::lista_stampaca,
            sistem::zadani_folder_kopija,
            sistem::napravi_kopiju,
            sistem::lista_kopija,
            sistem::vrati_kopiju,
            izvoz::izvjestaj_godine,
            izvoz::izvoz_excel,
            stampa::stampaj,
            stampa::sacuvaj_pdf
        ])
        // Automatska rezervna kopija pri zatvaranju prozora.
        .on_window_event(|prozor, dogadjaj| {
            if let tauri::WindowEvent::CloseRequested { .. } = dogadjaj {
                sistem::kopija_pri_zatvaranju(prozor.app_handle());
            }
        })
        .run(tauri::generate_context!())
        .expect("greška pri pokretanju aplikacije");
}

#[cfg(test)]
mod testovi {
    use sqlx::sqlite::SqlitePoolOptions;

    async fn baza() -> sqlx::Pool<sqlx::Sqlite> {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::raw_sql(super::SHEMA_V1).execute(&pool).await.unwrap();
        sqlx::raw_sql(super::SHEMA_V2).execute(&pool).await.unwrap();
        pool
    }

    #[tokio::test]
    async fn pocetni_sifarnik_samo_u_praznu_bazu() {
        let pool = baza().await;
        sqlx::raw_sql(super::SHEMA_V3).execute(&pool).await.unwrap();
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM stavka").fetch_one(&pool).await.unwrap();
        assert_eq!(n, 20);
        let (kratko, kol): (String, f64) = sqlx::query_as("SELECT kratko, zadana_kolicina FROM stavka WHERE sifra = '101'")
            .fetch_one(&pool).await.unwrap();
        assert_eq!((kratko.as_str(), kol), ("Ulje 5W-30", 4.5));
        let pilula: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM stavka WHERE cesta > 0").fetch_one(&pool).await.unwrap();
        assert_eq!(pilula, 10);

        // Baza koja već ima šifarnik ostaje netaknuta.
        let pool2 = baza().await;
        sqlx::query("INSERT INTO stavka (sifra, naziv, vrsta, jm, cijena) VALUES ('001', 'Moja usluga', 'rad', 'usl.', 40)")
            .execute(&pool2).await.unwrap();
        sqlx::raw_sql(super::SHEMA_V3).execute(&pool2).await.unwrap();
        let n2: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM stavka").fetch_one(&pool2).await.unwrap();
        assert_eq!(n2, 1);
    }

    #[tokio::test]
    async fn migracija_v5_nad_postojecim_podacima() {
        let pool = baza().await;
        sqlx::raw_sql(super::SHEMA_V3).execute(&pool).await.unwrap();
        sqlx::raw_sql(super::SHEMA_V4).execute(&pool).await.unwrap();
        sqlx::raw_sql(
            "INSERT INTO klijent (id, ime, telefon, adresa) VALUES (1, 'Emir Hodžić', '061', 'Viteška 14');
             INSERT INTO vozilo (id, klijent_id, registracija, model) VALUES (1, 1, 'A12-B-345', 'VW Golf');
             INSERT INTO servis (id, vozilo_id, datum, opis, nacin_placanja) VALUES (1, 1, '2026-11-01', 'Ulje', 'gotovina');
             INSERT INTO faktura (id, broj, godina, servis_id, datum, status, nacin_placanja) VALUES (1, 1, 2026, 1, '2026-11-01', 'placena', 'gotovina');
             UPDATE servis SET faktura_id = 1;
             INSERT INTO podsjetnik (vozilo_id, razlog, rok_datum) VALUES (1, 'Ulje + filteri', '2027-11-01');",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::raw_sql(super::SHEMA_V5).execute(&pool).await.unwrap();
        let f: (String, String, String, String, Option<String>) =
            sqlx::query_as("SELECT kupac_ime, kupac_adresa, registracija, model, firma FROM faktura WHERE id = 1")
                .fetch_one(&pool).await.unwrap();
        assert_eq!(
            f,
            ("Emir Hodžić".into(), "Viteška 14".into(), "A12-B-345".into(), "VW Golf".into(), None)
        );
        let iz: Option<i64> = sqlx::query_scalar("SELECT iz_servisa_id FROM podsjetnik").fetch_one(&pool).await.unwrap();
        assert_eq!(iz, None);

        // v6: postojeći servis dobije sadašnjeg vlasnika
        sqlx::raw_sql(super::SHEMA_V6).execute(&pool).await.unwrap();
        let k: Option<i64> = sqlx::query_scalar("SELECT klijent_id FROM servis WHERE id = 1").fetch_one(&pool).await.unwrap();
        assert_eq!(k, Some(1));
        sqlx::query("INSERT INTO servis (vozilo_id, datum, nacin_placanja) VALUES (1, '2026-11-02', 'gotovina')")
            .execute(&pool).await.unwrap();
        sqlx::query(super::POPUNI_VLASNIKA_SERVISA).execute(&pool).await.unwrap();
        let bez: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM servis WHERE klijent_id IS NULL").fetch_one(&pool).await.unwrap();
        assert_eq!(bez, 0);
    }
}
