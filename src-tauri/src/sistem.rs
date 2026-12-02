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
// Kopija = `VACUUM INTO` (konzistentna kopija cijele baze, i dok aplikacija radi), plus tabela
// `postavke_kopija` sa Postavkama (podaci firme, lozinka…), da se na novom računaru vrati sve.
// Naziv: „Servisna knjiga 2026-11-28 08-12-05 pokretanje.db“.
// Ista kopija ide i u drugi folder (USB stik) ako je podešen i priključen.
// Čuva se zadnjih CUVAJ_ZADNJIH, od starijih po jedna (najnovija) za svaki dan unazad CUVAJ_DANA dana,
// i zauvijek po jedna (najnovija) za svaki mjesec.

pub const PREFIKS: &str = "Servisna knjiga ";
const CUVAJ_ZADNJIH: usize = 20;
const CUVAJ_DANA: i64 = 60;
/// Postavke koje se ne prenose na drugi računar (putanje, štampač, „zapamćen računar“).
const POSTAVKE_SAMO_OVDJE: [&str; 4] = ["folder_kopija", "folder_kopija_usb", "stampac", "zapamcen_racunar"];
const TABELE: [&str; 9] = ["klijent", "vozilo", "faktura", "servis", "stavka", "servis_stavka", "uplata", "podsjetnik", "termin"];

#[derive(Serialize, Debug, Clone)]
pub struct Kopija {
    pub putanja: String,
    /// "2026-11-28 08:12"
    pub vrijeme: String,
    /// pokretanje | zatvaranje | rucna | promjena | prije-vracanja | prije-azuriranja
    pub vrsta: String,
}

#[derive(Serialize, Debug)]
pub struct NapravljenaKopija {
    #[serde(flatten)]
    pub kopija: Kopija,
    /// None = drugi folder (USB) nije podešen; Some(false) = nije priključen / nije uspjelo.
    pub usb: Option<bool>,
}

#[derive(Serialize, Debug)]
pub struct ListaKopija {
    pub glavne: Vec<Kopija>,
    /// None = drugi folder nije podešen.
    pub usb: Option<Vec<Kopija>>,
    pub usb_dostupan: bool,
}

/// Stari zadani folder (do verzije 0.3.4 i dalje na Macu): Dokumenti/Servisna knjiga/Kopije
fn folder_u_dokumentima(app: &AppHandle) -> Rezultat<PathBuf> {
    let dok = app.path().document_dir().map_err(|e| e.to_string())?;
    Ok(dok.join("Servisna knjiga").join("Kopije"))
}

/// Windows: C:\Servisna knjiga\Kopije (lako se nađe, ne zavisi od korisnika).
#[cfg(windows)]
fn folder_na_disku_c() -> PathBuf {
    let disk = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into());
    PathBuf::from(format!("{disk}\\")).join("Servisna knjiga").join("Kopije")
}

/// Zadani folder: na Windowsu C:\Servisna knjiga\Kopije (ako se tu ne može pisati — Dokumenti),
/// na Macu Dokumenti/Servisna knjiga/Kopije.
fn zadani_folder(app: &AppHandle) -> Rezultat<PathBuf> {
    #[cfg(windows)]
    {
        let c = folder_na_disku_c();
        if std::fs::create_dir_all(&c).is_ok() {
            return Ok(c);
        }
    }
    folder_u_dokumentima(app)
}

