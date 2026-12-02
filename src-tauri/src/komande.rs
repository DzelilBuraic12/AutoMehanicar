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

/// 1234.5 → "1.234,50"
fn fmt_km(n: f64) -> String {
    let s = format!("{:.2}", n.abs());
    let (cijeli, dec) = s.split_once('.').unwrap_or((&s, "00"));
    let mut grupe = Vec::new();
    let b = cijeli.as_bytes();
    let mut i = b.len();
    while i > 3 {
        grupe.push(&cijeli[i - 3..i]);
        i -= 3;
    }
    grupe.push(&cijeli[..i]);
    grupe.reverse();
    format!("{}{},{dec}", if n < 0.0 { "-" } else { "" }, grupe.join("."))
}

/// Neplaćeni ostatak servisa koji zadovoljavaju uslov (isto pravilo kao OSTATAK u upiti.ts).
async fn dug(
    ex: impl sqlx::Executor<'_, Database = Sqlite>,
    uslov: &str,
    id: i64,
) -> Rezultat<f64> {
    sqlx::query_scalar(&format!(
        "SELECT CAST(COALESCE(SUM(ostatak), 0) AS REAL) FROM (
           SELECT CASE
             WHEN f.status IN ('neplacena', 'djelimicno')
               OR (f.id IS NULL AND s.nacin_placanja IN ('kasnije', 'djelimicno'))
             THEN COALESCE((SELECT SUM(iznos) FROM servis_stavka WHERE servis_id = s.id), 0)
                - COALESCE((SELECT SUM(iznos) FROM uplata WHERE servis_id = s.id), 0)
             ELSE 0 END AS ostatak
           FROM servis s JOIN vozilo v ON v.id = s.vozilo_id LEFT JOIN faktura f ON f.id = s.faktura_id
           WHERE s.obrisan_at IS NULL AND {uslov} = ?
         ) WHERE ostatak > 0.005"
    ))
    .bind(id)
    .fetch_one(ex)
    .await
    .map_err(greska)
}

/// Poništi ono što je servis uradio u knjizi: podsjetnici koje je zatvorio se otvaraju,
/// podsjetnici koje je napravio se brišu, a termin koji je označio kao „Došao“ je opet zakazan.
async fn ponisti_efekte_servisa(tx: &mut sqlx::SqliteConnection, servis_id: i64) -> Rezultat<()> {
    sqlx::query("UPDATE podsjetnik SET uradjen_servis_id = NULL WHERE uradjen_servis_id = ?")
        .bind(servis_id)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    sqlx::query("DELETE FROM podsjetnik WHERE iz_servisa_id = ? AND uradjen_servis_id IS NULL")
        .bind(servis_id)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    sqlx::query("UPDATE termin SET status = 'zakazan', servis_id = NULL WHERE servis_id = ? AND status = 'dosao'")
        .bind(servis_id)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    Ok(())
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
    // Vozilo bez tablica (novo, uvoz, probne) — nema sa čim porediti.
    if kljuc_registracije(registracija).is_empty() {
        return Ok(());
    }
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

/// Ručno upisana stavka ulazi u cjenovnik (ako tog naziva još nema), da je sljedeći put ponudi.
/// Šifra: rad 001–099, dio od 101; kad se rad popuni, ide iza najveće šifre.
async fn upisi_u_cjenovnik(tx: &mut sqlx::Transaction<'_, Sqlite>, x: &StavkaServisa) -> Rezultat<()> {
    let naziv = x.opis.trim();
    if naziv.is_empty() {
        return Ok(());
    }
    let postoji: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM stavka WHERE obrisan_at IS NULL AND LOWER(TRIM(naziv)) = LOWER(?)",
    )
    .bind(naziv)
    .fetch_one(&mut **tx)
    .await
    .map_err(greska)?;
    if postoji > 0 {
        return Ok(());
    }
    let najveca: i64 = sqlx::query_scalar("SELECT COALESCE(MAX(CAST(sifra AS INTEGER)), 0) FROM stavka")
        .fetch_one(&mut **tx)
        .await
        .map_err(greska)?;
    let sifra = if x.vrsta == "rad" {
        let r: i64 = sqlx::query_scalar(
            "SELECT COALESCE(MAX(CAST(sifra AS INTEGER)), 0) + 1 FROM stavka WHERE CAST(sifra AS INTEGER) BETWEEN 1 AND 99",
        )
        .fetch_one(&mut **tx)
        .await
        .map_err(greska)?;
        if r <= 99 { r } else { najveca + 1 }
    } else {
        najveca.max(100) + 1
    };
    sqlx::query("INSERT INTO stavka (sifra, naziv, vrsta, jm, cijena) VALUES (printf('%03d', ?), ?, ?, ?, ?)")
        .bind(sifra)
        .bind(naziv)
        .bind(&x.vrsta)
        .bind(&x.jm)
        .bind(x.cijena)
        .execute(&mut **tx)
        .await
        .map_err(greska)?;
    Ok(())
}

