//! „Most“ za automatske testove (tests/e2e): prima Tauri pozive iz test-browsera preko stdin-a
//! (jedan JSON po redu) i izvršava ih istim Rust kodom kao aplikacija, nad zadanom bazom.
//! SQL pozivi (`plugin:sql|select/execute`) vežu parametre i čitaju redove isto kao tauri-plugin-sql.
//!
//! Pokretanje: cargo run --example most -- <putanja-baze> <folder-kopija>

use std::io::{BufRead, Write};
use std::path::PathBuf;

use serde_json::{json, Map, Value};
use servisna_knjiga_lib::{izvoz, komande, sistem, SHEMA_V1, SHEMA_V2, SHEMA_V3, SHEMA_V4, SHEMA_V5, SHEMA_V6, SHEMA_V7, SHEMA_V8, SHEMA_V9};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions, SqliteValueRef};
use sqlx::{Column, Executor, Pool, Row, Sqlite, TypeInfo, ValueRef};

fn arg<T: serde::de::DeserializeOwned>(a: &Value, k: &str) -> Result<T, String> {
    serde_json::from_value(a.get(k).cloned().unwrap_or(Value::Null)).map_err(|e| format!("argument {k}: {e}"))
}

/// Isto kao tauri-plugin-sql: null → NULL, string → TEXT, broj → f64.
fn upit<'q>(sql: &'q str, vrijednosti: &'q [Value]) -> sqlx::query::Query<'q, Sqlite, sqlx::sqlite::SqliteArguments<'q>> {
    let mut q = sqlx::query(sql);
    for v in vrijednosti {
        q = if v.is_null() {
            q.bind(None::<String>)
        } else if let Some(s) = v.as_str() {
            q.bind(s.to_owned())
        } else if let Some(n) = v.as_number() {
            q.bind(n.as_f64().unwrap_or_default())
        } else {
            q.bind(v.to_string())
        };
    }
    q
}

/// Isto kao tauri-plugin-sql decode/sqlite.rs (za tipove koje ova baza koristi).
fn u_json(v: SqliteValueRef) -> Result<Value, String> {
    if v.is_null() {
        return Ok(Value::Null);
    }
    let ime = v.type_info().name().to_string();
    let vl = sqlx::ValueRef::to_owned(&v);
    use sqlx::Value as _;
    Ok(match ime.as_str() {
        "TEXT" => vl.try_decode::<String>().map(Value::String).unwrap_or(Value::Null),
        "REAL" => vl.try_decode::<f64>().map(Value::from).unwrap_or(Value::Null),
        "INTEGER" | "NUMERIC" => vl.try_decode::<i64>().map(Value::from).unwrap_or(Value::Null),
        "BOOLEAN" => vl.try_decode::<bool>().map(Value::Bool).unwrap_or(Value::Null),
        "NULL" => Value::Null,
        drugo => return Err(format!("Nepodržan tip kolone: {drugo}")),
    })
}

fn ok<T: serde::Serialize>(v: Result<T, String>) -> Result<Value, String> {
    v.map(|x| serde_json::to_value(x).unwrap())
}