/// Windows, prvo pokretanje nove verzije: kopije iz starog zadanog foldera (Dokumenti) se
/// prekopiraju u C:\Servisna knjiga\Kopije, da sve bude na jednom mjestu. Stari fajlovi ostaju.
pub fn prenesi_stare_kopije(app: &AppHandle) {
    let (Ok(stari), Ok(novi)) = (folder_u_dokumentima(app), zadani_folder(app)) else { return };
    if stari == novi || !stari.is_dir() {
        return;
    }
    let Ok(fajlovi) = std::fs::read_dir(&stari) else { return };
    let _ = std::fs::create_dir_all(&novi);
    for f in fajlovi.flatten() {
        let cilj = novi.join(f.file_name());
        if f.path().is_file() && !cilj.exists() {
            let _ = std::fs::copy(f.path(), cilj);
        }
    }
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

/// Drugi folder za kopije (USB stik) iz postavki (`folder_kopija_usb`).
fn folder_usb(app: &AppHandle) -> Option<PathBuf> {
    app.store("postavke.json")
        .ok()
        .and_then(|s| s.get("folder_kopija_usb"))
        .and_then(|v| v.as_str().map(PathBuf::from))
        .filter(|p| !p.as_os_str().is_empty())
}

/// Postavke iz postavke.json koje idu u kopiju (bez onih vezanih za ovaj računar).
fn postavke_za_kopiju(app: &AppHandle) -> Option<serde_json::Value> {
    let s = app.store("postavke.json").ok()?;
    let mut m = serde_json::Map::new();
    for (k, v) in s.entries() {
        if !POSTAVKE_SAMO_OVDJE.contains(&k.as_str()) {
            m.insert(k, v);
        }
    }
    Some(serde_json::Value::Object(m))
}

#[tauri::command]
pub fn zadani_folder_kopija(app: AppHandle) -> Rezultat<String> {
    Ok(zadani_folder(&app)?.to_string_lossy().into_owned())
}

pub async fn napravi_kopiju_u(pool: &Pool<Sqlite>, folder: &Path, vrsta: &str) -> Rezultat<Kopija> {
    napravi_kopiju_sa_postavkama(pool, folder, vrsta, None).await
}

pub async fn napravi_kopiju_sa_postavkama(
    pool: &Pool<Sqlite>,
    folder: &Path,
    vrsta: &str,
    postavke: Option<&serde_json::Value>,
) -> Rezultat<Kopija> {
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
    if let Some(serde_json::Value::Object(m)) = postavke {
        upisi_postavke_u_kopiju(&putanja, m).await?;
    }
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

async fn upisi_postavke_u_kopiju(putanja: &Path, m: &serde_json::Map<String, serde_json::Value>) -> Rezultat<()> {
    use sqlx::sqlite::SqliteConnectOptions;
    use sqlx::{ConnectOptions, Connection};
    let mut c = SqliteConnectOptions::new().filename(putanja).connect().await.map_err(|e| e.to_string())?;
    sqlx::query("CREATE TABLE IF NOT EXISTS postavke_kopija (kljuc TEXT PRIMARY KEY, vrijednost TEXT NOT NULL)")
        .execute(&mut c)
        .await
        .map_err(|e| e.to_string())?;
    for (k, v) in m {
        sqlx::query("INSERT OR REPLACE INTO postavke_kopija (kljuc, vrijednost) VALUES (?, ?)")
            .bind(k)
            .bind(v.to_string())
            .execute(&mut c)
            .await
            .map_err(|e| e.to_string())?;
    }
    c.close().await.map_err(|e| e.to_string())
}

/// Ista kopija i u drugi folder (USB). false = folder nije dostupan (stik nije priključen).
pub fn kopiraj_u_drugi_folder(k: &Kopija, folder: &Path) -> bool {
    let Some(ime) = Path::new(&k.putanja).file_name() else { return false };
    let ok = std::fs::create_dir_all(folder).is_ok() && std::fs::copy(&k.putanja, folder.join(ime)).is_ok();
    if ok {
        ocisti_stare(folder);
    }
    ok
}

/// Kopija u glavni folder + u drugi (USB) ako je podešen.
pub async fn napravi_kopije(
    pool: &Pool<Sqlite>,
    folder: &Path,
    usb: Option<&Path>,
    vrsta: &str,
    postavke: Option<&serde_json::Value>,
) -> Rezultat<NapravljenaKopija> {
    let kopija = napravi_kopiju_sa_postavkama(pool, folder, vrsta, postavke).await?;
    let usb = usb.map(|u| kopiraj_u_drugi_folder(&kopija, u));
    Ok(NapravljenaKopija { kopija, usb })
}

/// Broj dana od 1970-01-01 za "YYYY-MM-DD" (za čuvanje po danima).
fn dan_broj(datum: &str) -> Option<i64> {
    let y: i64 = datum.get(0..4)?.parse().ok()?;
    let m: i64 = datum.get(5..7)?.parse().ok()?;
    let d: i64 = datum.get(8..10)?.parse().ok()?;
    let (y, m) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * m + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146_097 + doe - 719_468)
}

/// Čuva zadnjih CUVAJ_ZADNJIH kopija, od starijih najnoviju za svaki dan unazad CUVAJ_DANA dana,
/// i zauvijek najnoviju kopiju svakog mjeseca (historija: i za nekoliko godina postoji stanje
/// knjige s kraja svakog mjeseca, ~12 malih fajlova godišnje).
fn ocisti_stare(folder: &Path) {
    let kopije = kopije_u(folder); // najnovije prve
    let Some(najnovija) = kopije.first().and_then(|k| dan_broj(&k.vrijeme)) else { return };
    let mut dani = std::collections::HashSet::new();
    let mut mjeseci = std::collections::HashSet::new();
    for (i, k) in kopije.iter().enumerate() {
        let dan = dan_broj(&k.vrijeme).unwrap_or(i64::MIN);
        let prva_u_mjesecu = mjeseci.insert(k.vrijeme.get(0..7).unwrap_or_default().to_string());
        let cuvaj = i < CUVAJ_ZADNJIH || (najnovija - dan <= CUVAJ_DANA && dani.insert(dan)) || prva_u_mjesecu;
        if i < CUVAJ_ZADNJIH {
            dani.insert(dan);
        }
        if !cuvaj {
            let _ = std::fs::remove_file(&k.putanja);
        }
    }
}

/// Vraća podatke iz kopije u otvorenu bazu: sve tabele se zamijene u jednoj transakciji.
/// Kopiraju se samo kolone koje postoje u obje baze (kopija može biti iz starije verzije).
pub async fn vrati_kopiju_u(pool: &Pool<Sqlite>, putanja: &str) -> Rezultat<Option<serde_json::Value>> {
    let mut c = pool.acquire().await.map_err(|e| e.to_string())?;
    sqlx::query("ATTACH DATABASE ? AS kopija")
        .bind(putanja)
        .execute(&mut *c)
        .await
        .map_err(|e| format!("Kopija se ne može otvoriti: {e}"))?;

    let rez: Rezultat<Option<serde_json::Value>> = async {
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
        // Kopija iz starije verzije nema vlasnika na servisu → sadašnji vlasnik vozila.
        let ima_vlasnika: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM pragma_table_info('servis') WHERE name = 'klijent_id'")
                .fetch_one(&mut *c)
                .await
                .map_err(|e| e.to_string())?;
        if ima_vlasnika > 0 {
            sqlx::query(crate::POPUNI_VLASNIKA_SERVISA).execute(&mut *c).await.map_err(|e| e.to_string())?;
        }
        sqlx::query("COMMIT").execute(&mut *c).await.map_err(|e| e.to_string())?;
        // Postavke iz kopije (starije kopije ih nemaju).
        let ima_postavke: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kopija.sqlite_master WHERE type = 'table' AND name = 'postavke_kopija'",
        )
        .fetch_one(&mut *c)
        .await
        .map_err(|e| e.to_string())?;
        if ima_postavke == 0 {
            return Ok(None);
        }
        let redovi: Vec<(String, String)> = sqlx::query_as("SELECT kljuc, vrijednost FROM kopija.postavke_kopija")
            .fetch_all(&mut *c)
            .await
            .map_err(|e| e.to_string())?;
        let m: serde_json::Map<String, serde_json::Value> = redovi
            .into_iter()
            .filter_map(|(k, v)| serde_json::from_str(&v).ok().map(|v| (k, v)))
            .collect();
        Ok(Some(serde_json::Value::Object(m)))
    }
    .await;

    if rez.is_err() {
        let _ = sqlx::query("ROLLBACK").execute(&mut *c).await;
    }
    let _ = sqlx::query("DETACH DATABASE kopija").execute(&mut *c).await;
    rez.map_err(|e| format!("Vraćanje nije uspjelo, podaci su ostali kakvi su bili. ({e})"))
}

