//! Izvještaj za knjigovođu za jednu godinu: promet po mjesecima, izdane fakture i uplate.
//! Isti podaci idu u Excel (ovdje, rust_xlsxwriter) i u PDF (ekran „Izvještaj za knjigovođu“ u aplikaciji).
//! Pravila su ista kao u aplikaciji: stornirane fakture se ne računaju u promet ni u fakturisano;
//! „nije naplaćeno“ = neplaćena/djelimična faktura ili servis bez fakture „plaća kasnije“/„djelimično“.

use rust_xlsxwriter::{Color, ExcelDateTime, Format, FormatAlign, FormatBorder, Formula, Workbook, XlsxError};
use serde::Serialize;
use sqlx::{Pool, Sqlite};
use tauri::AppHandle;

use crate::komande::bazen;

type Rezultat<T> = Result<T, String>;

fn greska(e: impl std::fmt::Display) -> String {
    format!("Izvještaj nije napravljen: {e}")
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct MjesecIzvjestaja {
    /// 1–12
    pub mjesec: i64,
    pub servisa: i64,
    pub rad: f64,
    pub dijelovi: f64,
    /// Zbir servisa u mjesecu (bez storniranih) — isto kao „Po mjesecima“ u aplikaciji.
    pub promet: f64,
    /// Zbir faktura izdanih u mjesecu (bez storniranih).
    pub fakturisano: f64,
    pub nenaplaceno: f64,
}

#[derive(Serialize, Debug, Clone)]
pub struct FakturaIzvjestaja {
    pub broj: i64,
    pub godina: i64,
    /// Datum izdavanja (YYYY-MM-DD)
    pub datum: String,
    pub datum_usluge: String,
    pub kupac: String,
    pub adresa: String,
    pub registracija: String,
    pub model: String,
    /// Gotovina | Žiralno | Djelimično | Odgođeno
    pub nacin: String,
    /// placena | neplacena | djelimicno | stornirana
    pub status: String,
    pub iznos: f64,
    pub placeno: f64,
    pub ostatak: f64,
}

#[derive(Serialize, Debug, Clone)]
pub struct UplataIzvjestaja {
    pub datum: String,
    pub iznos: f64,
    pub kupac: String,
    pub registracija: String,
    /// "012/2026" ili None (servis bez fakture)
    pub faktura: Option<String>,
    pub opis: String,
}

#[derive(Serialize, Debug, Clone)]
pub struct Izvjestaj {
    pub godina: i64,
    pub mjeseci: Vec<MjesecIzvjestaja>,
    pub fakture: Vec<FakturaIzvjestaja>,
    pub uplate: Vec<UplataIzvjestaja>,
}

pub const MJESECI: [&str; 12] = [
    "Januar", "Februar", "Mart", "April", "Maj", "Juni", "Juli", "August", "Septembar", "Oktobar", "Novembar", "Decembar",
];

fn nacin(n: &str) -> String {
    match n {
        "gotovina" => "Gotovina",
        "ziralno" => "Žiralno",
        "djelimicno" => "Djelimično",
        "kasnije" => "Odgođeno",
        x => x,
    }
    .to_string()
}

pub fn status_labela(s: &str) -> &'static str {
    match s {
        "placena" => "Plaćena",
        "djelimicno" => "Djelimično plaćena",
        "stornirana" => "Stornirana",
        _ => "Nije plaćena",
    }
}