#[derive(Deserialize)]
pub struct StavkaServisa {
    pub stavka_id: Option<i64>,
    pub opis: String,
    pub vrsta: String,
    /// Samo informacija (npr. 4 kom) — ne množi cijenu.
    pub kolicina: f64,
    pub jm: String,
    /// Cijena cijele stavke (= iznos na fakturi).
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
    /// Današnji datum (YYYY-MM-DD): datum izdavanja fakture; servis ne smije biti poslije njega.
    pub danas: String,
    /// Podaci firme (JSON iz Postavki) koji se pamte na fakturi.
    #[serde(default)]
    pub firma: Option<String>,
    /// Napomena ispod iznosa na fakturi (npr. „Garancija na rad 6 mjeseci“).
    #[serde(default)]
    pub napomena: Option<String>,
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
    if s.datum.len() != 10 || s.danas.len() != 10 {
        return Err("Neispravan datum.".into());
    }
    if s.datum > s.danas {
        return Err("Datum servisa ne može biti u budućnosti.".into());
    }
    if s.nacin == "ziralno" && !s.napravi_fakturu {
        return Err("Za žiralno plaćanje potrebna je faktura.".into());
    }
    for x in &s.stavke {
        // Rad ili dio mora biti izabran i slagati se sa jedinicom (da se materijal ne upiše kao rad).
        let vrsta_jm = match x.jm.trim() {
            "usl." | "h" => Some("rad"),
            "kom" | "l" | "set" | "par" => Some("dio"),
            _ => None,
        };
        if x.jm.trim().is_empty() || !["rad", "dio"].contains(&x.vrsta.as_str()) || vrsta_jm.is_some_and(|v| v != x.vrsta) {
            return Err(format!("Za „{}“ odaberite da li je rad (usluga, sat) ili dio (kom, l, set, par).", x.opis));
        }
        if !x.kolicina.is_finite() || x.kolicina <= 0.0 {
            return Err(format!("Količina za „{}“ mora biti veća od nule.", x.opis));
        }
        if !x.cijena.is_finite() || x.cijena < 0.0 {
            return Err(format!("Cijena za „{}“ ne može biti negativna.", x.opis));
        }
    }
    for p in &s.podsjetnici {
        if p.razlog.trim().is_empty() {
            return Err("Upišite zbog čega je podsjetnik.".into());
        }
        match p.rok_datum.as_deref() {
            Some(d) if d <= s.datum.as_str() => {
                return Err(format!(
                    "Datum podsjetnika „{}“ mora biti poslije datuma servisa.",
                    p.razlog.trim()
                ))
            }
            None if p.rok_km.is_none() => {
                return Err(format!("Odaberite datum za podsjetnik „{}“.", p.razlog.trim()))
            }
            _ => {}
        }
    }
    let ukupno: f64 = s.stavke.iter().map(|x| x.cijena).sum();
    let ukupno = (ukupno * 100.0).round() / 100.0;
    let placeno = if s.nacin == "djelimicno" {
        s.placeno_sada.clamp(0.0, ukupno)
    } else {
        0.0
    };
    // „Djelimično“ sa punim iznosom je gotovina, a bez ičega plaćeno je „plaća kasnije“.
    let nacin = match s.nacin.as_str() {
        "djelimicno" if placeno >= ukupno - 0.005 => "gotovina",
        "djelimicno" if placeno <= 0.0 => "kasnije",
        n => n,
    };

    let mut tx = pool.begin().await.map_err(greska)?;

