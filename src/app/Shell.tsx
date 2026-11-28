import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { db } from "../data/db";
import { trebaLozinka, ucitajPostavke, ZOOM } from "../data/postavke";
import { ubaciPrimjerPodatke } from "../data/seed";
import { napraviKopiju } from "../data/sistem";
import { podsjetnici, termini } from "../data/upiti";
import { isoDatum } from "../lib/format";
import { osvjezi, useUpit } from "../data/useUpit";
import { Prijava } from "../screens/Prijava";
import { Sidebar } from "./Sidebar";
import { ToastProvider } from "./Toast";

let kopijaPriPokretanju = false;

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
  if (zakljucano && p.lozinka_hash) return <Prijava hash={p.lozinka_hash} onUlaz={() => setZakljucano(false)} />;

  return (
    <ToastProvider>
      <div style={{ height: "100%", display: "flex" }}>
        <Sidebar
          trebaNazvati={trebaNazvati}
          terminaDanas={terminaDanas}
          lozinkaUkljucena={p.trazi_lozinku && !!p.lozinka_hash}
          onZakljucaj={() => setZakljucano(true)}
        />
        <main
          key={pathname + search}
          style={{ flex: 1, minWidth: 0, overflow: "auto", padding: "30px 40px 44px", background: "var(--bg)" }}
        >
          {spremno && <Outlet />}
        </main>
      </div>
    </ToastProvider>
  );
}