#[tauri::command]
pub async fn napravi_kopiju(app: AppHandle, vrsta: String) -> Rezultat<NapravljenaKopija> {
    let pool = bazen(&app).await?;
    let usb = folder_usb(&app);
    napravi_kopije(&pool, &folder_kopija(&app)?, usb.as_deref(), &vrsta, postavke_za_kopiju(&app).as_ref()).await
}

pub fn lista_kopija_u(folder: &Path, usb: Option<&Path>) -> ListaKopija {
    ListaKopija {
        glavne: kopije_u(folder),
        usb: usb.map(kopije_u),
        usb_dostupan: usb.is_some_and(|u| u.is_dir()),
    }
}

#[tauri::command]
pub fn lista_kopija(app: AppHandle) -> Rezultat<ListaKopija> {
    let usb = folder_usb(&app);
    Ok(lista_kopija_u(&folder_kopija(&app)?, usb.as_deref()))
}

/// Vraća podatke iz kopije (iz foldera za kopije, sa USB stika ili bilo kojeg fajla). Prije
/// vraćanja automatski se pravi kopija trenutnog stanja. Vraća Postavke iz kopije (ako ih ima).
#[tauri::command]
pub async fn vrati_kopiju(app: AppHandle, putanja: String) -> Rezultat<Option<serde_json::Value>> {
    let pool = bazen(&app).await?;
    let folder = folder_kopija(&app)?;
    napravi_kopiju_sa_postavkama(&pool, &folder, "prije-vracanja", postavke_za_kopiju(&app).as_ref()).await?;
    vrati_kopiju_u(&pool, &putanja).await
}