    // Kilometraža se upisuje samo ako je očitana (ne prepisuje se zadnja poznata).
    let vlasnik = sqlx::query_scalar::<_, i64>("SELECT klijent_id FROM vozilo WHERE id = ? AND obrisan_at IS NULL")
        .bind(s.vozilo_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(greska)?
        .ok_or("Vozilo nije pronađeno.")?;
    let km = s.km;

    // Servis pamti vlasnika u trenutku servisa (historija ostaje kod njega i kad proda vozilo).
    let servis_id = sqlx::query(
        "INSERT INTO servis (vozilo_id, klijent_id, datum, km, opis, nacin_placanja) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(s.vozilo_id)
    .bind(vlasnik)
    .bind(&s.datum)
    .bind(km)
    .bind(&s.opis)
    .bind(nacin)
    .execute(&mut *tx)
    .await
    .map_err(greska)?
    .last_insert_rowid();

    for x in &s.stavke {
        sqlx::query(
            "INSERT INTO servis_stavka (servis_id, stavka_id, opis, vrsta, kolicina, jm, cijena, iznos)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(servis_id)
        .bind(x.stavka_id)
        .bind(&x.opis)
        .bind(&x.vrsta)
        .bind(x.kolicina)
        .bind(&x.jm)
        .bind(x.cijena)
        .bind(x.cijena)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
        if x.stavka_id.is_none() {
            upisi_u_cjenovnik(&mut tx, x).await?;
        }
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
            "UPDATE podsjetnik SET uradjen_servis_id = ?
             WHERE vozilo_id = ? AND razlog = ? AND uradjen_servis_id IS NULL AND obrisan_at IS NULL",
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
            "INSERT INTO podsjetnik (vozilo_id, razlog, rok_datum, rok_km, iz_servisa_id) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(s.vozilo_id)
        .bind(p.razlog.trim())
        .bind(&p.rok_datum)
        .bind(p.rok_km)
        .bind(servis_id)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    }

    let ostaje_dug = match nacin {
        "kasnije" | "djelimicno" => placeno < ukupno - 0.005,
        _ => false,
    };

    // Faktura se izdaje danas (i za servis upisan naknadno), pa brojevi prate datume.
    let (faktura_id, broj_fakture) = if s.napravi_fakturu {
        let godina: i64 = s
            .danas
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
        let status = match nacin {
            "gotovina" => "placena",
            "djelimicno" if !ostaje_dug => "placena",
            "djelimicno" if placeno > 0.0 => "djelimicno",
            _ => "neplacena",
        };
        let fid = sqlx::query(
            "INSERT INTO faktura (broj, godina, servis_id, datum, status, nacin_placanja,
                                  kupac_ime, kupac_adresa, registracija, model, firma, napomena)
             SELECT ?, ?, ?, ?, ?, ?, k.ime, k.adresa, v.registracija, v.model, ?, NULLIF(TRIM(?), '')
             FROM vozilo v JOIN klijent k ON k.id = v.klijent_id WHERE v.id = ?",
        )
        .bind(broj)
        .bind(godina)
        .bind(servis_id)
        .bind(&s.danas)
        .bind(status)
        .bind(nacin)
        .bind(&s.firma)
        .bind(&s.napomena)
        .bind(s.vozilo_id)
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
            COALESCE((SELECT SUM(iznos) FROM servis_stavka WHERE servis_id = ?1), 0)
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

/// Storno poništava i servis u knjizi (ne računa se u promet): vidi `ponisti_efekte_servisa`.
pub async fn storniraj_fakturu_u(pool: &Pool<Sqlite>, faktura_id: i64) -> Rezultat<()> {
    let mut tx = pool.begin().await.map_err(greska)?;
    let n = sqlx::query(
        "UPDATE faktura SET status = 'stornirana', storno_at = datetime('now', 'localtime')
         WHERE id = ? AND status <> 'stornirana'",
    )
    .bind(faktura_id)
    .execute(&mut *tx)
    .await
    .map_err(greska)?
    .rows_affected();
    if n == 0 {
        return Err("Faktura nije pronađena ili je već stornirana.".into());
    }
    let servis_id: i64 = sqlx::query_scalar("SELECT servis_id FROM faktura WHERE id = ?")
        .bind(faktura_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(greska)?;
    ponisti_efekte_servisa(&mut tx, servis_id).await?;
    tx.commit().await.map_err(greska)
}

// ───────────── Brisanje (soft delete — historija ostaje) ─────────────

/// Briše klijenta i sva njegova vozila iz spiskova. Servisi i fakture ostaju u historiji.
#[tauri::command]
pub async fn obrisi_klijenta(app: AppHandle, klijent_id: i64) -> Rezultat<()> {
    obrisi_klijenta_u(&bazen(&app).await?, klijent_id).await
}

pub async fn obrisi_klijenta_u(pool: &Pool<Sqlite>, klijent_id: i64) -> Rezultat<()> {
    let mut tx = pool.begin().await.map_err(greska)?;
    // Dug za servise dok je bio vlasnik (i za vozila koja je u međuvremenu prodao).
    let duguje = dug(&mut *tx, "s.klijent_id", klijent_id).await?;
    if duguje > 0.005 {
        return Err(format!(
            "Klijent duguje {} KM. Prije brisanja upišite uplatu ili stornirajte fakturu.",
            fmt_km(duguje)
        ));
    }
    sqlx::query(
        "UPDATE termin SET status = 'otkazan'
         WHERE status = 'zakazan' AND vozilo_id IN (SELECT id FROM vozilo WHERE klijent_id = ?)",
    )
    .bind(klijent_id)
    .execute(&mut *tx)
    .await
    .map_err(greska)?;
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
    ponisti_efekte_servisa(&mut tx, servis_id).await?;
    tx.commit().await.map_err(greska)
}

/// Greška pri upisu: briše ZADNJU izdanu fakturu u godini zajedno sa servisom (stavke, uplate;
/// podsjetnici i termin se vraćaju kao prije servisa). Pošto je zadnja, sljedeća faktura dobije
/// isti broj — nema rupe u brojevima. Starija faktura se ne briše (rupa ili prenumeracija već
/// izdanih), nego stornira. Vraća broj koji je oslobođen („550/2026“).
#[tauri::command]
pub async fn obrisi_zadnju_fakturu(app: AppHandle, faktura_id: i64) -> Rezultat<String> {
    obrisi_zadnju_fakturu_u(&bazen(&app).await?, faktura_id).await
}

pub async fn obrisi_zadnju_fakturu_u(pool: &Pool<Sqlite>, faktura_id: i64) -> Rezultat<String> {
    let mut tx = pool.begin().await.map_err(greska)?;
    let (broj, godina, servis_id): (i64, i64, i64) =
        sqlx::query_as("SELECT broj, godina, servis_id FROM faktura WHERE id = ?")
            .bind(faktura_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(greska)?
            .ok_or("Faktura nije pronađena.")?;
    let zadnja: i64 = sqlx::query_scalar("SELECT MAX(broj) FROM faktura WHERE godina = ?")
        .bind(godina)
        .fetch_one(&mut *tx)
        .await
        .map_err(greska)?;
    if broj != zadnja {
        return Err(format!(
            "Može se obrisati samo zadnja izdana faktura ({zadnja:03}/{godina}), da brojevi ostanu redom. Ovu fakturu stornirajte."
        ));
    }
    ponisti_efekte_servisa(&mut tx, servis_id).await?;
    for sql in [
        "DELETE FROM uplata WHERE servis_id = ?",
        "UPDATE servis SET faktura_id = NULL, obrisan_at = datetime('now', 'localtime') WHERE id = ?",
    ] {
        sqlx::query(sql).bind(servis_id).execute(&mut *tx).await.map_err(greska)?;
    }
    sqlx::query("DELETE FROM faktura WHERE id = ?")
        .bind(faktura_id)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    tx.commit().await.map_err(greska)?;
    Ok(format!("{broj:03}/{godina}"))
}

/// Briše vozilo iz spiskova (servisi ostaju u historiji); zakazani termini se otkazuju.
/// Ne može dok na vozilu ima neplaćenih servisa.
#[tauri::command]
pub async fn obrisi_vozilo(app: AppHandle, vozilo_id: i64) -> Rezultat<()> {
    obrisi_vozilo_u(&bazen(&app).await?, vozilo_id).await
}

pub async fn obrisi_vozilo_u(pool: &Pool<Sqlite>, vozilo_id: i64) -> Rezultat<()> {
    let mut tx = pool.begin().await.map_err(greska)?;
    let duguje = dug(&mut *tx, "v.id", vozilo_id).await?;
    if duguje > 0.005 {
        return Err(format!(
            "Za ovo vozilo nije plaćeno {} KM. Prije brisanja upišite uplatu ili stornirajte fakturu.",
            fmt_km(duguje)
        ));
    }
    let n = sqlx::query("UPDATE vozilo SET obrisan_at = datetime('now', 'localtime') WHERE id = ? AND obrisan_at IS NULL")
        .bind(vozilo_id)
        .execute(&mut *tx)
        .await
        .map_err(greska)?
        .rows_affected();
    if n == 0 {
        return Err("Vozilo nije pronađeno.".into());
    }
    sqlx::query("UPDATE termin SET status = 'otkazan' WHERE vozilo_id = ? AND status = 'zakazan'")
        .bind(vozilo_id)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    tx.commit().await.map_err(greska)
}

/// Prodaja vozila: servisna knjiga ide sa vozilom novom vlasniku (stare fakture pamte starog
/// kupca). Ne može dok sadašnji vlasnik duguje za to vozilo.
#[tauri::command]
pub async fn promijeni_vlasnika(app: AppHandle, vozilo_id: i64, klijent_id: i64) -> Rezultat<()> {
    promijeni_vlasnika_u(&bazen(&app).await?, vozilo_id, klijent_id).await
}

pub async fn promijeni_vlasnika_u(pool: &Pool<Sqlite>, vozilo_id: i64, klijent_id: i64) -> Rezultat<()> {
    let mut tx = pool.begin().await.map_err(greska)?;
    let sadasnji: i64 = sqlx::query_scalar("SELECT klijent_id FROM vozilo WHERE id = ? AND obrisan_at IS NULL")
        .bind(vozilo_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(greska)?
        .ok_or("Vozilo nije pronađeno.")?;
    if sadasnji == klijent_id {
        return Err("To je već vlasnik ovog vozila.".into());
    }
    let postoji: Option<i64> = sqlx::query_scalar("SELECT id FROM klijent WHERE id = ? AND obrisan_at IS NULL")
        .bind(klijent_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(greska)?;
    if postoji.is_none() {
        return Err("Novi vlasnik nije pronađen.".into());
    }
    let duguje = dug(&mut *tx, "v.id", vozilo_id).await?;
    if duguje > 0.005 {
        return Err(format!(
            "Za ovo vozilo sadašnji vlasnik duguje {} KM. Prvo upišite uplatu.",
            fmt_km(duguje)
        ));
    }
    sqlx::query("UPDATE vozilo SET klijent_id = ? WHERE id = ?")
        .bind(klijent_id)
        .bind(vozilo_id)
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
            "SELECT CAST(COALESCE((SELECT SUM(iznos) FROM servis_stavka WHERE servis_id = s.id), 0) AS REAL),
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

/// Otkaži termin. Ako je zakazan iz poziva („Dolazi“), poziv se poništava: klijent se opet zove.
#[tauri::command]
pub async fn otkazi_termin(app: AppHandle, termin_id: i64) -> Rezultat<()> {
    otkazi_termin_u(&bazen(&app).await?, termin_id).await
}

pub async fn otkazi_termin_u(pool: &Pool<Sqlite>, termin_id: i64) -> Rezultat<()> {
    let mut tx = pool.begin().await.map_err(greska)?;
    let podsjetnik: Option<Option<i64>> = sqlx::query_scalar(
        "UPDATE termin SET status = 'otkazan' WHERE id = ? AND status = 'zakazan' RETURNING podsjetnik_id",
    )
    .bind(termin_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(greska)?;
    let Some(podsjetnik) = podsjetnik else {
        return Err("Termin nije pronađen ili više nije zakazan.".into());
    };
    if let Some(pid) = podsjetnik {
        sqlx::query(
            "UPDATE podsjetnik SET rezultat_poziva = NULL, datum_poziva = NULL
             WHERE id = ? AND rezultat_poziva = 'dolazi'
               AND NOT EXISTS (SELECT 1 FROM termin WHERE podsjetnik_id = ? AND status = 'zakazan')",
        )
        .bind(pid)
        .bind(pid)
        .execute(&mut *tx)
        .await
        .map_err(greska)?;
    }
    tx.commit().await.map_err(greska)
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
        sqlx::raw_sql(crate::SHEMA_V5).execute(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V6).execute(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V7).execute(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V8).execute(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V9).execute(&pool).await.unwrap();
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
                    cijena: 63.0, // cijena cijele stavke (4,5 l)
                },
            ],
            podsjetnici: vec![PodsjetnikUlaz {
                razlog: "Ulje + filteri".into(),
                rok_datum: Some("2027-11-26".into()),
                rok_km: Some(210_000),
            }],
            razlozi: vec!["Ulje + filteri".into()],
            napravi_fakturu: faktura,
            danas: "2026-11-26".into(),
            firma: None,
            napomena: None,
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
        // podsjetnik prvog servisa (koji je drugi upis zatvorio) ponovo je otvoren,
        // a podsjetnik koji je napravio obrisani upis više ne postoji
        let otvoreni: Vec<Option<i64>> =
            sqlx::query_scalar("SELECT iz_servisa_id FROM podsjetnik WHERE uradjen_servis_id IS NULL")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(otvoreni, vec![Some(sa.servis_id)]);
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
    async fn kolicina_ne_mnozi_cijenu_rucna_stavka_ide_u_cjenovnik_napomena() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let mut s = servis(vid, "gotovina", 0.0, true);
        s.stavke = vec![StavkaServisa {
            stavka_id: None,
            opis: "Pakne prednje".into(),
            vrsta: "dio".into(),
            kolicina: 4.0,
            jm: "kom".into(),
            cijena: 100.0,
        }];
        s.napomena = Some("  Garancija 6 mjeseci ".into());
        let r = sacuvaj_servis_u(&pool, s).await.unwrap();
        let (iznos, napomena): (f64, Option<String>) = sqlx::query_as(
            "SELECT (SELECT SUM(iznos) FROM servis_stavka WHERE servis_id = f.servis_id), napomena FROM faktura f WHERE id = ?",
        )
        .bind(r.faktura_id.unwrap())
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(iznos, 100.0, "4 kom za 100 KM je 100 KM, ne 400");
        assert_eq!(napomena.as_deref(), Some("Garancija 6 mjeseci"));
        // u cjenovniku je (jednom, i kad se upiše ponovo drugim slovima)
        let mut s2 = servis(vid, "gotovina", 0.0, false);
        s2.stavke[1].opis = "pakne PREDNJE".into();
        sacuvaj_servis_u(&pool, s2).await.unwrap();
        let st: Vec<(String, String, String, String, f64)> =
            sqlx::query_as("SELECT sifra, naziv, vrsta, jm, cijena FROM stavka WHERE LOWER(naziv) LIKE 'pakne%'")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(st, vec![("101".into(), "Pakne prednje".into(), "dio".into(), "kom".into(), 100.0)]);
        // rad dobije šifru iz 001–099
        let rad: String = sqlx::query_scalar("SELECT sifra FROM stavka WHERE naziv = 'Zamjena ulja'").fetch_one(&pool).await.unwrap();
        assert_eq!(rad, "001");
        // bez izbora rad/dio, ili materijal (kom) poslan kao rad → ništa se ne upisuje
        for (vrsta, jm) in [("rad", ""), ("rad", "kom"), ("dio", "usl.")] {
            let mut s3 = servis(vid, "gotovina", 0.0, false);
            s3.stavke[0].opis = "Nešto novo".into();
            s3.stavke[0].vrsta = vrsta.into();
            s3.stavke[0].jm = jm.into();
            let e = sacuvaj_servis_u(&pool, s3).await.unwrap_err();
            assert!(e.contains("odaberite da li je rad"), "{e}");
        }
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM stavka WHERE naziv = 'Nešto novo'").fetch_one(&pool).await.unwrap();
        assert_eq!(n, 0);
    }

    #[tokio::test]
    async fn migracija_9_cuva_stare_iznose_i_puni_cjenovnik() {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for sh in [crate::SHEMA_V1, crate::SHEMA_V2, crate::SHEMA_V3, crate::SHEMA_V4, crate::SHEMA_V5, crate::SHEMA_V6, crate::SHEMA_V7, crate::SHEMA_V8] {
            sqlx::raw_sql(sh).execute(&pool).await.unwrap();
        }
        sqlx::raw_sql(
            "INSERT INTO klijent (id, ime) VALUES (1, 'A');
             INSERT INTO vozilo (id, klijent_id, registracija, model) VALUES (1, 1, 'X', 'Golf');
             INSERT INTO servis (id, vozilo_id, datum, opis, nacin_placanja) VALUES (1, 1, '2026-01-01', 'x', 'gotovina');
             INSERT INTO servis_stavka (servis_id, stavka_id, opis, vrsta, kolicina, jm, cijena) VALUES
               (1, 1, 'Zamjena ulja', 'rad', 1, 'usl.', 25),
               (1, NULL, 'Ulje 5W-30 staro', 'dio', 4.5, 'l', 14),
               (1, NULL, 'Pranje motora', 'rad', 1, 'usl.', 10),
               (1, NULL, 'pranje motora', 'rad', 1, 'usl.', 15),
               (1, NULL, 'Zamjena motornog ulja i filtera', 'rad', 1, 'usl.', 30);",
        )
        .execute(&pool)
        .await
        .unwrap();
        let prije: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM stavka").fetch_one(&pool).await.unwrap();
        sqlx::raw_sql(crate::SHEMA_V9).execute(&pool).await.unwrap();
        let ukupno: f64 = sqlx::query_scalar("SELECT SUM(iznos) FROM servis_stavka").fetch_one(&pool).await.unwrap();
        assert_eq!(ukupno, 25.0 + 63.0 + 10.0 + 15.0 + 30.0, "stari iznosi ostaju");
        let nove: Vec<(String, String, f64)> =
            sqlx::query_as("SELECT sifra, naziv, cijena FROM stavka ORDER BY id").fetch_all(&pool).await.unwrap();
        let nove = &nove[prije as usize..];
        assert_eq!(nove.len(), 2, "{nove:?}"); // pranje motora jednom, a naziv iz cjenovnika se ne duplira
        let sifre: std::collections::HashSet<_> =
            sqlx::query_scalar::<_, String>("SELECT sifra FROM stavka").fetch_all(&pool).await.unwrap().into_iter().collect();
        assert_eq!(sifre.len() as i64, prije + 2, "šifre su jedinstvene");
        // vraćena starija kopija (bez iznosa) dobije iznos = količina × cijena
        sqlx::query("INSERT INTO servis_stavka (servis_id, opis, vrsta, kolicina, jm, cijena) VALUES (1, 'Filter', 'dio', 2, 'kom', 9)")
            .execute(&pool)
            .await
            .unwrap();
        let iz: f64 = sqlx::query_scalar("SELECT iznos FROM servis_stavka WHERE opis = 'Filter'").fetch_one(&pool).await.unwrap();
        assert_eq!(iz, 18.0);
    }

    #[tokio::test]
    async fn vozilo_bez_registracije_moze_vise_puta() {
        let pool = baza().await;
        for (ime, tel) in [("Prvi", "061"), ("Drugi", "062")] {
            let k = NoviKlijent {
                ime: ime.into(),
                telefon: tel.into(),
                adresa: "".into(),
                vozilo: Some(NovoVozilo { registracija: " ".into(), model: "Golf 8".into(), godiste: None, sasija: "".into() }),
            };
            let r = dodaj_klijenta_u(&pool, k).await.unwrap();
            let v = r.vozilo_id.unwrap();
            sacuvaj_servis_u(&pool, servis(v, "gotovina", 0.0, false)).await.unwrap();
        }
        let reg: Vec<String> = sqlx::query_scalar("SELECT registracija FROM vozilo").fetch_all(&pool).await.unwrap();
        assert_eq!(reg, vec!["", ""]);
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM servis").fetch_one(&pool).await.unwrap();
        assert_eq!(n, 2);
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

    #[tokio::test]
    async fn vlastiti_podsjetnik_sa_bilo_kojim_datumom() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let mut s = servis(vid, "gotovina", 0.0, false);
        s.podsjetnici[0].rok_datum = Some("2027-02-14".into()); // izabran dan umjesto 12 mjeseci
        s.podsjetnici.push(PodsjetnikUlaz {
            razlog: " Zamjena diskova ".into(),
            rok_datum: Some("2026-12-20".into()),
            rok_km: None,
        });
        sacuvaj_servis_u(&pool, s).await.unwrap();
        let redovi: Vec<(String, Option<String>)> =
            sqlx::query_as("SELECT razlog, rok_datum FROM podsjetnik ORDER BY id").fetch_all(&pool).await.unwrap();
        assert_eq!(
            redovi,
            vec![
                ("Ulje + filteri".into(), Some("2027-02-14".into())),
                ("Zamjena diskova".into(), Some("2026-12-20".into())),
            ]
        );
    }

    #[tokio::test]
    async fn podsjetnik_bez_naziva_ili_roka_ili_prije_servisa_odbija() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let losi = [
            ("", Some("2027-01-01")),
            ("Diskovi", None),
            ("Diskovi", Some("2026-11-26")), // isti dan kao servis
            ("Diskovi", Some("2026-01-01")),
        ];
        for (razlog, rok) in losi {
            let mut s = servis(vid, "gotovina", 0.0, true);
            s.podsjetnici.push(PodsjetnikUlaz {
                razlog: razlog.into(),
                rok_datum: rok.map(Into::into),
                rok_km: None,
            });
            assert!(sacuvaj_servis_u(&pool, s).await.is_err(), "{razlog} {rok:?}");
        }
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM servis").fetch_one(&pool).await.unwrap();
        assert_eq!(n, 0);
    }

    async fn drugi_klijent(pool: &Pool<Sqlite>) -> i64 {
        dodaj_klijenta_u(pool, NoviKlijent { ime: "Novi Vlasnik".into(), telefon: "062".into(), adresa: "".into(), vozilo: None })
            .await
            .unwrap()
            .klijent_id
    }

    #[tokio::test]
    async fn buduci_datum_i_ziralno_bez_fakture_odbija() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let mut s = servis(vid, "gotovina", 0.0, true);
        s.datum = "2026-11-27".into(); // dan poslije „danas“
        assert!(sacuvaj_servis_u(&pool, s).await.unwrap_err().contains("budućnosti"));
        let e = sacuvaj_servis_u(&pool, servis(vid, "ziralno", 0.0, false)).await.unwrap_err();
        assert!(e.contains("žiralno"), "{e}");
        assert!(sacuvaj_servis_u(&pool, servis(vid, "ziralno", 0.0, true)).await.is_ok());
    }

    #[tokio::test]
    async fn naknadni_servis_dobija_fakturu_sa_danasnjim_datumom() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, true)).await.unwrap(); // 001, 26.11.
        let mut stari = servis(vid, "gotovina", 0.0, true);
        stari.datum = "2026-10-01".into();
        let r = sacuvaj_servis_u(&pool, stari).await.unwrap();
        assert_eq!(r.broj_fakture.as_deref(), Some("002/2026"));
        let (fd, sd): (String, String) = sqlx::query_as(
            "SELECT f.datum, s.datum FROM faktura f JOIN servis s ON s.id = f.servis_id WHERE f.id = ?",
        )
        .bind(r.faktura_id).fetch_one(&pool).await.unwrap();
        assert_eq!((fd.as_str(), sd.as_str()), ("2026-11-26", "2026-10-01"));
    }

    #[tokio::test]
    async fn faktura_pamti_kupca_vozilo_i_firmu() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let mut s = servis(vid, "gotovina", 0.0, true);
        s.firma = Some(r#"{"naziv":"Autoservis Arnel"}"#.into());
        let r = sacuvaj_servis_u(&pool, s).await.unwrap();
        sqlx::query("UPDATE klijent SET ime = 'Drugo Ime', adresa = 'Nova 1'").execute(&pool).await.unwrap();
        sqlx::query("UPDATE vozilo SET registracija = 'X11-X-111', model = 'Drugi'").execute(&pool).await.unwrap();
        let f: (String, String, String, String, String) = sqlx::query_as(
            "SELECT kupac_ime, kupac_adresa, registracija, model, firma FROM faktura WHERE id = ?",
        )
        .bind(r.faktura_id).fetch_one(&pool).await.unwrap();
        assert_eq!(f.0, "Amir Kovačević");
        assert_eq!(f.1, "");
        assert_eq!((f.2.as_str(), f.3.as_str()), ("A12-B-345", "VW Golf"));
        assert!(f.4.contains("Arnel"));
    }

    #[tokio::test]
    async fn km_se_ne_prepisuje_kad_nije_ocitana() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, false)).await.unwrap(); // 200.000
        let mut bez = servis(vid, "gotovina", 0.0, false);
        bez.km = None;
        let r = sacuvaj_servis_u(&pool, bez).await.unwrap();
        let km: Option<i64> = sqlx::query_scalar("SELECT km FROM servis WHERE id = ?").bind(r.servis_id).fetch_one(&pool).await.unwrap();
        assert_eq!(km, None);
        let km_vozila: i64 = sqlx::query_scalar("SELECT km FROM vozilo WHERE id = ?").bind(vid).fetch_one(&pool).await.unwrap();
        assert_eq!(km_vozila, 200_000);
    }

    #[tokio::test]
    async fn djelimicno_puni_iznos_je_gotovina_a_nula_je_kasnije() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await; // ukupno 88 KM
        let puno = sacuvaj_servis_u(&pool, servis(vid, "djelimicno", 88.0, true)).await.unwrap();
        let nula = sacuvaj_servis_u(&pool, servis(vid, "djelimicno", 0.0, true)).await.unwrap();
        let red = |id: Option<i64>| {
            let pool = pool.clone();
            async move {
                sqlx::query_as::<_, (String, String)>("SELECT nacin_placanja, status FROM faktura WHERE id = ?")
                    .bind(id).fetch_one(&pool).await.unwrap()
            }
        };
        assert_eq!(red(puno.faktura_id).await, ("gotovina".into(), "placena".into()));
        assert_eq!(red(nula.faktura_id).await, ("kasnije".into(), "neplacena".into()));
        assert!(!puno.ostaje_dug && nula.ostaje_dug);
    }

    #[tokio::test]
    async fn storno_ponistava_podsjetnike_i_termin() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let prvi = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, false)).await.unwrap();
        let tid = zakazi_termin_u(&pool, NoviTermin {
            vozilo_id: vid, datum: "2026-11-26".into(), vrijeme: None, opis: "".into(), podsjetnik_id: None, danas: "2026-11-20".into(),
        }).await.unwrap();
        let drugi = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, true)).await.unwrap();
        storniraj_fakturu_u(&pool, drugi.faktura_id.unwrap()).await.unwrap();
        let otvoreni: Vec<Option<i64>> = sqlx::query_scalar("SELECT iz_servisa_id FROM podsjetnik WHERE uradjen_servis_id IS NULL")
            .fetch_all(&pool).await.unwrap();
        assert_eq!(otvoreni, vec![Some(prvi.servis_id)], "stari podsjetnik otvoren, novi obrisan");
        let st: String = sqlx::query_scalar("SELECT status FROM termin WHERE id = ?").bind(tid).fetch_one(&pool).await.unwrap();
        assert_eq!(st, "zakazan");
    }

    #[tokio::test]
    async fn otkazan_termin_iz_poziva_vraca_klijenta_na_zvanje() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        sqlx::query("INSERT INTO podsjetnik (vozilo_id, razlog, rok_datum) VALUES (?, 'Ulje + filteri', '2026-11-01')")
            .bind(vid).execute(&pool).await.unwrap();
        let tid = zakazi_termin_u(&pool, NoviTermin {
            vozilo_id: vid, datum: "2026-11-30".into(), vrijeme: None, opis: "".into(), podsjetnik_id: Some(1), danas: "2026-11-20".into(),
        }).await.unwrap();
        otkazi_termin_u(&pool, tid).await.unwrap();
        let r: Option<String> = sqlx::query_scalar("SELECT rezultat_poziva FROM podsjetnik WHERE id = 1").fetch_one(&pool).await.unwrap();
        assert_eq!(r, None);
        assert!(otkazi_termin_u(&pool, tid).await.is_err(), "već otkazan");
    }

    #[tokio::test]
    async fn brisanje_klijenta_ili_vozila_sa_dugom_odbija_a_termini_se_otkazuju() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let r = sacuvaj_servis_u(&pool, servis(vid, "kasnije", 0.0, true)).await.unwrap();
        zakazi_termin_u(&pool, NoviTermin {
            vozilo_id: vid, datum: "2026-12-10".into(), vrijeme: None, opis: "".into(), podsjetnik_id: None, danas: "2026-11-26".into(),
        }).await.unwrap();
        let e = obrisi_klijenta_u(&pool, 1).await.unwrap_err();
        assert!(e.contains("88,00 KM"), "{e}");
        assert!(obrisi_vozilo_u(&pool, vid).await.unwrap_err().contains("88,00 KM"));
        oznaci_placenu_u(&pool, r.faktura_id.unwrap(), "2026-11-26").await.unwrap();
        obrisi_vozilo_u(&pool, vid).await.unwrap();
        let st: String = sqlx::query_scalar("SELECT status FROM termin").fetch_one(&pool).await.unwrap();
        assert_eq!(st, "otkazan");
        obrisi_klijenta_u(&pool, 1).await.unwrap();
    }

    #[tokio::test]
    async fn promjena_vlasnika() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let novi = drugi_klijent(&pool).await;
        let r = sacuvaj_servis_u(&pool, servis(vid, "kasnije", 0.0, true)).await.unwrap();
        assert!(promijeni_vlasnika_u(&pool, vid, novi).await.unwrap_err().contains("duguje"));
        oznaci_placenu_u(&pool, r.faktura_id.unwrap(), "2026-11-26").await.unwrap();
        assert!(promijeni_vlasnika_u(&pool, vid, 1).await.is_err(), "isti vlasnik");
        promijeni_vlasnika_u(&pool, vid, novi).await.unwrap();
        let k: i64 = sqlx::query_scalar("SELECT klijent_id FROM vozilo WHERE id = ?").bind(vid).fetch_one(&pool).await.unwrap();
        assert_eq!(k, novi);
        let kupac: String = sqlx::query_scalar("SELECT kupac_ime FROM faktura").fetch_one(&pool).await.unwrap();
        assert_eq!(kupac, "Amir Kovačević", "stara faktura ostaje na starom vlasniku");
    }

    /// Obrisan podsjetnik (iz Obavijesti) ostaje u historiji kakav je: novi servis za isti razlog
    /// ga ne zatvara, nego pravi novi.
    #[tokio::test]
    async fn obrisan_podsjetnik_ostaje_u_historiji() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        sqlx::query("INSERT INTO podsjetnik (vozilo_id, razlog, rok_datum, obrisan_at) VALUES (?, 'Ulje + filteri', '2026-01-01', '2026-03-01 10:00:00')")
            .bind(vid).execute(&pool).await.unwrap();
        sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, false)).await.unwrap();
        let (uradjen, obrisan): (Option<i64>, Option<String>) =
            sqlx::query_as("SELECT uradjen_servis_id, obrisan_at FROM podsjetnik WHERE rok_datum = '2026-01-01'")
                .fetch_one(&pool).await.unwrap();
        assert_eq!((uradjen, obrisan.as_deref()), (None, Some("2026-03-01 10:00:00")));
        let novi: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM podsjetnik WHERE obrisan_at IS NULL AND uradjen_servis_id IS NULL")
            .fetch_one(&pool).await.unwrap();
        assert_eq!(novi, 1, "servis je napravio novi podsjetnik");
    }

    /// Greška u upisu: zadnja faktura se briše sa servisom, a njen broj dobije sljedeća.
    #[tokio::test]
    async fn brisanje_zadnje_fakture_oslobodi_broj() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let a = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, true)).await.unwrap();
        let b = sacuvaj_servis_u(&pool, servis(vid, "djelimicno", 30.0, true)).await.unwrap();
        let e = obrisi_zadnju_fakturu_u(&pool, a.faktura_id.unwrap()).await.unwrap_err();
        assert!(e.contains("samo zadnja") && e.contains("002/2026"), "{e}");
        assert_eq!(obrisi_zadnju_fakturu_u(&pool, b.faktura_id.unwrap()).await.unwrap(), "002/2026");
        let (obrisan, faktura): (Option<String>, Option<i64>) =
            sqlx::query_as("SELECT obrisan_at, faktura_id FROM servis WHERE id = ?").bind(b.servis_id).fetch_one(&pool).await.unwrap();
        assert!(obrisan.is_some() && faktura.is_none());
        let uplata: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM uplata WHERE servis_id = ?").bind(b.servis_id).fetch_one(&pool).await.unwrap();
        assert_eq!(uplata, 0);
        // podsjetnik iz obrisanog servisa nestao, prvi je opet otvoren
        let otvoreni: Vec<Option<i64>> = sqlx::query_scalar("SELECT iz_servisa_id FROM podsjetnik WHERE uradjen_servis_id IS NULL")
            .fetch_all(&pool).await.unwrap();
        assert_eq!(otvoreni, vec![Some(a.servis_id)]);
        // ponovo upisan servis dobije isti broj
        let c = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, true)).await.unwrap();
        assert_eq!(c.broj_fakture.as_deref(), Some("002/2026"));
    }

    /// U 2029. se vide fakture iz 2026: brojevi kreću od 001 svake godine, stare ostaju netaknute.
    #[tokio::test]
    async fn fakture_kroz_godine() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let a = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, true)).await.unwrap();
        let b = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, true)).await.unwrap();
        assert_eq!((a.broj_fakture.as_deref(), b.broj_fakture.as_deref()), (Some("001/2026"), Some("002/2026")));
        for (danas, ocekivano) in [("2027-01-02", "001/2027"), ("2029-03-15", "001/2029"), ("2029-03-16", "002/2029")] {
            let mut s = servis(vid, "gotovina", 0.0, true);
            s.datum = danas.into();
            s.danas = danas.into();
            s.podsjetnici.clear();
            let r = sacuvaj_servis_u(&pool, s).await.unwrap();
            assert_eq!(r.broj_fakture.as_deref(), Some(ocekivano));
        }
        let stare: Vec<(i64, i64, String, String)> =
            sqlx::query_as("SELECT broj, godina, datum, kupac_ime FROM faktura WHERE godina = 2026 ORDER BY broj")
                .fetch_all(&pool).await.unwrap();
        assert_eq!(stare.len(), 2);
        assert_eq!(stare[0], (1, 2026, "2026-11-26".into(), "Amir Kovačević".into()));
        // naknadno upisan servis iz 2026, faktura izdana u 2029 → broj iz 2029
        let mut s = servis(vid, "gotovina", 0.0, true);
        s.datum = "2026-12-20".into();
        s.danas = "2029-03-16".into();
        s.podsjetnici.clear();
        assert_eq!(sacuvaj_servis_u(&pool, s).await.unwrap().broj_fakture.as_deref(), Some("003/2029"));
    }

    /// Prodaja vozila: stari servisi i dug ostaju kod starog vlasnika, novi idu novom.
    #[tokio::test]
    async fn servis_pamti_vlasnika_u_trenutku_servisa() {
        let pool = baza().await;
        let vid = klijent_sa_vozilom(&pool).await;
        let stari: i64 = sqlx::query_scalar("SELECT klijent_id FROM vozilo WHERE id = ?").bind(vid).fetch_one(&pool).await.unwrap();
        let novi = drugi_klijent(&pool).await;
        let prvi = sacuvaj_servis_u(&pool, servis(vid, "gotovina", 0.0, true)).await.unwrap();
        promijeni_vlasnika_u(&pool, vid, novi).await.unwrap();
        let mut s = servis(vid, "kasnije", 0.0, false);
        s.podsjetnici.clear();
        let drugi = sacuvaj_servis_u(&pool, s).await.unwrap();
        let vlasnik = |id: i64| {
            let pool = pool.clone();
            async move {
                sqlx::query_scalar::<_, i64>("SELECT klijent_id FROM servis WHERE id = ?").bind(id).fetch_one(&pool).await.unwrap()
            }
        };
        assert_eq!(vlasnik(prvi.servis_id).await, stari);
        assert_eq!(vlasnik(drugi.servis_id).await, novi);
        // novi vlasnik duguje za svoj servis, stari ne duguje ništa → stari se može obrisati, novi ne
        obrisi_klijenta_u(&pool, stari).await.unwrap();
        assert!(obrisi_klijenta_u(&pool, novi).await.unwrap_err().contains("duguje"));
        // historija starog (obrisanog) klijenta ostaje
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM servis WHERE klijent_id = ? AND obrisan_at IS NULL")
            .bind(stari).fetch_one(&pool).await.unwrap();
        assert_eq!(n, 1);
    }

    #[test]
    fn format_km() {
        assert_eq!(fmt_km(726.0), "726,00");
        assert_eq!(fmt_km(1234.5), "1.234,50");
        assert_eq!(fmt_km(1_234_567.891), "1.234.567,89");
    }
}
