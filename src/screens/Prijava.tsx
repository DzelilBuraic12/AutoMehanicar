import { useEffect, useRef, useState } from "react";
import { Ikona } from "../components/Ikona";
import { ciframaKoda, sacuvajPostavke } from "../data/postavke";
import { provjeriLozinku } from "../data/sistem";

// Ekran 0 — lozinka pri pokretanju. Nakon 5 pogrešnih pokušaja pauza 30 s.
const MAKS_POKUSAJA = 5;
const PAUZA_S = 30;

export function Prijava({ hash, kodHash, onUlaz }: { hash: string; kodHash: string | null; onUlaz: () => void }) {
  const [zaboravio, setZaboravio] = useState(false);
  const [kod, setKod] = useState("");
  const [greskaKoda, setGreskaKoda] = useState("");

  async function ukloniLozinku() {
    if (cekaj > 0 || !kodHash) return;
    if (!(await provjeriLozinku(ciframaKoda(kod), kodHash))) {
      setKod("");
      const n = pokusaji + 1;
      if (n >= MAKS_POKUSAJA) {
        setPokusaji(0);
        setCekaj(PAUZA_S);
      } else setPokusaji(n);
      return setGreskaKoda("Kod nije tačan.");
    }
    await sacuvajPostavke({ lozinka_hash: null, kod_oporavka_hash: null, zapamcen_racunar: false });
    onUlaz();
  }
  const [lozinka, setLozinka] = useState("");
  const [greska, setGreska] = useState("");
  const [zapamti, setZapamti] = useState(false);
  const [pokusaji, setPokusaji] = useState(0);
  const [cekaj, setCekaj] = useState(0);
  const polje = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cekaj <= 0) return;
    const t = setTimeout(() => setCekaj(cekaj - 1), 1000);
    return () => clearTimeout(t);
  }, [cekaj]);

  async function udji() {
    if (cekaj > 0) return;
    if (await provjeriLozinku(lozinka, hash)) {
      if (zapamti) await sacuvajPostavke({ zapamcen_racunar: true });
      onUlaz();
      return;
    }
    const n = pokusaji + 1;
    setLozinka("");
    if (n >= MAKS_POKUSAJA) {
      setPokusaji(0);
      setCekaj(PAUZA_S);
      setGreska(`Previše pogrešnih pokušaja. Pričekajte ${PAUZA_S} sekundi.`);
    } else {
      setPokusaji(n);
      setGreska("Lozinka nije tačna. Pokušajte ponovo.");
    }
    polje.current?.focus();
  }

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 80, background: "var(--bg)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div
        style={{
          width: 420,
          display: "flex",
          flexDirection: "column",
          alignItems: "stretch",
          gap: 20,
          padding: "36px 38px 30px",
          background: "var(--kartica)",
          border: "1px solid var(--ivica)",
          borderRadius: 14,
          boxShadow: "0 10px 40px rgba(60,40,20,.10)",
        }}
      >
        <img src="/assets/logo-svijetli.png" alt="Autoservis Arnel" style={{ width: 230, height: "auto", display: "block", alignSelf: "center" }} />
        <div style={{ display: "flex", flexDirection: "column", gap: 4, textAlign: "center" }}>
          <h1 style={{ fontSize: 30, lineHeight: 1.1 }}>Dobro došli</h1>
          <span style={{ fontSize: 15, color: "var(--prigusen)" }}>Upišite lozinku da otvorite servisnu knjigu.</span>
        </div>
        <label className="labelaPolja">
          <span>Lozinka</span>
          <input
            ref={polje}
            type="password"
            autoFocus
            value={lozinka}
            disabled={cekaj > 0}
            onChange={(e) => setLozinka(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && udji()}
            style={{
              width: "100%",
              height: 50,
              border: `1.5px solid ${greska ? "var(--crveno)" : "var(--ivica-input)"}`,
              borderRadius: 8,
              background: "#fff",
              padding: "0 14px",
              fontSize: 18,
              letterSpacing: ".12em",
              color: "var(--tekst)",
            }}
          />
        </label>
        {greska && (
          <span style={{ marginTop: -10, fontSize: 14.5, fontWeight: 600, color: "var(--crveno)" }}>
            {cekaj > 0 ? `Previše pogrešnih pokušaja. Pričekajte još ${cekaj} s.` : greska}
          </span>
        )}
        <button
          role="checkbox"
          aria-checked={zapamti}
          onClick={() => setZapamti(!zapamti)}
          style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 0, border: "none", background: "transparent", textAlign: "left", cursor: "pointer", color: "var(--tekst)" }}
        >
          <span
            style={{
              width: 22,
              height: 22,
              flex: "none",
              borderRadius: 5,
              border: `1.5px solid ${zapamti ? "var(--bakar)" : "#BFB4A2"}`,
              background: zapamti ? "var(--bakar)" : "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              marginTop: 1,
              color: "#fff",
            }}
          >
            {zapamti && <Ikona ime="check" velicina={14} />}
          </span>
          <span style={{ display: "flex", flexDirection: "column", gap: 1 }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>Zapamti ovaj računar</span>
            <span style={{ fontSize: 13.5, color: "var(--prigusen)" }}>Na ovom računaru više neće tražiti lozinku.</span>
          </span>
        </button>
        <button className="dugme-primarno" style={{ height: 50, fontSize: 16.5 }} onClick={udji} disabled={cekaj > 0}>
          Uđi
        </button>
        {!zaboravio ? (
          <button
            onClick={() => setZaboravio(true)}
            style={{ alignSelf: "center", border: "none", background: "transparent", color: "var(--bakar)", fontSize: 14.5, cursor: "pointer", textDecoration: "underline" }}
          >
            Zaboravili ste lozinku?
          </button>
        ) : kodHash ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 6, borderTop: "1px solid var(--razdjelnik)" }}>
            <span style={{ fontSize: 14, color: "var(--prigusen)" }}>
              Upišite kod za oporavak koji ste zapisali kad ste postavili lozinku. Lozinka se uklanja, a novu postavite u
              Postavkama.
            </span>
            <input
              className="polje"
              value={kod}
              disabled={cekaj > 0}
              onChange={(e) => setKod(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && ukloniLozinku()}
              placeholder="1234-5678"
              aria-label="Kod za oporavak"
            />
            {greskaKoda && <span style={{ fontSize: 14.5, fontWeight: 600, color: "var(--crveno)" }}>{greskaKoda}</span>}
            <button className="dugme-sekundarno" onClick={ukloniLozinku} disabled={cekaj > 0}>Ukloni lozinku</button>
          </div>
        ) : (
          <span style={{ fontSize: 14, color: "var(--prigusen)", paddingTop: 6, borderTop: "1px solid var(--razdjelnik)" }}>
            Za ovu lozinku nije napravljen kod za oporavak. Lozinku može ukloniti neko ko ima pristup ovom računaru:
            zatvorite aplikaciju i obrišite fajl <b>postavke.json</b> u folderu <b>%APPDATA%\ba.arnel.servisna-knjiga</b>.
            Servisi, klijenti i fakture ostaju; Postavke (podaci firme, štampač) treba ponovo upisati.
          </span>
        )}
      </div>
    </div>
  );
}
