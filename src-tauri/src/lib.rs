use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

/// Shema baze — prema README (design_handoff_servisna_knjiga v3, „Model podataka“).
/// Novac se čuva kao REAL u KM, datumi kao ISO tekst (YYYY-MM-DD).
const SHEMA_V1: &str = r#"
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
const SHEMA_V2: &str = r#"
ALTER TABLE stavka ADD COLUMN kratko TEXT;
ALTER TABLE stavka ADD COLUMN zadana_kolicina REAL NOT NULL DEFAULT 1;
"#;

mod komande;
mod sistem;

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
        .invoke_handler(tauri::generate_handler![
            komande::dodaj_klijenta,
            komande::sacuvaj_servis,
            komande::oznaci_placenu,
            komande::storniraj_fakturu,
            komande::obrisi_klijenta,
            komande::obrisi_upis,
            komande::upisi_uplate,
            komande::sacuvaj_cijene,
            sistem::hash_lozinke,
            sistem::provjeri_lozinku,
            sistem::lista_stampaca,
            sistem::zadani_folder_kopija,
            sistem::napravi_kopiju,
            sistem::lista_kopija,
            sistem::vrati_kopiju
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