fn zaokruzi(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

pub async fn izvjestaj_u(pool: &Pool<Sqlite>, godina: i64) -> Rezultat<Izvjestaj> {
    let g = godina.to_string();

    // ── po mjesecima (po datumu servisa) ──
    let redovi: Vec<(i64, i64, f64, f64, f64)> = sqlx::query_as(
        "WITH sv AS (
           SELECT s.id, s.datum, s.nacin_placanja, f.status,
                  COALESCE((SELECT SUM(kolicina * cijena) FROM servis_stavka WHERE servis_id = s.id), 0) AS iznos,
                  COALESCE((SELECT SUM(kolicina * cijena) FROM servis_stavka WHERE servis_id = s.id AND vrsta = 'rad'), 0) AS rad,
                  COALESCE((SELECT SUM(iznos) FROM uplata WHERE servis_id = s.id), 0) AS uplaceno
           FROM servis s LEFT JOIN faktura f ON f.id = s.faktura_id
           WHERE s.obrisan_at IS NULL AND substr(s.datum, 1, 4) = ?
         )
         SELECT CAST(substr(datum, 6, 2) AS INTEGER) AS m,
                SUM(CASE WHEN status IS 'stornirana' THEN 0 ELSE 1 END),
                CAST(COALESCE(SUM(CASE WHEN status IS 'stornirana' THEN 0 ELSE rad END), 0) AS REAL),
                CAST(COALESCE(SUM(CASE WHEN status IS 'stornirana' THEN 0 ELSE iznos END), 0) AS REAL),
                CAST(COALESCE(SUM(CASE
                  WHEN (status IN ('neplacena', 'djelimicno')
                        OR (status IS NULL AND nacin_placanja IN ('kasnije', 'djelimicno')))
                       AND iznos - uplaceno > 0.005 THEN iznos - uplaceno
                  ELSE 0 END), 0) AS REAL)
         FROM sv GROUP BY m",
    )
    .bind(&g)
    .fetch_all(pool)
    .await
    .map_err(greska)?;
    let fakturisano: Vec<(i64, f64)> = sqlx::query_as(
        "SELECT CAST(substr(f.datum, 6, 2) AS INTEGER) AS m,
                CAST(COALESCE(SUM((SELECT SUM(kolicina * cijena) FROM servis_stavka WHERE servis_id = f.servis_id)), 0) AS REAL)
         FROM faktura f WHERE f.godina = ? AND f.status <> 'stornirana' GROUP BY m",
    )
    .bind(godina)
    .fetch_all(pool)
    .await
    .map_err(greska)?;
    let mjeseci = (1..=12)
        .map(|m| {
            let r = redovi.iter().find(|r| r.0 == m);
            let (servisa, rad, promet, nenaplaceno) = r.map(|r| (r.1, r.2, r.3, r.4)).unwrap_or_default();
            MjesecIzvjestaja {
                mjesec: m,
                servisa,
                rad: zaokruzi(rad),
                dijelovi: zaokruzi(promet - rad),
                promet: zaokruzi(promet),
                fakturisano: zaokruzi(fakturisano.iter().find(|f| f.0 == m).map(|f| f.1).unwrap_or_default()),
                nenaplaceno: zaokruzi(nenaplaceno),
            }
        })
        .collect();

    // ── izdane fakture u godini (kupac i vozilo kako su zapamćeni na fakturi) ──
    #[allow(clippy::type_complexity)]
    let f: Vec<(i64, i64, String, String, String, String, String, String, String, String, f64, f64)> = sqlx::query_as(
        "SELECT f.broj, f.godina, f.datum, s.datum,
                COALESCE(f.kupac_ime, k.ime), COALESCE(f.kupac_adresa, k.adresa, ''),
                COALESCE(f.registracija, v.registracija), COALESCE(f.model, v.model),
                f.nacin_placanja, f.status,
                CAST(COALESCE((SELECT SUM(kolicina * cijena) FROM servis_stavka WHERE servis_id = s.id), 0) AS REAL),
                CAST(COALESCE((SELECT SUM(iznos) FROM uplata WHERE servis_id = s.id), 0) AS REAL)
         FROM faktura f
         JOIN servis s ON s.id = f.servis_id
         JOIN vozilo v ON v.id = s.vozilo_id
         JOIN klijent k ON k.id = v.klijent_id
         WHERE f.godina = ? ORDER BY f.broj",
    )
    .bind(godina)
    .fetch_all(pool)
    .await
    .map_err(greska)?;
    let fakture = f
        .into_iter()
        .map(|(broj, godina, datum, datum_usluge, kupac, adresa, registracija, model, n, status, iznos, uplaceno)| {
            // Neplaćena sa uplatom = djelimično plaćena (isto kao u aplikaciji).
            let status = if status == "neplacena" && uplaceno > 0.005 { "djelimicno".to_string() } else { status };
            let (placeno, ostatak) = match status.as_str() {
                "placena" => (iznos, 0.0),
                "stornirana" => (0.0, 0.0),
                _ => (uplaceno, (iznos - uplaceno).max(0.0)),
            };
            FakturaIzvjestaja {
                broj, godina, datum, datum_usluge, kupac, adresa, registracija, model,
                nacin: nacin(&n), status, iznos: zaokruzi(iznos), placeno: zaokruzi(placeno), ostatak: zaokruzi(ostatak),
            }
        })
        .collect();

    // ── uplate u godini (dugovi, žiralno, djelimično; gotovina plaćena odmah nema posebnu uplatu) ──
    #[allow(clippy::type_complexity)]
    let u: Vec<(String, f64, String, String, Option<i64>, Option<i64>, Option<String>, String)> = sqlx::query_as(
        "SELECT u.datum, u.iznos, COALESCE(f.kupac_ime, k.ime), COALESCE(f.registracija, v.registracija),
                f.broj, f.godina, f.status, s.opis
         FROM uplata u
         JOIN servis s ON s.id = u.servis_id AND s.obrisan_at IS NULL
         JOIN vozilo v ON v.id = s.vozilo_id
         JOIN klijent k ON k.id = COALESCE(s.klijent_id, v.klijent_id)
         LEFT JOIN faktura f ON f.id = s.faktura_id
         WHERE substr(u.datum, 1, 4) = ? ORDER BY u.datum, u.id",
    )
    .bind(&g)
    .fetch_all(pool)
    .await
    .map_err(greska)?;
    // Povrat novca kupcu poslije storna — kao negativna uplata na dan povrata.
    let povrati: Vec<(String, f64, String, String, Option<i64>, Option<i64>, Option<String>, String)> = sqlx::query_as(
        "SELECT f.povrat_datum, -f.povrat_iznos, COALESCE(f.kupac_ime, k.ime), COALESCE(f.registracija, v.registracija),
                f.broj, f.godina, f.status, 'Povrat novca kupcu'
         FROM faktura f
         JOIN servis s ON s.id = f.servis_id
         JOIN vozilo v ON v.id = s.vozilo_id
         JOIN klijent k ON k.id = COALESCE(s.klijent_id, v.klijent_id)
         WHERE f.povrat_datum IS NOT NULL AND substr(f.povrat_datum, 1, 4) = ?",
    )
    .bind(&g)
    .fetch_all(pool)
    .await
    .map_err(greska)?;
    let mut u = u;
    u.extend(povrati);
    u.sort_by(|a, b| a.0.cmp(&b.0));
    let uplate = u
        .into_iter()
        .map(|(datum, iznos, kupac, registracija, broj, fg, status, opis)| UplataIzvjestaja {
            datum,
            iznos: zaokruzi(iznos),
            kupac,
            registracija,
            // Uplata na fakturu koja je poslije stornirana — da knjigovođa vidi zašto.
            faktura: broj.zip(fg).map(|(b, g)| {
                format!("{b:03}/{g}{}", if status.as_deref() == Some("stornirana") { " (storno)" } else { "" })
            }),
            opis,
        })
        .collect();

    Ok(Izvjestaj { godina, mjeseci, fakture, uplate })
}