/// Prije prvog pokretanja nove verzije (prije migracija baze): kopija postojeće baze.
/// Poziva se iz lib.rs (setup), prije nego frontend otvori bazu.
pub fn kopija_prije_azuriranja(app: &AppHandle) {
    let verzija = app.package_info().version.to_string();
    let Ok(store) = app.store("postavke.json") else { return };
    let prethodna = store.get("verzija_aplikacije").and_then(|v| v.as_str().map(String::from));
    if prethodna.as_deref() == Some(verzija.as_str()) {
        return;
    }
    let baza = app.path().app_config_dir().map(|d| d.join("knjiga.db"));
    if let (Ok(baza), Ok(folder)) = (baza, folder_kopija(app)) {
        if baza.exists() {
            let usb = folder_usb(app);
            let postavke = postavke_za_kopiju(app);
            let rez = tauri::async_runtime::block_on(kopija_fajla_baze(&baza, &folder, usb.as_deref(), postavke.as_ref()));
            if let Err(e) = rez {
                eprintln!("Kopija prije ažuriranja nije napravljena: {e}");
                return; // pokušaće se opet pri sljedećem pokretanju
            }
        }
    }
    store.set("verzija_aplikacije", serde_json::json!(verzija));
    let _ = store.save();
}

/// Kopija baze iz fajla (baza još nije otvorena u aplikaciji).
pub async fn kopija_fajla_baze(
    baza: &Path,
    folder: &Path,
    usb: Option<&Path>,
    postavke: Option<&serde_json::Value>,
) -> Rezultat<NapravljenaKopija> {
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
    let opts = SqliteConnectOptions::new().filename(baza).create_if_missing(false);
    let pool = SqlitePoolOptions::new().max_connections(1).connect_with(opts).await.map_err(|e| e.to_string())?;
    let rez = napravi_kopije(&pool, folder, usb, "prije-azuriranja", postavke).await;
    pool.close().await;
    rez
}

