//! Tauri komande koje mijenjaju više tabela odjednom — sve u jednoj SQLite transakciji,
//! nad istim bazenom konekcija koji koristi tauri-plugin-sql (frontend `Database.load`).

use serde::{Deserialize, Serialize};
use sqlx::{Pool, Sqlite};
use tauri::{AppHandle, Manager};
use tauri_plugin_sql::{DbInstances, DbPool};

pub const DB_URL: &str = "sqlite:knjiga.db";

type Rezultat<T> = Result<T, String>;

fn greska(e: impl std::fmt::Display) -> String {
    format!("Greška u bazi: {e}")
}

pub async fn bazen(app: &AppHandle) -> Rezultat<Pool<Sqlite>> {
    let instance = app.state::<DbInstances>();
    let mapa = instance.0.read().await;
    match mapa.get(DB_URL) {
        Some(DbPool::Sqlite(p)) => Ok(p.clone()),
        _ => Err("Baza još nije otvorena.".into()),
    }
}

// ───────────── Novi klijent (+ vozilo) ─────────────

#[derive(Deserialize)]
pub struct NoviKlijent {
    pub ime: String,
    pub telefon: String,
    pub adresa: String,
    pub vozilo: Option<NovoVozilo>,
}

#[derive(Deserialize)]
pub struct NovoVozilo {
    pub registracija: String,
    pub model: String,
    pub godiste: Option<i64>,
    pub sasija: String,
}

#[derive(Serialize, Debug)]
pub struct DodanKlijent {
    pub klijent_id: i64,
    pub vozilo_id: Option<i64>,
}

#[tauri::command]
pub async fn dodaj_klijenta(app: AppHandle, k: NoviKlijent) -> Rezultat<DodanKlijent> {
    dodaj_klijenta_u(&bazen(&app).await?, k).await
}

/// "a12-b 345" → "A12B345" (registracija bez crtica i razmaka, za poređenje).
fn kljuc_registracije(r: &str) -> String {
    r.chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .flat_map(char::to_uppercase)
        .collect()
}

/// Ako je registracija već na nekom (neobrisanom) vozilu, vraća poruku sa imenom vlasnika.
pub async fn provjeri_registraciju(
    ex: impl sqlx::Executor<'_, Database = Sqlite>,
    registracija: &str,
) -> Rezultat<()> {
    let vlasnik: Option<String> = sqlx::query_scalar(
        "SELECT k.ime FROM vozilo v JOIN klijent k ON k.id = v.klijent_id
         WHERE v.obrisan_at IS NULL AND REPLACE(REPLACE(UPPER(v.registracija), '-', ''), ' ', '') = ?
         LIMIT 1",
    )
    .bind(kljuc_registracije(registracija))
    .fetch_optional(ex)
    .await
    .map_err(greska)?;
    match vlasnik {
        Some(ime) => Err(format!(
            "Vozilo {} je već u knjizi (vlasnik {ime}). Potražite ga u pretrazi.",
            registracija.trim().to_uppercase()
        )),
        None => Ok(()),
    }
}

pub async fn dodaj_klijenta_u(pool: &Pool<Sqlite>, k: NoviKlijent) -> Rezultat<DodanKlijent> {
    let mut tx = pool.begin().await.map_err(greska)?;
    if let Some(v) = &k.vozilo {
        provjeri_registraciju(&mut *tx, &v.registracija).await?;
    }

    let klijent_id = sqlx::query("INSERT INTO klijent (ime, telefon, adresa) VALUES (?, ?, ?)")
        .bind(k.ime.trim())
        .bind(k.telefon.trim())
        .bind(k.adresa.trim())
        .execute(&mut *tx)
        .await
        .map_err(greska)?
        .last_insert_rowid();

    let vozilo_id = match k.vozilo {
        Some(v) => Some(
            sqlx::query(
                "INSERT INTO vozilo (klijent_id, registracija, model, godiste, sasija) VALUES (?, ?, ?, ?, ?)",
            )
            .bind(klijent_id)
            .bind(v.registracija.trim().to_uppercase())
            .bind(v.model.trim())
            .bind(v.godiste)
            .bind(v.sasija.trim().to_uppercase())
            .execute(&mut *tx)
            .await
            .map_err(greska)?
            .last_insert_rowid(),
        ),
        None => None,
    };

    tx.commit().await.map_err(greska)?;
    Ok(DodanKlijent {
        klijent_id,
        vozilo_id,
    })
}

// ───────────── Novi servis ─────────────

#[derive(Deserialize)]
pub struct StavkaServisa {
    pub stavka_id: Option<i64>,
    pub opis: String,
    pub vrsta: String,
    pub kolicina: f64,
    pub jm: String,
    pub cijena: f64,
}

#[derive(Deserialize)]
pub struct PodsjetnikUlaz {
    pub razlog: String,
    pub rok_datum: Option<String>,
    pub rok_km: Option<i64>,
}