#[tauri::command]
pub async fn izvjestaj_godine(app: AppHandle, godina: i64) -> Rezultat<Izvjestaj> {
    izvjestaj_u(&bazen(&app).await?, godina).await
}

// ───────────── Excel ─────────────

fn datum(iso: &str) -> Result<ExcelDateTime, XlsxError> {
    ExcelDateTime::parse_from_str(iso.get(0..10).unwrap_or(iso))
}

/// Excel sa tri lista: „Po mjesecima“, „Fakture“, „Uplate“. `firma` = naziv za naslov.
pub fn napravi_excel(iz: &Izvjestaj, firma: &str, putanja: &std::path::Path) -> Result<(), XlsxError> {
    let mut wb = Workbook::new();
    let km = "#,##0.00";
    let bakar = Color::RGB(0xF3_E7_D8);
    let naslov = Format::new().set_bold().set_font_size(14);
    let sitno = Format::new().set_font_color(Color::RGB(0x6B_63_5B)).set_italic();
    let zaglavlje = Format::new().set_bold().set_background_color(bakar).set_border_bottom(FormatBorder::Thin).set_text_wrap();
    let zaglavlje_d = zaglavlje.clone().set_align(FormatAlign::Right);
    let broj = Format::new().set_num_format(km);
    let cijeli = Format::new().set_num_format("0");
    let dat = Format::new().set_num_format("dd.mm.yyyy").set_align(FormatAlign::Left);
    let ukupno_t = Format::new().set_bold().set_border_top(FormatBorder::Thin);
    let ukupno_n = ukupno_t.clone().set_num_format(km);
    let ukupno_c = ukupno_t.clone().set_num_format("0");
    let storno = Format::new().set_font_color(Color::RGB(0x8A_84_7D)).set_italic();
    let storno_n = storno.clone().set_num_format(km);
    let storno_d = storno.clone().set_num_format("dd.mm.yyyy").set_align(FormatAlign::Left);
    let g = iz.godina;

    // ── Po mjesecima ──
    {
        let ws = wb.add_worksheet();
        ws.set_name("Po mjesecima")?;
        ws.write_string_with_format(0, 0, format!("{firma} — promet {g}. godine"), &naslov)?;
        ws.write_string_with_format(
            1, 0,
            "Bez PDV-a. Stornirane fakture se ne računaju. Promet = svi servisi u mjesecu; fakturisano = fakture izdane u mjesecu.",
            &sitno,
        )?;
        let kolone = ["Mjesec", "Servisa", "Rad KM", "Dijelovi KM", "Promet KM", "Fakturisano KM", "Nije naplaćeno KM"];
        for (c, k) in kolone.iter().enumerate() {
            ws.write_string_with_format(3, c as u16, *k, if c == 0 { &zaglavlje } else { &zaglavlje_d })?;
        }
        for (i, m) in iz.mjeseci.iter().enumerate() {
            let r = 4 + i as u32;
            ws.write_string(r, 0, MJESECI[i])?;
            ws.write_number_with_format(r, 1, m.servisa as f64, &cijeli)?;
            for (c, v) in [m.rad, m.dijelovi, m.promet, m.fakturisano, m.nenaplaceno].iter().enumerate() {
                ws.write_number_with_format(r, 2 + c as u16, *v, &broj)?;
            }
        }
        ws.write_string_with_format(16, 0, format!("Ukupno {g}."), &ukupno_t)?;
        let zbir = |f: fn(&MjesecIzvjestaja) -> f64| zaokruzi(iz.mjeseci.iter().map(f).sum());
        let sume = [
            zbir(|m| m.servisa as f64), zbir(|m| m.rad), zbir(|m| m.dijelovi), zbir(|m| m.promet),
            zbir(|m| m.fakturisano), zbir(|m| m.nenaplaceno),
        ];
        for (c, s) in sume.iter().enumerate() {
            let slovo = (b'B' + c as u8) as char;
            let f = Formula::new(format!("=SUM({slovo}5:{slovo}16)")).set_result(s.to_string());
            ws.write_formula_with_format(16, 1 + c as u16, f, if c == 0 { &ukupno_c } else { &ukupno_n })?;
        }
        ws.set_column_width(0, 16)?;
        ws.set_column_width(1, 10)?;
        for c in 2..=6 {
            ws.set_column_width(c, 16)?;
        }
        ws.set_row_height(3, 30)?;
        ws.set_freeze_panes(4, 0)?;
    }

    // ── Fakture ──
    {
        let ws = wb.add_worksheet();
        ws.set_name("Fakture")?;
        ws.write_string_with_format(0, 0, format!("{firma} — izdane fakture {g}."), &naslov)?;
        ws.write_string_with_format(1, 0, "Kupac i vozilo kako piše na fakturi. Stornirane su sive i ne ulaze u ukupno.", &sitno)?;
        let kolone = [
            "Broj", "Datum izdavanja", "Datum usluge", "Kupac", "Adresa", "Registracija", "Vozilo", "Način plaćanja",
            "Iznos KM", "Plaćeno KM", "Ostatak KM", "Status",
        ];
        for (c, k) in kolone.iter().enumerate() {
            ws.write_string_with_format(3, c as u16, *k, if (8..=10).contains(&c) { &zaglavlje_d } else { &zaglavlje })?;
        }
        let obicno = Format::new();
        let mut r = 4u32;
        for f in &iz.fakture {
            let st = f.status == "stornirana";
            let (t, n, d) = if st { (&storno, &storno_n, &storno_d) } else { (&obicno, &broj, &dat) };
            ws.write_string_with_format(r, 0, format!("{:03}/{}", f.broj, f.godina), t)?;
            ws.write_datetime_with_format(r, 1, datum(&f.datum)?, d)?;
            ws.write_datetime_with_format(r, 2, datum(&f.datum_usluge)?, d)?;
            ws.write_string_with_format(r, 3, &f.kupac, t)?;
            ws.write_string_with_format(r, 4, &f.adresa, t)?;
            ws.write_string_with_format(r, 5, &f.registracija, t)?;
            ws.write_string_with_format(r, 6, &f.model, t)?;
            ws.write_string_with_format(r, 7, &f.nacin, t)?;
            ws.write_number_with_format(r, 8, f.iznos, n)?;
            ws.write_number_with_format(r, 9, f.placeno, n)?;
            ws.write_number_with_format(r, 10, f.ostatak, n)?;
            ws.write_string_with_format(r, 11, status_labela(&f.status), t)?;
            r += 1;
        }
        let zadnji = r; // 1-based zadnji red podataka = r
        ws.write_string_with_format(r, 0, "Ukupno (bez storniranih)", &ukupno_t)?;
        for c in 1..=7u16 {
            ws.write_blank(r, c, &ukupno_t)?;
        }
        let vazece = iz.fakture.iter().filter(|f| f.status != "stornirana");
        let sume: [f64; 3] = vazece.fold([0.0; 3], |a, f| [a[0] + f.iznos, a[1] + f.placeno, a[2] + f.ostatak]);
        for (i, s) in sume.iter().enumerate() {
            let slovo = (b'I' + i as u8) as char;
            let f = Formula::new(format!("=SUMIF($L$5:$L${zadnji},\"<>Stornirana\",{slovo}5:{slovo}{zadnji})"))
                .set_result(zaokruzi(*s).to_string());
            ws.write_formula_with_format(r, 8 + i as u16, f, &ukupno_n)?;
        }
        ws.write_blank(r, 11, &ukupno_t)?;
        if !iz.fakture.is_empty() {
            ws.autofilter(3, 0, r - 1, 11)?;
        }
        for (c, w) in [10, 14, 13, 26, 30, 13, 24, 15, 13, 13, 13, 18].iter().enumerate() {
            ws.set_column_width(c as u16, *w)?;
        }
        ws.set_freeze_panes(4, 0)?;
    }

    // ── Uplate ──
    {
        let ws = wb.add_worksheet();
        ws.set_name("Uplate")?;
        ws.write_string_with_format(0, 0, format!("{firma} — uplate {g}."), &naslov)?;
        ws.write_string_with_format(
            1, 0,
            "Naknadne i djelimične uplate (dugovi, žiralno). Servis plaćen gotovinom odmah nema posebnu uplatu.",
            &sitno,
        )?;
        let kolone = ["Datum", "Kupac", "Registracija", "Faktura", "Servis", "Iznos KM"];
        for (c, k) in kolone.iter().enumerate() {
            ws.write_string_with_format(3, c as u16, *k, if c == 5 { &zaglavlje_d } else { &zaglavlje })?;
        }
        let mut r = 4u32;
        for u in &iz.uplate {
            ws.write_datetime_with_format(r, 0, datum(&u.datum)?, &dat)?;
            ws.write_string(r, 1, &u.kupac)?;
            ws.write_string(r, 2, &u.registracija)?;
            ws.write_string(r, 3, u.faktura.as_deref().unwrap_or("bez fakture"))?;
            ws.write_string(r, 4, &u.opis)?;
            ws.write_number_with_format(r, 5, u.iznos, &broj)?;
            r += 1;
        }
        ws.write_string_with_format(r, 0, "Ukupno", &ukupno_t)?;
        for c in 1..=4u16 {
            ws.write_blank(r, c, &ukupno_t)?;
        }
        let s = zaokruzi(iz.uplate.iter().map(|u| u.iznos).sum());
        ws.write_formula_with_format(r, 5, Formula::new(format!("=SUM(F5:F{r})")).set_result(s.to_string()), &ukupno_n)?;
        for (c, w) in [12, 26, 13, 12, 34, 13].iter().enumerate() {
            ws.set_column_width(c as u16, *w)?;
        }
        ws.set_freeze_panes(4, 0)?;
    }

    wb.save(putanja)
}