/// Automatska kopija pri zatvaranju prozora (poziva se iz lib.rs). Greške se samo ispisuju.
pub fn kopija_pri_zatvaranju(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::block_on(async move {
        let rez = async {
            let pool = bazen(&app).await?;
            let usb = folder_usb(&app);
            napravi_kopije(&pool, &folder_kopija(&app)?, usb.as_deref(), "zatvaranje", postavke_za_kopiju(&app).as_ref()).await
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
        sqlx::raw_sql(crate::SHEMA_V6).execute(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V7).execute(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V8).execute(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V9).execute(&pool).await.unwrap();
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

    /// Kopija iz verzije prije v6 (servis bez vlasnika) → vraćeni servisi dobiju vlasnika vozila.
    #[tokio::test]
    async fn vracanje_stare_kopije_popuni_vlasnika_servisa() {
        let dir = privremeni_folder("stara-kopija");
        let opts = SqliteConnectOptions::new().filename(dir.join("stara.db")).create_if_missing(true);
        let stara = SqlitePoolOptions::new().max_connections(1).connect_with(opts).await.unwrap();
        for s in [crate::SHEMA_V1, crate::SHEMA_V2, crate::SHEMA_V4, crate::SHEMA_V5] {
            sqlx::raw_sql(s).execute(&stara).await.unwrap();
        }
        sqlx::raw_sql(
            "INSERT INTO klijent (id, ime) VALUES (7, 'Emir');
             INSERT INTO vozilo (id, klijent_id, registracija, model) VALUES (3, 7, 'A12-B-345', 'Golf');
             INSERT INTO servis (vozilo_id, datum, nacin_placanja) VALUES (3, '2026-05-01', 'gotovina');",
        )
        .execute(&stara)
        .await
        .unwrap();
        stara.close().await;
        let pool = baza_u(&dir).await;
        vrati_kopiju_u(&pool, &dir.join("stara.db").to_string_lossy()).await.unwrap();
        let k: Option<i64> = sqlx::query_scalar("SELECT klijent_id FROM servis").fetch_one(&pool).await.unwrap();
        assert_eq!(k, Some(7));
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn prazne_kopije(folder: &Path, imena: &[String]) {
        std::fs::create_dir_all(folder).unwrap();
        for i in imena {
            std::fs::write(folder.join(i), b"").unwrap();
        }
    }

    #[tokio::test]
    async fn cuva_zadnjih_20_jednu_dnevno_60_dana_i_mjesecne_zauvijek() {
        let dir = privremeni_folder("ciscenje");
        let pool = baza_u(&dir).await;
        let kopije = dir.join("Kopije");
        let mut imena = Vec::new();
        // 30 dana u oktobru i novembru 2026, po 3 kopije dnevno (+ jedna stara iz 2025)
        for dan in 0..30 {
            let (m, d) = if dan < 15 { (10, dan + 1) } else { (11, dan - 14) };
            for sat in [8, 12, 17] {
                imena.push(format!("{PREFIKS}2026-{m:02}-{d:02} {sat:02}-00-00 promjena.db"));
            }
        }
        // stare kopije: januar 2025 (dvije) i mart 2024
        imena.push(format!("{PREFIKS}2025-01-05 08-00-00 zatvaranje.db"));
        imena.push(format!("{PREFIKS}2025-01-03 08-00-00 zatvaranje.db"));
        imena.push(format!("{PREFIKS}2024-03-28 17-00-00 zatvaranje.db"));
        prazne_kopije(&kopije, &imena);
        ocisti_stare(&kopije);
        let ostale = kopije_u(&kopije);
        // 20 najnovijih (≈7 dana) + po jedna za svaki od preostalih 23 dana + najnovija iz svakog starog mjeseca
        let dani: std::collections::HashSet<&str> = ostale.iter().map(|k| &k.vrijeme[..10]).collect();
        assert_eq!(dani.len(), 30 + 2, "svaki dan ima bar jednu kopiju");
        assert_eq!(ostale.len(), 20 + 23 + 2);
        let stare: Vec<&str> = ostale.iter().filter(|k| k.vrijeme < "2026".to_string()).map(|k| &k.vrijeme[..10]).collect();
        assert_eq!(stare, vec!["2025-01-05", "2024-03-28"], "mjesečna kopija ostaje zauvijek");
        // napravljena kopija je najnovija
        napravi_kopiju_u(&pool, &kopije, "rucna").await.unwrap();
        assert_eq!(kopije_u(&kopije)[0].vrsta, "rucna");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn dan_broj_racuna_razliku_dana() {
        assert_eq!(dan_broj("1970-01-01"), Some(0));
        assert_eq!(dan_broj("2026-03-01").unwrap() - dan_broj("2026-02-28").unwrap(), 1);
        assert_eq!(dan_broj("2024-03-01").unwrap() - dan_broj("2024-02-28").unwrap(), 2);
        assert_eq!(dan_broj("2027-01-01").unwrap() - dan_broj("2026-01-01").unwrap(), 365);
    }

    #[tokio::test]
    async fn kopija_na_usb_i_postavke_za_novi_racunar() {
        let dir = privremeni_folder("usb");
        let pool = baza_u(&dir).await;
        sqlx::query("INSERT INTO klijent (ime) VALUES ('Emir')").execute(&pool).await.unwrap();
        let hdd = dir.join("Kopije");
        let usb = dir.join("USB").join("Servisna knjiga");
        let postavke = serde_json::json!({ "firma": { "naziv": "Autoservis Arnel", "ziro": "1342" }, "dana_prije": 10 });

        let k = napravi_kopije(&pool, &hdd, Some(&usb), "promjena", Some(&postavke)).await.unwrap();
        assert_eq!(k.usb, Some(true));
        assert_eq!(kopije_u(&usb).len(), 1);
        let lista = lista_kopija_u(&hdd, Some(&usb));
        assert!(lista.usb_dostupan && lista.glavne.len() == 1);

        // „USB nije priključen“: folder koji se ne može napraviti (na Windowsu bi „/nepostojeci-disk“
        // bio C:\nepostojeci-disk i napravio bi se) — ispod običnog fajla, na svakom sistemu nemoguće.
        std::fs::write(dir.join("nije-folder"), b"").unwrap();
        let nema_put = dir.join("nije-folder").join("Kopije");
        let nema = nema_put.as_path();
        let k2 = napravi_kopije(&pool, &hdd, Some(nema), "promjena", None).await.unwrap();
        assert_eq!(k2.usb, Some(false));
        assert!(!lista_kopija_u(&hdd, Some(nema)).usb_dostupan);

        // novi računar: prazna baza, vrati sa USB-a → podaci i postavke
        let novi = privremeni_folder("novi-racunar");
        let pool2 = baza_u(&novi).await;
        let usb_kopija = &kopije_u(&usb)[0].putanja;
        let p = vrati_kopiju_u(&pool2, usb_kopija).await.unwrap().expect("postavke u kopiji");
        assert_eq!(p["firma"]["naziv"], "Autoservis Arnel");
        assert_eq!(p["dana_prije"], 10);
        let ime: String = sqlx::query_scalar("SELECT ime FROM klijent").fetch_one(&pool2).await.unwrap();
        assert_eq!(ime, "Emir");
        // kopija bez postavki (starija verzija) → None
        assert!(vrati_kopiju_u(&pool2, &k2.kopija.putanja).await.unwrap().is_none());
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&novi);
    }

    #[tokio::test]
    async fn kopija_fajla_prije_azuriranja() {
        let dir = privremeni_folder("azuriranje");
        let pool = baza_u(&dir).await;
        sqlx::query("INSERT INTO klijent (ime) VALUES ('Prije azuriranja')").execute(&pool).await.unwrap();
        pool.close().await;
        let k = kopija_fajla_baze(&dir.join("knjiga.db"), &dir.join("Kopije"), None, None).await.unwrap();
        assert_eq!(k.kopija.vrsta, "prije-azuriranja");
        let novi = privremeni_folder("azuriranje-provjera");
        let pool2 = baza_u(&novi).await;
        vrati_kopiju_u(&pool2, &k.kopija.putanja).await.unwrap();
        let ime: String = sqlx::query_scalar("SELECT ime FROM klijent").fetch_one(&pool2).await.unwrap();
        assert_eq!(ime, "Prije azuriranja");
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&novi);
    }
}
