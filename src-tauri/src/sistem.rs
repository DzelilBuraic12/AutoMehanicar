//! Sistemske stvari iz Postavki: lozinka (argon2), štampači, rezervne kopije baze.

use std::path::{Path, PathBuf};

use argon2::{
    password_hash::{PasswordHasher, PasswordVerifier},
    Argon2,
};
use serde::Serialize;
use sqlx::{Pool, Sqlite};
use tauri::{AppHandle, Manager};
use tauri_plugin_store::StoreExt;

use crate::komande::bazen;

type Rezultat<T> = Result<T, String>;

// ───────────── Lozinka ─────────────
// Čuva se samo argon2 hash (PHC string) u postavke.json — nikad sama lozinka.

#[tauri::command]
pub fn hash_lozinke(lozinka: String) -> Rezultat<String> {
    if lozinka.chars().count() < 4 {
        return Err("Lozinka mora imati najmanje 4 znaka.".into());
    }
    Argon2::default()
        .hash_password(lozinka.as_bytes())
        .map(|h| h.to_string())
        .map_err(|e| format!("Lozinka se ne može sačuvati: {e}"))
}

#[tauri::command]
pub fn provjeri_lozinku(lozinka: String, hash: String) -> bool {
    Argon2::default().verify_password(lozinka.as_bytes(), hash.as_str()).is_ok()
}

// ───────────── Štampači ─────────────

#[derive(Serialize)]
pub struct Stampac {
    naziv: String,
    sistemski_naziv: String,
    zadani: bool,
    /// spreman | offline | pauziran | stampa | nepoznato
    stanje: &'static str,
}