/// Excel za knjigovođu u izabrani fajl (putanja iz prozora „Sačuvaj kao“).
#[tauri::command]
pub async fn izvoz_excel(app: AppHandle, godina: i64, firma: String, putanja: String) -> Rezultat<String> {
    izvoz_excel_u(&bazen(&app).await?, godina, &firma, &putanja).await
}

pub async fn izvoz_excel_u(pool: &Pool<Sqlite>, godina: i64, firma: &str, putanja: &str) -> Rezultat<String> {
    let iz = izvjestaj_u(pool, godina).await?;
    let mut p = std::path::PathBuf::from(putanja);
    if p.extension().is_none_or(|e| !e.eq_ignore_ascii_case("xlsx")) {
        p.set_extension("xlsx");
    }
    napravi_excel(&iz, firma, &p).map_err(|e| match e {
        XlsxError::IoError(io) => format!("Fajl se ne može sačuvati (možda je otvoren u Excelu?): {io}"),
        e => greska(e),
    })?;
    Ok(p.to_string_lossy().into_owned())
}

#[cfg(test)]
mod testovi {
    use super::*;
    use crate::komande::{dodaj_klijenta_u, sacuvaj_servis_u, storniraj_fakturu_u, NoviKlijent, NoviServis, NovoVozilo, StavkaServisa};
    use sqlx::sqlite::SqlitePoolOptions;

