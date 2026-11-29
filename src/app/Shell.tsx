import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { db } from "../data/db";
import { trebaLozinka, ucitajPostavke, ZOOM } from "../data/postavke";
import { ubaciPrimjerPodatke } from "../data/seed";
import { kopijaNaUsbAkoTreba, napraviKopiju } from "../data/sistem";
import { useToast } from "./Toast";
import { podsjetnici, termini, zamrzniPodatkeNaFakturama } from "../data/upiti";
import { isoDatum } from "../lib/format";
import { osvjezi, osvjeziPrikaz, useUpit } from "../data/useUpit";
import { Prijava } from "../screens/Prijava";
import { Sidebar } from "./Sidebar";
import { ToastProvider } from "./Toast";

let kopijaPriPokretanju = false;
let firmaZamrznuta = false;

export function Shell() {
  const [spremno, setSpremno] = useState(!import.meta.env.DEV);
  const { pathname, search } = useLocation();
  const { podaci: p } = useUpit(ucitajPostavke);
  /** null dok se postavke ne učitaju; tada se odluči da li treba lozinka. */
  const [zakljucano, setZakljucano] = useState<boolean | null>(null);

  // U razvoju: prazna baza dobije primjer-podatke iz prototipa.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    ubaciPrimjerPodatke()
      .then((ubacio) => ubacio && osvjezi())
      .catch((e) => console.error("Primjer-podaci nisu ubačeni:", e))
      .finally(() => setSpremno(true));
  }, []);

  // Automatska rezervna kopija pri pokretanju (pri zatvaranju je pravi Rust).
  useEffect(() => {
    if (!spremno || kopijaPriPokretanju) return;
    kopijaPriPokretanju = true;
    // Baza se otvara iz aplikacije (Database.load) — tek onda Rust vidi njen bazen konekcija.
    db()
      .then(() => napraviKopiju("pokretanje"))
      .catch((e) => console.error("Kopija pri pokretanju:", e));
  }, [spremno]);

  // Stare fakture (izdane prije nego što je faktura pamtila podatke firme) dobiju sadašnje
  // podatke — jednom; poslije toga izmjena u Postavkama ne mijenja izdane fakture.
  useEffect(() => {
    if (!spremno || !p || firmaZamrznuta) return;
    firmaZamrznuta = true;
    zamrzniPodatkeNaFakturama(p.firma).catch((e) => console.error("Podaci na fakturama:", e));
  }, [spremno, p]);

  useEffect(() => {
    if (p && zakljucano === null) setZakljucano(trebaLozinka(p));
  }, [p, zakljucano]);

  // Veličina slova = zoom cijelog prozora (1 / 1,12 / 1,25).
  useEffect(() => {
    if (p) getCurrentWebview().setZoom(ZOOM[p.velicina_slova]).catch(console.error);
  }, [p?.velicina_slova]);

  const danaPrije = p?.dana_prije ?? 7;
  const { podaci: pozivi = [] } = useUpit(() => podsjetnici(danaPrije), [danaPrije]);
  const trebaNazvati = pozivi.filter((x) => x.grupa !== "kasnije" && !x.nazvanDanas).length;
  const { podaci: sviTermini = [] } = useUpit(() => termini());
  const danasIso = isoDatum();
  const terminaDanas = sviTermini.filter((t) => t.status === "zakazan" && t.datum === danasIso).length;

  if (!p || zakljucano === null) return null;
  if (zakljucano && p.lozinka_hash)
    return <Prijava hash={p.lozinka_hash} kodHash={p.kod_oporavka_hash} onUlaz={() => setZakljucano(false)} />;

  return (
    <ToastProvider>
      <div style={{ height: "100%", display: "flex" }}>
        {spremno && p.folder_kopija_usb && <UsbStraza />}
        <Sidebar
          trebaNazvati={trebaNazvati}
          terminaDanas={terminaDanas}
          lozinkaUkljucena={p.trazi_lozinku && !!p.lozinka_hash}
          onZakljucaj={() => setZakljucano(true)}
        />
        <main
          key={pathname === "/servisi" ? pathname : pathname + search}
          style={{ flex: 1, minWidth: 0, overflow: "auto", padding: "30px 40px 44px", background: "var(--bg)" }}
        >
          {spremno && <Outlet />}
        </main>
      </div>
    </ToastProvider>
  );
}

/**
 * USB stik priključen poslije propuštene kopije → kopija se napravi sama (provjera svake minute,
 * i odmah pri otvaranju). Test može skratiti razmak: window.__USB_PROVJERA_MS.
 */
function UsbStraza() {
  const toast = useToast();
  useEffect(() => {
    let tajmer: ReturnType<typeof setTimeout>;
    let aktivno = true;
    const provjeri = async () => {
      try {
        if (await kopijaNaUsbAkoTreba()) {
          osvjeziPrikaz();
          toast("USB stik je priključen — na njemu je sada najnovija kopija.");
        }
      } catch (e) {
        console.error("Kopija na USB:", e);
      }
      if (aktivno) tajmer = setTimeout(provjeri, (globalThis as { __USB_PROVJERA_MS?: number }).__USB_PROVJERA_MS ?? 60_000);
    };
    tajmer = setTimeout(provjeri, 5000);
    return () => {
      aktivno = false;
      clearTimeout(tajmer);
    };
  }, [toast]);
  return null;
}