/// Štampači instalirani u sistemu (Windows: winspool, macOS: CUPS).
#[tauri::command]
pub async fn lista_stampaca() -> Rezultat<Vec<Stampac>> {
    tauri::async_runtime::spawn_blocking(|| {
        printers::get_printers()
            .into_iter()
            .map(|p| Stampac {
                naziv: p.name,
                sistemski_naziv: p.system_name,
                zadani: p.is_default,
                stanje: match p.state {
                    printers::common::base::printer::PrinterState::READY => "spreman",
                    printers::common::base::printer::PrinterState::OFFLINE => "offline",
                    printers::common::base::printer::PrinterState::PAUSED => "pauziran",
                    printers::common::base::printer::PrinterState::PRINTING => "stampa",
                    _ => "nepoznato",
                },
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

// ───────────── Rezervne kopije ─────────────
// Kopija = `VACUUM INTO` (konzistentna kopija cijele baze, i dok aplikacija radi).
// Naziv: „Servisna knjiga 2026-11-28 08-12-05 pokretanje.db“. Čuva se zadnjih 30.

pub const PREFIKS: &str = "Servisna knjiga ";
const CUVAJ_KOPIJA: usize = 30;
const TABELE: [&str; 9] = ["klijent", "vozilo", "faktura", "servis", "stavka", "servis_stavka", "uplata", "podsjetnik", "termin"];

#[derive(Serialize, Debug, Clone)]
pub struct Kopija {
    pub putanja: String,
    /// "2026-11-28 08:12"
    pub vrijeme: String,
    /// pokretanje | zatvaranje | rucna | prije-vracanja
    pub vrsta: String,
}

/// Zadani folder: Dokumenti/Servisna knjiga/Kopije
fn zadani_folder(app: &AppHandle) -> Rezultat<PathBuf> {
    let dok = app.path().document_dir().map_err(|e| e.to_string())?;
    Ok(dok.join("Servisna knjiga").join("Kopije"))
}

/// Folder iz postavki (`folder_kopija`), ili zadani.
fn folder_kopija(app: &AppHandle) -> Rezultat<PathBuf> {
    let izabran = app
        .store("postavke.json")
        .ok()
        .and_then(|s| s.get("folder_kopija"))
        .and_then(|v| v.as_str().map(PathBuf::from))
        .filter(|p| !p.as_os_str().is_empty());
    match izabran {
        Some(p) => Ok(p),
        None => zadani_folder(app),
    }
}

#[tauri::command]
pub fn zadani_folder_kopija(app: AppHandle) -> Rezultat<String> {
    Ok(zadani_folder(&app)?.to_string_lossy().into_owned())
}

pub async fn napravi_kopiju_u(pool: &Pool<Sqlite>, folder: &Path, vrsta: &str) -> Rezultat<Kopija> {
    std::fs::create_dir_all(folder).map_err(|e| format!("Folder za kopije nije dostupan ({}): {e}", folder.display()))?;
    let vrijeme: String = sqlx::query_scalar("SELECT strftime('%Y-%m-%d %H-%M-%S', 'now', 'localtime')")
        .fetch_one(pool)
        .await
        .map_err(|e| e.to_string())?;
    let mut putanja = folder.join(format!("{PREFIKS}{vrijeme} {vrsta}.db"));
    let mut n = 2;
    while putanja.exists() {
        putanja = folder.join(format!("{PREFIKS}{vrijeme} {vrsta} ({n}).db"));
        n += 1;
    }
    sqlx::query("VACUUM INTO ?")
        .bind(putanja.to_string_lossy().into_owned())
        .execute(pool)
        .await
        .map_err(|e| format!("Kopija nije napravljena: {e}"))?;
    ocisti_stare(folder);
    procitaj_kopiju(&putanja).ok_or_else(|| "Kopija nije napravljena.".into())
}

fn procitaj_kopiju(p: &Path) -> Option<Kopija> {
    let ime = p.file_name()?.to_str()?;
    let ostatak = ime.strip_prefix(PREFIKS)?.strip_suffix(".db")?;
    // "2026-11-28 08-12-05 pokretanje" (+ eventualno " (2)")
    let datum = ostatak.get(0..10)?;
    let sat = ostatak.get(11..19)?;
    let vrsta = ostatak.get(20..)?.split(" (").next()?.to_string();
    Some(Kopija {
        putanja: p.to_string_lossy().into_owned(),
        vrijeme: format!("{datum} {}", sat.get(0..5)?.replace('-', ":")),
        vrsta,
    })
}

pub fn kopije_u(folder: &Path) -> Vec<Kopija> {
    let mut v: Vec<Kopija> = std::fs::read_dir(folder)
        .map(|d| d.filter_map(|e| e.ok()).filter_map(|e| procitaj_kopiju(&e.path())).collect())
        .unwrap_or_default();
    // Naziv počinje datumom i satom → sortiranje po putanji je hronološko.
    v.sort_by(|a, b| b.putanja.cmp(&a.putanja));
    v
}

fn ocisti_stare(folder: &Path) {
    for k in kopije_u(folder).into_iter().skip(CUVAJ_KOPIJA) {
        let _ = std::fs::remove_file(&k.putanja);
    }
}

/// Vraća podatke iz kopije u otvorenu bazu: sve tabele se zamijene u jednoj transakciji.
/// Kopiraju se samo kolone koje postoje u obje baze (kopija može biti iz starije verzije).
pub async fn vrati_kopiju_u(pool: &Pool<Sqlite>, putanja: &str) -> Rezultat<()> {
    let mut c = pool.acquire().await.map_err(|e| e.to_string())?;
    sqlx::query("ATTACH DATABASE ? AS kopija")
        .bind(putanja)
        .execute(&mut *c)
        .await
        .map_err(|e| format!("Kopija se ne može otvoriti: {e}"))?;

    let rez: Rezultat<()> = async {
        let ima: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM kopija.sqlite_master WHERE type = 'table' AND name = 'klijent'")
            .fetch_one(&mut *c)
            .await
            .map_err(|e| e.to_string())?;
        if ima == 0 {
            return Err("Ovo nije kopija servisne knjige.".into());
        }
        sqlx::query("BEGIN IMMEDIATE").execute(&mut *c).await.map_err(|e| e.to_string())?;
        sqlx::query("PRAGMA defer_foreign_keys = ON").execute(&mut *c).await.map_err(|e| e.to_string())?;
        for t in TABELE {
            let kolone: Vec<String> = sqlx::query_scalar(
                "SELECT m.name FROM pragma_table_info(?1) m
                 WHERE m.name IN (SELECT name FROM pragma_table_info(?1, 'kopija'))",
            )
            .bind(t)
            .fetch_all(&mut *c)
            .await
            .map_err(|e| e.to_string())?;
            sqlx::query(&format!("DELETE FROM main.{t}")).execute(&mut *c).await.map_err(|e| e.to_string())?;
            if !kolone.is_empty() {
                let k = kolone.join(", ");
                sqlx::query(&format!("INSERT INTO main.{t} ({k}) SELECT {k} FROM kopija.{t}"))
                    .execute(&mut *c)
                    .await
                    .map_err(|e| e.to_string())?;
            }
        }
        sqlx::query("COMMIT").execute(&mut *c).await.map_err(|e| e.to_string())?;
        Ok(())
    }
    .await;

    if rez.is_err() {
        let _ = sqlx::query("ROLLBACK").execute(&mut *c).await;
    }
    let _ = sqlx::query("DETACH DATABASE kopija").execute(&mut *c).await;
    rez.map_err(|e| format!("Vraćanje nije uspjelo, podaci su ostali kakvi su bili. ({e})"))
}

#[tauri::command]
pub async fn napravi_kopiju(app: AppHandle, vrsta: String) -> Rezultat<Kopija> {
    let pool = bazen(&app).await?;
    napravi_kopiju_u(&pool, &folder_kopija(&app)?, &vrsta).await
}

#[tauri::command]
pub fn lista_kopija(app: AppHandle) -> Rezultat<Vec<Kopija>> {
    Ok(kopije_u(&folder_kopija(&app)?))
}

/// Prije vraćanja automatski se pravi kopija trenutnog stanja.
#[tauri::command]
pub async fn vrati_kopiju(app: AppHandle, putanja: String) -> Rezultat<()> {
    let pool = bazen(&app).await?;
    let folder = folder_kopija(&app)?;
    if !Path::new(&putanja).starts_with(&folder) {
        return Err("Kopija nije iz foldera za kopije.".into());
    }
    napravi_kopiju_u(&pool, &folder, "prije-vracanja").await?;
    vrati_kopiju_u(&pool, &putanja).await
}

/// Automatska kopija pri zatvaranju prozora (poziva se iz lib.rs). Greške se samo ispisuju.
pub fn kopija_pri_zatvaranju(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::block_on(async move {
        let rez = async {
            let pool = bazen(&app).await?;
            napravi_kopiju_u(&pool, &folder_kopija(&app)?, "zatvaranje").await
        }
        .await;
        if let Err(e) = rez {
            eprintln!("Kopija pri zatvaranju nije napravljena: {e}");
        }
    });
}

#[cfg(test)]
mod testovi {
    use super::*;
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

    fn privremeni_folder(ime: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("servisna-knjiga-test-{ime}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    async fn baza_u(folder: &Path) -> Pool<Sqlite> {
        let opts = SqliteConnectOptions::new().filename(folder.join("knjiga.db")).create_if_missing(true);
        let pool = SqlitePoolOptions::new().max_connections(3).connect_with(opts).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V1).execute(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V2).execute(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V4).execute(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V5).execute(&pool).await.unwrap();
        pool
    }

    #[test]
    fn lozinka_hash_i_provjera() {
        let h = hash_lozinke("1234".into()).unwrap();
        assert!(h.starts_with("$argon2"));
        assert!(!h.contains("1234"));
        assert!(provjeri_lozinku("1234".into(), h.clone()));
        assert!(!provjeri_lozinku("4321".into(), h));
        assert!(hash_lozinke("123".into()).is_err());
    }

    #[tokio::test]
    async fn kopija_i_vracanje() {
        let dir = privremeni_folder("kopija");
        let pool = baza_u(&dir).await;
        sqlx::query("INSERT INTO klijent (ime) VALUES ('Prije kopije')").execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO vozilo (klijent_id, registracija, model) VALUES (1, 'A12-B-345', 'Golf')").execute(&pool).await.unwrap();

        let kopije = dir.join("Kopije");
        let k = napravi_kopiju_u(&pool, &kopije, "rucna").await.unwrap();
        assert_eq!(k.vrsta, "rucna");
        assert_eq!(kopije_u(&kopije).len(), 1);

        // poslije kopije: novi klijent i obrisano vozilo
        sqlx::query("INSERT INTO klijent (ime) VALUES ('Poslije kopije')").execute(&pool).await.unwrap();
        sqlx::query("DELETE FROM vozilo").execute(&pool).await.unwrap();

        vrati_kopiju_u(&pool, &k.putanja).await.unwrap();
        let imena: Vec<String> = sqlx::query_scalar("SELECT ime FROM klijent ORDER BY id").fetch_all(&pool).await.unwrap();
        assert_eq!(imena, vec!["Prije kopije"]);
        let vozila: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM vozilo").fetch_one(&pool).await.unwrap();
        assert_eq!(vozila, 1);

        // pogrešan fajl → greška, podaci ostaju
        std::fs::write(dir.join("nije-baza.db"), b"nesto").unwrap();
        assert!(vrati_kopiju_u(&pool, &dir.join("nije-baza.db").to_string_lossy()).await.is_err());
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM klijent").fetch_one(&pool).await.unwrap();
        assert_eq!(n, 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn cuva_se_zadnjih_30() {
        let dir = privremeni_folder("ciscenje");
        let pool = baza_u(&dir).await;
        let kopije = dir.join("Kopije");
        std::fs::create_dir_all(&kopije).unwrap();
        for i in 0..35 {
            std::fs::write(kopije.join(format!("{PREFIKS}2026-01-{:02} 08-00-00 pokretanje.db", i % 28 + 1)), b"").unwrap();
            std::fs::write(kopije.join(format!("{PREFIKS}2025-12-{:02} 08-00-{:02} zatvaranje.db", i % 28 + 1, i)), b"").unwrap();
        }
        napravi_kopiju_u(&pool, &kopije, "rucna").await.unwrap();
        let ostale = kopije_u(&kopije);
        assert_eq!(ostale.len(), 30);
        assert_eq!(ostale[0].vrsta, "rucna", "najnovija je upravo napravljena");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