    async fn baza() -> Pool<Sqlite> {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for s in [crate::SHEMA_V1, crate::SHEMA_V2, crate::SHEMA_V4, crate::SHEMA_V5, crate::SHEMA_V6, crate::SHEMA_V7, crate::SHEMA_V8] {
            sqlx::raw_sql(s).execute(&pool).await.unwrap();
        }
        pool
    }

    fn servis(vid: i64, datum: &str, danas: &str, nacin: &str, rad: f64, dio: f64) -> NoviServis {
        NoviServis {
            vozilo_id: vid, datum: datum.into(), km: None, opis: "Servis".into(), nacin: nacin.into(), placeno_sada: 0.0,
            stavke: vec![
                StavkaServisa { stavka_id: None, opis: "Rad".into(), vrsta: "rad".into(), kolicina: 1.0, jm: "usl.".into(), cijena: rad },
                StavkaServisa { stavka_id: None, opis: "Filter".into(), vrsta: "dio".into(), kolicina: 2.0, jm: "kom".into(), cijena: dio },
            ],
            podsjetnici: vec![], razlozi: vec![], napravi_fakturu: true, danas: danas.into(), firma: None,
        }
    }

    #[tokio::test]
    async fn izvjestaj_i_excel_za_godinu() {
        let pool = baza().await;
        let k = dodaj_klijenta_u(&pool, NoviKlijent {
            ime: "Emir Hodžić".into(), telefon: "061".into(), adresa: "Viteška 14".into(),
            vozilo: Some(NovoVozilo { registracija: "A12-B-345".into(), model: "VW Golf".into(), godiste: None, sasija: "".into() }),
        }).await.unwrap();
        let vid = k.vozilo_id.unwrap();
        sacuvaj_servis_u(&pool, servis(vid, "2026-03-10", "2026-03-10", "gotovina", 30.0, 10.0)).await.unwrap(); // 50
        sacuvaj_servis_u(&pool, servis(vid, "2026-03-20", "2026-03-20", "kasnije", 20.0, 5.0)).await.unwrap(); // 30, dug
        let st = sacuvaj_servis_u(&pool, servis(vid, "2026-05-02", "2026-05-02", "gotovina", 100.0, 0.0)).await.unwrap();
        storniraj_fakturu_u(&pool, st.faktura_id.unwrap()).await.unwrap();
        sacuvaj_servis_u(&pool, servis(vid, "2025-12-30", "2025-12-30", "gotovina", 99.0, 0.0)).await.unwrap(); // druga godina

        let iz = izvjestaj_u(&pool, 2026).await.unwrap();
        assert_eq!(iz.fakture.len(), 3);
        assert_eq!(iz.fakture[0].broj, 1);
        assert_eq!(iz.fakture[2].status, "stornirana");
        let mart = &iz.mjeseci[2];
        assert_eq!((mart.servisa, mart.rad, mart.dijelovi, mart.promet, mart.fakturisano, mart.nenaplaceno), (2, 50.0, 30.0, 80.0, 80.0, 30.0));
        let maj = &iz.mjeseci[4];
        assert_eq!((maj.servisa, maj.promet, maj.fakturisano), (0, 0.0, 0.0), "storno se ne računa");
        assert_eq!(iz.fakture[1].ostatak, 30.0);
        assert!(iz.uplate.is_empty());

        let dir = std::env::temp_dir().join(format!("servisna-knjiga-izvoz-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = izvoz_excel_u(&pool, 2026, "Autoservis Arnel", &dir.join("Knjigovođa 2026").to_string_lossy()).await.unwrap();
        assert!(p.ends_with(".xlsx"));
        let bajtovi = std::fs::read(&p).unwrap();
        assert!(bajtovi.starts_with(b"PK"), "xlsx je zip");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