#[derive(Deserialize)]
pub struct NoviServis {
    pub vozilo_id: i64,
    /// ISO datum, YYYY-MM-DD
    pub datum: String,
    pub km: Option<i64>,
    pub opis: String,
    /// gotovina | ziralno | djelimicno | kasnije
    pub nacin: String,
    /// Za „djelimično“: koliko je platio odmah.
    pub placeno_sada: f64,
    pub stavke: Vec<StavkaServisa>,
    /// Podsjetnici koje korisnik nije isključio.
    pub podsjetnici: Vec<PodsjetnikUlaz>,
    /// Svi razlozi koje ovaj servis pokriva — stari otvoreni podsjetnici za njih se zatvaraju.
    pub razlozi: Vec<String>,
    pub napravi_fakturu: bool,
}

#[derive(Serialize, Debug)]
pub struct SnimljenServis {
    pub servis_id: i64,
    pub faktura_id: Option<i64>,
    pub broj_fakture: Option<String>,
    pub ostaje_dug: bool,
}

#[tauri::command]
pub async fn sacuvaj_servis(app: AppHandle, s: NoviServis) -> Rezultat<SnimljenServis> {
    sacuvaj_servis_u(&bazen(&app).await?, s).await
}

pub async fn sacuvaj_servis_u(pool: &Pool<Sqlite>, s: NoviServis) -> Rezultat<SnimljenServis> {
    if s.stavke.is_empty() {
        return Err("Dodajte barem jednu stavku.".into());
    }
    if !["gotovina", "ziralno", "djelimicno", "kasnije"].contains(&s.nacin.as_str()) {
        return Err("Nepoznat način plaćanja.".into());
    }
    for x in &s.stavke {
        if !x.kolicina.is_finite() || x.kolicina <= 0.0 {
            return Err(format!("Količina za „{}“ mora biti veća od nule.", x.opis));
        }
        if !x.cijena.is_finite() || x.cijena < 0.0 {
            return Err(format!("Cijena za „{}“ ne može biti negativna.", x.opis));
        }
    }
    let ukupno: f64 = s.stavke.iter().map(|x| x.kolicina * x.cijena).sum();
    let ukupno = (ukupno * 100.0).round() / 100.0;
    let placeno = if s.nacin == "djelimicno" {
        s.placeno_sada.clamp(0.0, ukupno)
    } else {
        0.0
    };

    let mut tx = pool.begin().await.map_err(greska)?;

    // Kilometraža: ako nije upisana, uzmi zadnju poznatu sa vozila.
    let km_vozila: Option<i64> =
        sqlx::query_scalar("SELECT km FROM vozilo WHERE id = ? AND obrisan_at IS NULL")
            .bind(s.vozilo_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(greska)?
            .ok_or("Vozilo nije pronađeno.")?;
    let km = s.km.or(km_vozila);

    let servis_id = sqlx::query(
        "INSERT INTO servis (vozilo_id, datum, km, opis, nacin_placanja) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(s.vozilo_id)
    .bind(&s.datum)
    .bind(km)
    .bind(&s.opis)
    .bind(&s.nacin)
    .execute(&mut *tx)
    .await
    .map_err(greska)?
    .last_insert_rowid();

    for x in &s.stavke {
        sqlx::query(
            "INSERT INTO servis_stavka (servis_id, stavka_id, opis, vrsta, kolicina, jm, cijena) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(servis_id)
        .bind(x.stavka_id)
        .bind(&x.opis)
        .bind(&x.vrsta)
        .bind(x.kolicina)
        .bind(&x.jm)
        .bind(x.cijena)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    }

    if placeno > 0.0 {
        sqlx::query("INSERT INTO uplata (servis_id, datum, iznos) VALUES (?, ?, ?)")
            .bind(servis_id)
            .bind(&s.datum)
            .bind(placeno)
            .execute(&mut *tx)
            .await
            .map_err(greska)?;
    }

    // Kilometraža vozila = sa najnovijeg servisa (naknadno upisan stariji servis je ne mijenja).
    if let Some(km) = s.km {
        sqlx::query(
            "UPDATE vozilo SET km = ? WHERE id = ? AND NOT EXISTS
               (SELECT 1 FROM servis WHERE vozilo_id = ? AND datum > ? AND obrisan_at IS NULL)",
        )
        .bind(km)
        .bind(s.vozilo_id)
        .bind(s.vozilo_id)
        .bind(&s.datum)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    }

    // Stari otvoreni podsjetnici za iste razloge su ovim servisom urađeni.
    for razlog in &s.razlozi {
        sqlx::query(
            "UPDATE podsjetnik SET uradjen_servis_id = ? WHERE vozilo_id = ? AND razlog = ? AND uradjen_servis_id IS NULL",
        )
        .bind(servis_id)
        .bind(s.vozilo_id)
        .bind(razlog)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    }
    // Zakazani termin(i) za ovo vozilo do dana servisa: klijent je došao.
    sqlx::query(
        "UPDATE termin SET status = 'dosao', servis_id = ? WHERE vozilo_id = ? AND status = 'zakazan' AND datum <= ?",
    )
    .bind(servis_id)
    .bind(s.vozilo_id)
    .bind(&s.datum)
    .execute(&mut *tx)
    .await
    .map_err(greska)?;

    for p in &s.podsjetnici {
        sqlx::query(
            "INSERT INTO podsjetnik (vozilo_id, razlog, rok_datum, rok_km) VALUES (?, ?, ?, ?)",
        )
        .bind(s.vozilo_id)
        .bind(&p.razlog)
        .bind(&p.rok_datum)
        .bind(p.rok_km)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    }

    let ostaje_dug = match s.nacin.as_str() {
        "kasnije" | "djelimicno" => placeno < ukupno - 0.005,
        _ => false,
    };

    let (faktura_id, broj_fakture) = if s.napravi_fakturu {
        let godina: i64 = s
            .datum
            .get(0..4)
            .and_then(|g| g.parse().ok())
            .ok_or("Neispravan datum.")?;
        let broj: i64 =
            sqlx::query_scalar("SELECT COALESCE(MAX(broj), 0) + 1 FROM faktura WHERE godina = ?")
                .bind(godina)
                .fetch_one(&mut *tx)
                .await
                .map_err(greska)?;
        // Žiralno se vodi kao dug dok se faktura ne označi plaćenom.
        let status = match s.nacin.as_str() {
            "gotovina" => "placena",
            "djelimicno" if !ostaje_dug => "placena",
            "djelimicno" if placeno > 0.0 => "djelimicno",
            _ => "neplacena",
        };
        let fid = sqlx::query(
            "INSERT INTO faktura (broj, godina, servis_id, datum, status, nacin_placanja) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(broj)
        .bind(godina)
        .bind(servis_id)
        .bind(&s.datum)
        .bind(status)
        .bind(&s.nacin)
        .execute(&mut *tx)
        .await
        .map_err(greska)?
        .last_insert_rowid();
        sqlx::query("UPDATE servis SET faktura_id = ? WHERE id = ?")
            .bind(fid)
            .bind(servis_id)
            .execute(&mut *tx)
            .await
            .map_err(greska)?;
        (Some(fid), Some(format!("{broj:03}/{godina}")))
    } else {
        (None, None)
    };

    tx.commit().await.map_err(greska)?;
    Ok(SnimljenServis {
        servis_id,
        faktura_id,
        broj_fakture,
        ostaje_dug,
    })
}

// ───────────── Faktura: plaćena / storno ─────────────

/// Označi fakturu plaćenom: ostatak se upisuje kao uplata (da „uplaćeno“ uvijek odgovara iznosu).
#[tauri::command]
pub async fn oznaci_placenu(app: AppHandle, faktura_id: i64, datum: String) -> Rezultat<()> {
    oznaci_placenu_u(&bazen(&app).await?, faktura_id, &datum).await
}

pub async fn oznaci_placenu_u(pool: &Pool<Sqlite>, faktura_id: i64, datum: &str) -> Rezultat<()> {
    let mut tx = pool.begin().await.map_err(greska)?;
    let (servis_id, status): (i64, String) =
        sqlx::query_as("SELECT servis_id, status FROM faktura WHERE id = ?")
            .bind(faktura_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(greska)?
            .ok_or("Faktura nije pronađena.")?;
    if status == "stornirana" {
        return Err("Stornirana faktura se ne može označiti kao plaćena.".into());
    }
    let ostatak: f64 = sqlx::query_scalar(
        "SELECT ROUND(
            COALESCE((SELECT SUM(kolicina * cijena) FROM servis_stavka WHERE servis_id = ?1), 0)
          - COALESCE((SELECT SUM(iznos) FROM uplata WHERE servis_id = ?1), 0), 2)",
    )
    .bind(servis_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(greska)?;
    if ostatak > 0.005 {
        sqlx::query("INSERT INTO uplata (servis_id, datum, iznos) VALUES (?, ?, ?)")
            .bind(servis_id)
            .bind(datum)
            .bind(ostatak)
            .execute(&mut *tx)
            .await
            .map_err(greska)?;
    }
    sqlx::query("UPDATE faktura SET status = 'placena' WHERE id = ?")
        .bind(faktura_id)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    tx.commit().await.map_err(greska)
}

/// Storno: izdana faktura se nikad ne briše, samo prestaje važiti (ne računa se u promet ni dug).
#[tauri::command]
pub async fn storniraj_fakturu(app: AppHandle, faktura_id: i64) -> Rezultat<()> {
    storniraj_fakturu_u(&bazen(&app).await?, faktura_id).await
}

pub async fn storniraj_fakturu_u(pool: &Pool<Sqlite>, faktura_id: i64) -> Rezultat<()> {
    let n = sqlx::query(
        "UPDATE faktura SET status = 'stornirana', storno_at = datetime('now', 'localtime')
         WHERE id = ? AND status <> 'stornirana'",
    )
    .bind(faktura_id)
    .execute(pool)
    .await
    .map_err(greska)?
    .rows_affected();
    if n == 0 {
        return Err("Faktura nije pronađena ili je već stornirana.".into());
    }
    Ok(())
}

// ───────────── Brisanje (soft delete — historija ostaje) ─────────────

/// Briše klijenta i sva njegova vozila iz spiskova. Servisi i fakture ostaju u historiji.
#[tauri::command]
pub async fn obrisi_klijenta(app: AppHandle, klijent_id: i64) -> Rezultat<()> {
    obrisi_klijenta_u(&bazen(&app).await?, klijent_id).await
}

pub async fn obrisi_klijenta_u(pool: &Pool<Sqlite>, klijent_id: i64) -> Rezultat<()> {
    let mut tx = pool.begin().await.map_err(greska)?;
    let n = sqlx::query(
        "UPDATE klijent SET obrisan_at = datetime('now', 'localtime') WHERE id = ? AND obrisan_at IS NULL",
    )
    .bind(klijent_id)
    .execute(&mut *tx)
    .await
    .map_err(greska)?
    .rows_affected();
    if n == 0 {
        return Err("Klijent nije pronađen.".into());
    }
    sqlx::query(
        "UPDATE vozilo SET obrisan_at = datetime('now', 'localtime') WHERE klijent_id = ? AND obrisan_at IS NULL",
    )
    .bind(klijent_id)
    .execute(&mut *tx)
    .await
    .map_err(greska)?;
    tx.commit().await.map_err(greska)
}

/// Briše upis iz servisne knjige — samo ako nema fakturu (izdana faktura se samo stornira).
/// Podsjetnici koje je taj servis zatvorio ponovo su otvoreni.
#[tauri::command]
pub async fn obrisi_upis(app: AppHandle, servis_id: i64) -> Rezultat<()> {
    obrisi_upis_u(&bazen(&app).await?, servis_id).await
}

pub async fn obrisi_upis_u(pool: &Pool<Sqlite>, servis_id: i64) -> Rezultat<()> {
    let mut tx = pool.begin().await.map_err(greska)?;
    let n = sqlx::query(
        "UPDATE servis SET obrisan_at = datetime('now', 'localtime')
         WHERE id = ? AND faktura_id IS NULL AND obrisan_at IS NULL",
    )
    .bind(servis_id)
    .execute(&mut *tx)
    .await
    .map_err(greska)?
    .rows_affected();
    if n == 0 {
        return Err("Upis sa fakturom se ne može obrisati — fakturu možete stornirati.".into());
    }
    sqlx::query("UPDATE podsjetnik SET uradjen_servis_id = NULL WHERE uradjen_servis_id = ?")
        .bind(servis_id)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    tx.commit().await.map_err(greska)
}

// ───────────── Uplate duga ─────────────

#[derive(Deserialize)]
pub struct UplataUlaz {
    pub servis_id: i64,
    /// None = platio cijeli ostatak.
    pub iznos: Option<f64>,
}

#[derive(Serialize, Debug)]
pub struct UpisanaUplata {
    pub servis_id: i64,
    pub uplaceno: f64,
    pub ostatak: f64,
}

/// Upisuje uplate (jedna ili više, npr. „Platio sve“ za klijenta) u jednoj transakciji.
/// Uplata se ograniči na ostatak; faktura dobije status djelimično/plaćena.
#[tauri::command]
pub async fn upisi_uplate(
    app: AppHandle,
    uplate: Vec<UplataUlaz>,
    datum: String,
) -> Rezultat<Vec<UpisanaUplata>> {
    upisi_uplate_u(&bazen(&app).await?, uplate, &datum).await
}

pub async fn upisi_uplate_u(
    pool: &Pool<Sqlite>,
    uplate: Vec<UplataUlaz>,
    datum: &str,
) -> Rezultat<Vec<UpisanaUplata>> {
    let mut tx = pool.begin().await.map_err(greska)?;
    let mut rez = Vec::new();
    for u in uplate {
        let (iznos, uplaceno, faktura_id, status): (f64, f64, Option<i64>, Option<String>) = sqlx::query_as(
            "SELECT CAST(COALESCE((SELECT SUM(kolicina * cijena) FROM servis_stavka WHERE servis_id = s.id), 0) AS REAL),
                    CAST(COALESCE((SELECT SUM(iznos) FROM uplata WHERE servis_id = s.id), 0) AS REAL),
                    f.id, f.status
             FROM servis s LEFT JOIN faktura f ON f.id = s.faktura_id
             WHERE s.id = ? AND s.obrisan_at IS NULL",
        )
        .bind(u.servis_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(greska)?
        .ok_or("Servis nije pronađen.")?;
        if status.as_deref() == Some("stornirana") {
            return Err("Za storniranu fakturu se ne upisuje uplata.".into());
        }
        let ostatak = ((iznos - uplaceno) * 100.0).round() / 100.0;
        let placa = u.iznos.unwrap_or(ostatak).min(ostatak);
        if placa <= 0.0 {
            return Err("Upišite iznos uplate.".into());
        }
        sqlx::query("INSERT INTO uplata (servis_id, datum, iznos) VALUES (?, ?, ?)")
            .bind(u.servis_id)
            .bind(datum)
            .bind(placa)
            .execute(&mut *tx)
            .await
            .map_err(greska)?;
        let novi_ostatak = ((ostatak - placa) * 100.0).round() / 100.0;
        if let Some(fid) = faktura_id {
            let st = if novi_ostatak <= 0.005 {
                "placena"
            } else {
                "djelimicno"
            };
            sqlx::query("UPDATE faktura SET status = ? WHERE id = ?")
                .bind(st)
                .bind(fid)
                .execute(&mut *tx)
                .await
                .map_err(greska)?;
        }
        rez.push(UpisanaUplata {
            servis_id: u.servis_id,
            uplaceno: placa,
            ostatak: novi_ostatak.max(0.0),
        });
    }
    tx.commit().await.map_err(greska)?;
    Ok(rez)
}

// ───────────── Šifarnik: cijene ─────────────

#[derive(Deserialize)]
pub struct NovaCijena {
    pub stavka_id: i64,
    pub cijena: f64,
}

/// Sačuvaj sve promijenjene cijene odjednom (ili nijednu). Važe samo za nove servise —
/// stari servisi i fakture imaju svoju cijenu upisanu u servis_stavka.
#[tauri::command]
pub async fn sacuvaj_cijene(app: AppHandle, cijene: Vec<NovaCijena>) -> Rezultat<()> {
    sacuvaj_cijene_u(&bazen(&app).await?, cijene).await
}

pub async fn sacuvaj_cijene_u(pool: &Pool<Sqlite>, cijene: Vec<NovaCijena>) -> Rezultat<()> {
    if cijene
        .iter()
        .any(|c| !c.cijena.is_finite() || c.cijena < 0.0)
    {
        return Err("Cijena ne može biti negativna.".into());
    }
    let mut tx = pool.begin().await.map_err(greska)?;
    for c in &cijene {
        sqlx::query("UPDATE stavka SET cijena = ? WHERE id = ?")
            .bind((c.cijena * 100.0).round() / 100.0)
            .bind(c.stavka_id)
            .execute(&mut *tx)
            .await
            .map_err(greska)?;
    }
    tx.commit().await.map_err(greska)
}

// ───────────── Termini ─────────────

#[derive(Deserialize)]
pub struct NoviTermin {
    pub vozilo_id: i64,
    /// YYYY-MM-DD
    pub datum: String,
    /// "09:30" ili None
    pub vrijeme: Option<String>,
    pub opis: String,
    /// Ako je zakazan iz poziva („Nazvao sam → Dolazi“): podsjetnik dobije rezultat „dolazi“.
    pub podsjetnik_id: Option<i64>,
    /// Današnji datum (za datum poziva).
    pub danas: String,
}

#[tauri::command]
pub async fn zakazi_termin(app: AppHandle, t: NoviTermin) -> Rezultat<i64> {
    zakazi_termin_u(&bazen(&app).await?, t).await
}

pub async fn zakazi_termin_u(pool: &Pool<Sqlite>, t: NoviTermin) -> Rezultat<i64> {
    if t.datum.len() != 10 {
        return Err("Odaberite datum.".into());
    }
    let mut tx = pool.begin().await.map_err(greska)?;
    let id = sqlx::query("INSERT INTO termin (vozilo_id, datum, vrijeme, opis, podsjetnik_id) VALUES (?, ?, ?, ?, ?)")
        .bind(t.vozilo_id)
        .bind(&t.datum)
        .bind(t.vrijeme.as_deref().filter(|v| !v.is_empty()))
        .bind(t.opis.trim())
        .bind(t.podsjetnik_id)
        .execute(&mut *tx)
        .await
        .map_err(greska)?
        .last_insert_rowid();
    if let Some(pid) = t.podsjetnik_id {
        sqlx::query("UPDATE podsjetnik SET rezultat_poziva = 'dolazi', datum_poziva = ? WHERE id = ?")
            .bind(&t.danas)
            .bind(pid)
            .execute(&mut *tx)
            .await
            .map_err(greska)?;
    }
    tx.commit().await.map_err(greska)?;
    Ok(id)
}

#[cfg(test)]
mod testovi {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn baza() -> Pool<Sqlite> {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::raw_sql(crate::SHEMA_V1).execute(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V2).execute(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V4).execute(&pool).await.unwrap();
        pool
    }

    async fn klijent_sa_vozilom(pool: &Pool<Sqlite>) -> i64 {
        let r = dodaj_klijenta_u(
            pool,
            NoviKlijent {
                ime: " Amir Kovačević ".into(),
                telefon: "061 111 222".into(),
                adresa: "".into(),
                vozilo: Some(NovoVozilo {
                    registracija: "a12-b-345".into(),
                    model: "VW Golf".into(),
                    godiste: Some(2012),
                    sasija: "".into(),
                }),
            },
        )
        .await
        .unwrap();
        r.vozilo_id.unwrap()
    }

    fn servis(vozilo_id: i64, nacin: &str, placeno: f64, faktura: bool) -> NoviServis {
        NoviServis {
            vozilo_id,
            datum: "2026-11-26".into(),
            km: Some(200_000),
            opis: "Zamjena ulja".into(),
            nacin: nacin.into(),
            placeno_sada: placeno,
            stavke: vec![
                StavkaServisa {
                    stavka_id: None,
                    opis: "Zamjena ulja".into(),
                    vrsta: "rad".into(),
                    kolicina: 1.0,
                    jm: "usl.".into(),
                    cijena: 25.0,
                },
                StavkaServisa {
                    stavka_id: None,
                    opis: "Ulje 5W-30".into(),
                    vrsta: "dio".into(),
                    kolicina: 4.5,
                    jm: "l".into(),
                    cijena: 14.0,
                },
            ],
            podsjetnici: vec![PodsjetnikUlaz {
                razlog: "Ulje + filteri".into(),
                rok_datum: Some("2027-11-26".into()),
                rok_km: Some(210_000),
            }],
            razlozi: vec!["Ulje + filteri".into()],
            napravi_fakturu: faktura,
        }
    }

    #[tokio::test]
    async fn novi_klijent_normalizuje_registraciju() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let (reg, ime): (String, String) = sqlx::query_as("SELECT v.registracija, k.ime FROM vozilo v JOIN klijent k ON k.id = v.klijent_id WHERE v.id = ?")
            .bind(vid).fetch_one(&pool).await.unwrap();
        assert_eq!(reg, "A12-B-345");
        assert_eq!(ime, "Amir Kovačević");
    }

    #[tokio::test]
    async fn gotovina_sa_fakturom_je_placena_i_broj_raste() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let a = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, true))
            .await
            .unwrap();
        let b = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, true))
            .await
            .unwrap();
        assert_eq!(a.broj_fakture.as_deref(), Some("001/2026"));
        assert_eq!(b.broj_fakture.as_deref(), Some("002/2026"));
        assert!(!a.ostaje_dug);
        let status: String = sqlx::query_scalar("SELECT status FROM faktura WHERE id = ?")
            .bind(a.faktura_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(status, "placena");
        let km: i64 = sqlx::query_scalar("SELECT km FROM vozilo WHERE id = ?")
            .bind(vid)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(km, 200_000);
    }

    #[tokio::test]
    async fn djelimicno_upisuje_uplatu_i_status() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        // ukupno = 25 + 4,5 × 14 = 88
        let r = sacuvaj_servis_u(&pool, servis(vid, "djelimicno", 50.0, true))
            .await
            .unwrap();
        assert!(r.ostaje_dug);
        let status: String = sqlx::query_scalar("SELECT status FROM faktura WHERE id = ?")
            .bind(r.faktura_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(status, "djelimicno");
        let uplata: f64 = sqlx::query_scalar("SELECT SUM(iznos) FROM uplata WHERE servis_id = ?")
            .bind(r.servis_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(uplata, 50.0);

        // Uplata veća od iznosa se ograniči na ukupno, i faktura je plaćena.
        let r2 = sacuvaj_servis_u(&pool, servis(vid, "djelimicno", 500.0, true))
            .await
            .unwrap();
        assert!(!r2.ostaje_dug);
        let status2: String = sqlx::query_scalar("SELECT status FROM faktura WHERE id = ?")
            .bind(r2.faktura_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(status2, "placena");
    }

    #[tokio::test]
    async fn kasnije_bez_fakture_ostaje_dug() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let r = sacuvaj_servis_u(&pool, servis(vid, "kasnije", 0.0, false))
            .await
            .unwrap();
        assert!(r.ostaje_dug);
        assert!(r.faktura_id.is_none());
        let fid: Option<i64> = sqlx::query_scalar("SELECT faktura_id FROM servis WHERE id = ?")
            .bind(r.servis_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert!(fid.is_none());
    }

    #[tokio::test]
    async fn stari_podsjetnik_se_zatvara_a_novi_dodaje() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        sqlx::query("INSERT INTO podsjetnik (vozilo_id, razlog, rok_datum) VALUES (?, 'Ulje + filteri', '2026-11-01')")
            .bind(vid).execute(&pool).await.unwrap();
        let r = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, false))
            .await
            .unwrap();
        let otvoreni: Vec<(String, Option<i64>)> = sqlx::query_as("SELECT rok_datum, rok_km FROM podsjetnik WHERE vozilo_id = ? AND uradjen_servis_id IS NULL")
            .bind(vid).fetch_all(&pool).await.unwrap();
        assert_eq!(otvoreni, vec![("2027-11-26".to_string(), Some(210_000))]);
        let zatvoren: i64 = sqlx::query_scalar(
            "SELECT uradjen_servis_id FROM podsjetnik WHERE rok_datum = '2026-11-01'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(zatvoren, r.servis_id);
    }

    #[tokio::test]
    async fn greska_vraca_sve_unazad() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let mut s = servis(vid, "gotovina", 0.0, true);
        s.stavke[1].vrsta = "pogresno".into(); // CHECK constraint pada na drugoj stavci
        assert!(sacuvaj_servis_u(&pool, s).await.is_err());
        let n: i64 = sqlx::query_scalar("SELECT (SELECT COUNT(*) FROM servis) + (SELECT COUNT(*) FROM servis_stavka) + (SELECT COUNT(*) FROM faktura)")
            .fetch_one(&pool).await.unwrap();
        assert_eq!(n, 0, "ništa ne smije ostati upisano");
    }

    #[tokio::test]
    async fn bez_stavki_odbija() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let mut s = servis(vid, "gotovina", 0.0, true);
        s.stavke.clear();
        assert_eq!(
            sacuvaj_servis_u(&pool, s).await.unwrap_err(),
            "Dodajte barem jednu stavku."
        );
    }

    #[tokio::test]
    async fn oznaci_placenu_upisuje_ostatak() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let r = sacuvaj_servis_u(&pool, servis(vid, "djelimicno", 30.0, true))
            .await
            .unwrap();
        let fid = r.faktura_id.unwrap();
        oznaci_placenu_u(&pool, fid, "2026-11-27").await.unwrap();
        let uplaceno: f64 = sqlx::query_scalar("SELECT SUM(iznos) FROM uplata WHERE servis_id = ?")
            .bind(r.servis_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(uplaceno, 88.0);
        let status: String = sqlx::query_scalar("SELECT status FROM faktura WHERE id = ?")
            .bind(fid)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(status, "placena");
    }

    #[tokio::test]
    async fn storno_jednom_i_ne_moze_se_platiti() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let fid = sacuvaj_servis_u(&pool, servis(vid, "kasnije", 0.0, true))
            .await
            .unwrap()
            .faktura_id
            .unwrap();
        storniraj_fakturu_u(&pool, fid).await.unwrap();
        assert!(storniraj_fakturu_u(&pool, fid).await.is_err());
        assert!(oznaci_placenu_u(&pool, fid, "2026-11-27").await.is_err());
    }

    #[tokio::test]
    async fn brisanje_klijenta_brise_vozila_a_servisi_ostaju() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, true))
            .await
            .unwrap();
        let kid: i64 = sqlx::query_scalar("SELECT klijent_id FROM vozilo WHERE id = ?")
            .bind(vid)
            .fetch_one(&pool)
            .await
            .unwrap();
        obrisi_klijenta_u(&pool, kid).await.unwrap();
        let obrisano: Option<String> =
            sqlx::query_scalar("SELECT obrisan_at FROM vozilo WHERE id = ?")
                .bind(vid)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert!(obrisano.is_some());
        let servisa: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM servis WHERE obrisan_at IS NULL")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(servisa, 1);
        assert!(obrisi_klijenta_u(&pool, kid).await.is_err());
    }

    #[tokio::test]
    async fn upis_sa_fakturom_se_ne_brise_bez_fakture_se_brise() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let sa = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, true))
            .await
            .unwrap();
        assert!(obrisi_upis_u(&pool, sa.servis_id).await.is_err());
        let bez = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, false))
            .await
            .unwrap();
        obrisi_upis_u(&pool, bez.servis_id).await.unwrap();
        // podsjetnik koji je zatvorio drugi upis ponovo je otvoren
        let otvorenih: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM podsjetnik WHERE uradjen_servis_id IS NULL")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(otvorenih, 2);
    }

    #[tokio::test]
    async fn uplate_djelimicno_pa_sve() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        // 88 KM, plaća kasnije, sa fakturom
        let a = sacuvaj_servis_u(&pool, servis(vid, "kasnije", 0.0, true))
            .await
            .unwrap();
        // i jedan bez fakture
        let b = sacuvaj_servis_u(&pool, servis(vid, "kasnije", 0.0, false))
            .await
            .unwrap();

        let r = upisi_uplate_u(
            &pool,
            vec![UplataUlaz {
                servis_id: a.servis_id,
                iznos: Some(30.0),
            }],
            "2026-11-28",
        )
        .await
        .unwrap();
        assert_eq!(r[0].ostatak, 58.0);
        let st: String = sqlx::query_scalar("SELECT status FROM faktura WHERE id = ?")
            .bind(a.faktura_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(st, "djelimicno");

        // „Platio sve“ za klijenta: oba servisa, uplata veća od ostatka se ograniči
        let r = upisi_uplate_u(
            &pool,
            vec![
                UplataUlaz {
                    servis_id: a.servis_id,
                    iznos: None,
                },
                UplataUlaz {
                    servis_id: b.servis_id,
                    iznos: Some(1000.0),
                },
            ],
            "2026-11-28",
        )
        .await
        .unwrap();
        assert_eq!(r[0].uplaceno, 58.0);
        assert_eq!(r[1].uplaceno, 88.0);
        let st: String = sqlx::query_scalar("SELECT status FROM faktura WHERE id = ?")
            .bind(a.faktura_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(st, "placena");
        // ništa više nije dug → nova uplata se odbija i ništa se ne upisuje
        assert!(
            upisi_uplate_u(
                &pool,
                vec![UplataUlaz {
                    servis_id: b.servis_id,
                    iznos: None
                }],
                "2026-11-28"
            )
            .await
            .is_err()
        );
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM uplata")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(n, 3);
    }

    #[tokio::test]
    async fn cijene_se_cuvaju_a_stari_servis_ne_mijenja() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        sqlx::query("INSERT INTO stavka (id, sifra, naziv, vrsta, jm, cijena) VALUES (1, '001', 'Zamjena ulja', 'rad', 'usl.', 25)")
            .execute(&pool).await.unwrap();
        let mut s = servis(vid, "gotovina", 0.0, true);
        s.stavke[0].stavka_id = Some(1);
        let r = sacuvaj_servis_u(&pool, s).await.unwrap();
        sacuvaj_cijene_u(
            &pool,
            vec![NovaCijena {
                stavka_id: 1,
                cijena: 30.004,
            }],
        )
        .await
        .unwrap();
        let nova: f64 = sqlx::query_scalar("SELECT cijena FROM stavka WHERE id = 1")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(nova, 30.0);
        let stara: f64 = sqlx::query_scalar(
            "SELECT cijena FROM servis_stavka WHERE servis_id = ? AND stavka_id = 1",
        )
        .bind(r.servis_id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(stara, 25.0);
        assert!(
            sacuvaj_cijene_u(
                &pool,
                vec![NovaCijena {
                    stavka_id: 1,
                    cijena: -1.0
                }]
            )
            .await
            .is_err()
        );
    }

    #[tokio::test]
    async fn termin_iz_poziva_i_dolazak_na_servis() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        sqlx::query("INSERT INTO podsjetnik (vozilo_id, razlog, rok_datum) VALUES (?, 'Ulje + filteri', '2026-11-01')")
            .bind(vid).execute(&pool).await.unwrap();
        let tid = zakazi_termin_u(&pool, NoviTermin {
            vozilo_id: vid, datum: "2026-11-26".into(), vrijeme: Some("09:30".into()),
            opis: "Ulje + filteri".into(), podsjetnik_id: Some(1), danas: "2026-11-20".into(),
        }).await.unwrap();
        let (rez, dat): (String, String) = sqlx::query_as("SELECT rezultat_poziva, datum_poziva FROM podsjetnik WHERE id = 1")
            .fetch_one(&pool).await.unwrap();
        assert_eq!((rez.as_str(), dat.as_str()), ("dolazi", "2026-11-20"));
        // kasniji termin za isto vozilo ne smije se zatvoriti servisom od 26.11.
        zakazi_termin_u(&pool, NoviTermin {
            vozilo_id: vid, datum: "2027-05-01".into(), vrijeme: None, opis: "".into(), podsjetnik_id: None, danas: "2026-11-20".into(),
        }).await.unwrap();

        let r = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, false)).await.unwrap();
        let (st, sid): (String, Option<i64>) = sqlx::query_as("SELECT status, servis_id FROM termin WHERE id = ?")
            .bind(tid).fetch_one(&pool).await.unwrap();
        assert_eq!((st.as_str(), sid), ("dosao", Some(r.servis_id)));
        let kasniji: String = sqlx::query_scalar("SELECT status FROM termin WHERE datum = '2027-05-01'").fetch_one(&pool).await.unwrap();
        assert_eq!(kasniji, "zakazan");
        assert!(zakazi_termin_u(&pool, NoviTermin {
            vozilo_id: vid, datum: "".into(), vrijeme: None, opis: "".into(), podsjetnik_id: None, danas: "2026-11-20".into(),
        }).await.is_err());
    }

    #[tokio::test]
    async fn stavka_sa_nula_ili_minus_kolicinom_ili_minus_cijenom_odbija() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        for (kol, cij) in [(0.0, 25.0), (-2.0, 18.0), (1.0, -5.0), (f64::NAN, 1.0)] {
            let mut s = servis(vid, "gotovina", 0.0, true);
            s.stavke[1].kolicina = kol;
            s.stavke[1].cijena = cij;
            let e = sacuvaj_servis_u(&pool, s).await.unwrap_err();
            assert!(e.contains("Ulje 5W-30"), "{e}");
        }
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM servis").fetch_one(&pool).await.unwrap();
        let f: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM faktura").fetch_one(&pool).await.unwrap();
        assert_eq!((n, f), (0, 0), "ništa se ne smije upisati, ni broj fakture potrošiti");
    }

    #[tokio::test]
    async fn ista_registracija_ne_moze_dva_puta() {
        let pool = baza().await;
        klijent_sa_vozilom(&pool).await; // A12-B-345
        let novi = |reg: &str| NoviKlijent {
            ime: "Drugi".into(),
            telefon: "062".into(),
            adresa: "".into(),
            vozilo: Some(NovoVozilo { registracija: reg.into(), model: "Golf".into(), godiste: None, sasija: "".into() }),
        };
        for reg in ["A12-B-345", "a12b345", " a12 b 345 "] {
            let e = dodaj_klijenta_u(&pool, novi(reg)).await.unwrap_err();
            assert!(e.contains("Amir Kovačević"), "{e}");
        }
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM klijent").fetch_one(&pool).await.unwrap();
        assert_eq!(n, 1, "klijent se ne smije upisati bez vozila");
        // poslije brisanja vlasnika ista tablica se može ponovo upisati (vozilo prodano)
        obrisi_klijenta_u(&pool, 1).await.unwrap();
        assert!(dodaj_klijenta_u(&pool, novi("A12-B-345")).await.is_ok());
    }

    #[tokio::test]
    async fn naknadno_upisan_stariji_servis_ne_mijenja_km_vozila() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, false)).await.unwrap(); // 26.11.2026, 200.000
        let mut stari = servis(vid, "gotovina", 0.0, false);
        stari.datum = "2025-03-01".into();
        stari.km = Some(150_000);
        sacuvaj_servis_u(&pool, stari).await.unwrap();
        let km: i64 = sqlx::query_scalar("SELECT km FROM vozilo WHERE id = ?").bind(vid).fetch_one(&pool).await.unwrap();
        assert_eq!(km, 200_000);
    }

    #[tokio::test]
    async fn placa_kasnije_nula_km_nije_dug() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let mut s = servis(vid, "kasnije", 0.0, false);
        for x in &mut s.stavke {
            x.cijena = 0.0;
        }
        assert!(!sacuvaj_servis_u(&pool, s).await.unwrap().ostaje_dug);
        assert!(sacuvaj_servis_u(&pool, servis(vid, "kasnije", 0.0, false)).await.unwrap().ostaje_dug);
    }
}