async fn izvrsi(pool: &Pool<Sqlite>, folder: &PathBuf, cmd: &str, a: &Value) -> Result<Value, String> {
    match cmd {
        "plugin:sql|load" => Ok(a["db"].clone()),
        "plugin:sql|close" => Ok(json!(true)),
        "plugin:sql|execute" => {
            let sql: String = arg(a, "query")?;
            let vals: Vec<Value> = arg(a, "values").unwrap_or_default();
            let r = pool.execute(upit(&sql, &vals)).await.map_err(|e| e.to_string())?;
            Ok(json!([r.rows_affected(), r.last_insert_rowid()]))
        }
        "plugin:sql|select" => {
            let sql: String = arg(a, "query")?;
            let vals: Vec<Value> = arg(a, "values").unwrap_or_default();
            let redovi = pool.fetch_all(upit(&sql, &vals)).await.map_err(|e| e.to_string())?;
            let mut out = Vec::new();
            for r in redovi {
                let mut m = Map::new();
                for (i, c) in r.columns().iter().enumerate() {
                    m.insert(c.name().to_string(), u_json(r.try_get_raw(i).map_err(|e| e.to_string())?)?);
                }
                out.push(Value::Object(m));
            }
            Ok(Value::Array(out))
        }
        "dodaj_klijenta" => ok(komande::dodaj_klijenta_u(pool, arg(a, "k")?).await),
        "sacuvaj_servis" => ok(komande::sacuvaj_servis_u(pool, arg(a, "s")?).await),
        "oznaci_placenu" => ok(komande::oznaci_placenu_u(pool, arg(a, "fakturaId")?, &arg::<String>(a, "datum")?).await),
        "storniraj_fakturu" => ok(komande::storniraj_fakturu_u(pool, arg(a, "fakturaId")?).await),
        "obrisi_klijenta" => ok(komande::obrisi_klijenta_u(pool, arg(a, "klijentId")?).await),
        "obrisi_upis" => ok(komande::obrisi_upis_u(pool, arg(a, "servisId")?).await),
        "upisi_uplate" => ok(komande::upisi_uplate_u(pool, arg(a, "uplate")?, &arg::<String>(a, "datum")?).await),
        "zakazi_termin" => ok(komande::zakazi_termin_u(pool, arg(a, "t")?).await),
        "otkazi_termin" => ok(komande::otkazi_termin_u(pool, arg(a, "terminId")?).await),
        "obrisi_vozilo" => ok(komande::obrisi_vozilo_u(pool, arg(a, "voziloId")?).await),
        "promijeni_vlasnika" => ok(komande::promijeni_vlasnika_u(pool, arg(a, "voziloId")?, arg(a, "klijentId")?).await),
        "izvjestaj_godine" => ok(izvoz::izvjestaj_u(pool, arg(a, "godina")?).await),
        "izvoz_excel" => ok(izvoz::izvoz_excel_u(pool, arg(a, "godina")?, &arg::<String>(a, "firma")?, &arg::<String>(a, "putanja")?).await),
        "obrisi_zadnju_fakturu" => ok(komande::obrisi_zadnju_fakturu_u(pool, arg(a, "fakturaId")?).await),
        "sacuvaj_cijene" => ok(komande::sacuvaj_cijene_u(pool, arg(a, "cijene")?).await),
        "hash_lozinke" => ok(sistem::hash_lozinke(arg(a, "lozinka")?)),
        "provjeri_lozinku" => Ok(json!(sistem::provjeri_lozinku(arg(a, "lozinka")?, arg(a, "hash")?))),
        "lista_stampaca" => ok(sistem::lista_stampaca().await),
        "zadani_folder_kopija" => Ok(json!(folder.to_string_lossy())),
        // U aplikaciji Rust čita postavke (i USB folder) iz postavke.json; ovdje ih šalje test.
        "napravi_kopiju" => {
            let usb: Option<String> = arg(a, "usb").unwrap_or_default();
            let postavke = a.get("postavke").cloned();
            ok(sistem::napravi_kopije(pool, folder, usb.as_deref().map(std::path::Path::new), &arg::<String>(a, "vrsta")?, postavke.as_ref()).await)
        }
        "lista_kopija" => {
            let usb: Option<String> = arg(a, "usb").unwrap_or_default();
            Ok(serde_json::to_value(sistem::lista_kopija_u(folder, usb.as_deref().map(std::path::Path::new))).unwrap())
        }
        "vrati_kopiju" => {
            let p: String = arg(a, "putanja")?;
            sistem::napravi_kopiju_sa_postavkama(pool, folder, "prije-vracanja", a.get("postavke")).await?;
            ok(sistem::vrati_kopiju_u(pool, &p).await)
        }
        // Kao na macOS-u: nema direktne štampe → aplikacija otvara prozor za štampu.
        "stampaj" | "sacuvaj_pdf" => Err(servisna_knjiga_lib::stampa::NEPODRZANO.into()),
        _ => Err(format!("most: nepoznata komanda {cmd}")),
    }
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let mut argv = std::env::args().skip(1);
    let baza = argv.next().expect("putanja baze");
    let folder = PathBuf::from(argv.next().expect("folder kopija"));
    let nova = !std::path::Path::new(&baza).exists();
    let opts = SqliteConnectOptions::new().filename(&baza).create_if_missing(true);
    let pool = SqlitePoolOptions::new().max_connections(5).connect_with(opts).await.unwrap();
    if nova {
        for s in [SHEMA_V1, SHEMA_V2, SHEMA_V3, SHEMA_V4, SHEMA_V5, SHEMA_V6, SHEMA_V7, SHEMA_V8, SHEMA_V9] {
            sqlx::raw_sql(s).execute(&pool).await.unwrap();
        }
    }
    println!("{}", json!({ "spreman": true }));

    let stdin = std::io::stdin();
    for linija in stdin.lock().lines() {
        let Ok(linija) = linija else { break };
        let poruka: Value = match serde_json::from_str(&linija) {
            Ok(v) => v,
            Err(_) => continue,
        };
        let id = poruka["id"].clone();
        let cmd = poruka["cmd"].as_str().unwrap_or_default().to_string();
        let rez = izvrsi(&pool, &folder, &cmd, &poruka["args"]).await;
        let izlaz = match rez {
            Ok(v) => json!({ "id": id, "ok": v }),
            Err(e) => json!({ "id": id, "err": e }),
        };
        let mut out = std::io::stdout().lock();
        writeln!(out, "{izlaz}").unwrap();
        out.flush().unwrap();
    }
}
