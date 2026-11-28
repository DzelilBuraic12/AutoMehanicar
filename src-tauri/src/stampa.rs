//! Direktna štampa fakture na izabrani štampač i snimanje PDF-a — bez prozora za štampu.
//!
//! Windows: WebView2 `ICoreWebView2_16::Print` (štampač po imenu) i `ICoreWebView2_7::PrintToPdf`.
//! Štampa se trenutna stranica sa CSS-om za štampu (vidi se samo A4 list fakture).
//! Ostali sistemi: komanda vraća „NEPODRZANO“, a aplikacija otvara sistemski prozor za štampu.

use std::path::PathBuf;

use tauri::{AppHandle, Manager};

type Rezultat<T> = Result<T, String>;

/// Greška koju aplikacija prepoznaje: izabrani štampač nije povezan/uključen.
pub const STAMPAC_NEDOSTUPAN: &str = "STAMPAC_NEDOSTUPAN";
/// Ovaj sistem nema direktnu štampu → aplikacija koristi window.print().
pub const NEPODRZANO: &str = "NEPODRZANO";

pub enum Zadatak {
    /// None = zadani štampač sistema.
    Stampa(Option<String>),
    Pdf(PathBuf),
}

#[cfg(windows)]
mod win {
    use super::{Zadatak, STAMPAC_NEDOSTUPAN};
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::{PrintCompletedHandler, PrintToPdfCompletedHandler};
    use windows_core::{Interface, HSTRING};

    fn e(x: windows_core::Error) -> String {
        format!("Štampa nije uspjela: {}", x.message())
    }

    /// Mora se pozvati na UI niti (iz `with_webview`). `gotovo` se pozove kad WebView2 završi.
    pub fn pokreni(
        webview: &ICoreWebView2,
        zadatak: Zadatak,
        gotovo: Box<dyn FnOnce(Result<(), String>)>,
    ) -> Result<(), String> {
        unsafe {
            let env = webview.cast::<ICoreWebView2_2>().map_err(e)?.Environment().map_err(e)?;
            let env6 = env
                .cast::<ICoreWebView2Environment6>()
                .map_err(|_| "WebView2 na ovom računaru je prestar za direktnu štampu. Ažurirajte Windows.".to_string())?;
            let s = env6.CreatePrintSettings().map_err(e)?;
            // A4, bez margina (margine ima sam list fakture), bez zaglavlja/podnožja browsera.
            s.SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT).map_err(e)?;
            s.SetPageWidth(8.27).map_err(e)?;
            s.SetPageHeight(11.69).map_err(e)?;
            s.SetMarginTop(0.0).map_err(e)?;
            s.SetMarginBottom(0.0).map_err(e)?;
            s.SetMarginLeft(0.0).map_err(e)?;
            s.SetMarginRight(0.0).map_err(e)?;
            s.SetScaleFactor(1.0).map_err(e)?;
            s.SetShouldPrintBackgrounds(true).map_err(e)?;
            s.SetShouldPrintHeaderAndFooter(false).map_err(e)?;

            match zadatak {
                Zadatak::Stampa(stampac) => {
                    if let Some(naziv) = stampac {
                        s.cast::<ICoreWebView2PrintSettings2>()
                            .map_err(e)?
                            .SetPrinterName(&HSTRING::from(naziv))
                            .map_err(e)?;
                    }
                    let wv = webview
                        .cast::<ICoreWebView2_16>()
                        .map_err(|_| "WebView2 na ovom računaru je prestar za direktnu štampu.".to_string())?;
                    let handler = PrintCompletedHandler::create(Box::new(move |hr, status| {
                        let rez = if status == COREWEBVIEW2_PRINT_STATUS_PRINTER_UNAVAILABLE {
                            Err(STAMPAC_NEDOSTUPAN.to_string())
                        } else if hr.is_ok() && status == COREWEBVIEW2_PRINT_STATUS_SUCCEEDED {
                            Ok(())
                        } else {
                            Err("Štampa nije uspjela. Provjerite štampač.".to_string())
                        };
                        gotovo(rez);
                        Ok(())
                    }));
                    wv.Print(&s, &handler).map_err(e)?;
                }
                Zadatak::Pdf(putanja) => {
                    let wv = webview
                        .cast::<ICoreWebView2_7>()
                        .map_err(|_| "WebView2 na ovom računaru je prestar za PDF.".to_string())?;
                    let handler = PrintToPdfCompletedHandler::create(Box::new(move |hr, uspjelo| {
                        gotovo(if hr.is_ok() && uspjelo { Ok(()) } else { Err("PDF nije sačuvan.".to_string()) });
                        Ok(())
                    }));
                    wv.PrintToPdf(&HSTRING::from(putanja.as_os_str()), &s, &handler).map_err(e)?;
                }
            }
        }
        Ok(())
    }
}

#[cfg(windows)]
async fn izvrsi(app: &AppHandle, zadatak: Zadatak) -> Rezultat<()> {
    use std::sync::mpsc;
    let prozor = app.get_webview_window("main").ok_or("Prozor aplikacije nije pronađen.")?;
    let (tx, rx) = mpsc::channel::<Rezultat<()>>();
    prozor
        .with_webview(move |p| {
            let tx2 = tx.clone();
            let pokrenuto = unsafe { p.controller().CoreWebView2() }
                .map_err(|x| x.message().to_string())
                .and_then(|core| {
                    win::pokreni(&core, zadatak, Box::new(move |r| {
                        let _ = tx2.send(r);
                    }))
                });
            if let Err(greska) = pokrenuto {
                let _ = tx.send(Err(greska));
            }
        })
        .map_err(|x| x.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(std::time::Duration::from_secs(180))
            .unwrap_or_else(|_| Err("Štampač ne odgovara.".into()))
    })
    .await
    .map_err(|x| x.to_string())?
}

#[cfg(not(windows))]
async fn izvrsi(_app: &AppHandle, _zadatak: Zadatak) -> Rezultat<()> {
    Err(NEPODRZANO.into())
}

/// Štampa trenutnu stranicu (fakturu ili probnu stranicu) na štampač; None = zadani.
#[tauri::command]
pub async fn stampaj(app: AppHandle, stampac: Option<String>) -> Rezultat<()> {
    izvrsi(&app, Zadatak::Stampa(stampac)).await
}

/// Snima trenutnu stranicu kao PDF u Dokumenti/Fakture/<naziv>.pdf i vraća punu putanju.
#[tauri::command]
pub async fn sacuvaj_pdf(app: AppHandle, naziv: String) -> Rezultat<String> {
    let folder = app.path().document_dir().map_err(|x| x.to_string())?.join("Fakture");
    std::fs::create_dir_all(&folder).map_err(|x| format!("Folder Dokumenti/Fakture nije dostupan: {x}"))?;
    let cisto: String = naziv.chars().map(|c| if r#"\/:*?"<>|"#.contains(c) { '-' } else { c }).collect();
    let mut putanja = folder.join(format!("{cisto}.pdf"));
    let mut n = 2;
    while putanja.exists() {
        putanja = folder.join(format!("{cisto} ({n}).pdf"));
        n += 1;
    }
    izvrsi(&app, Zadatak::Pdf(putanja.clone())).await?;
    Ok(putanja.to_string_lossy().into_owned())
}
