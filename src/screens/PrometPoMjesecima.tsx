import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useToast } from "../app/Toast";
import { sacuvajExcel } from "../data/izvoz";
import { usePostavke } from "../data/postavke";
import { prometPoMjesecima, type MjesecPrometa } from "../data/upiti";
import { useUpit } from "../data/useUpit";
import { fmtKM } from "../lib/format";
import s from "./Lista.module.css";

// Tab „Po mjesecima“ u Servisi i fakture: promet svakog mjeseca u godini i ukupno za godinu.
// Promet = zbir servisa bez storniranih faktura (isto kao kartica „Promet ovaj mjesec“ na Pregledu).

import { MJESECI } from "../lib/format";
export { MJESECI };
const KOLONE = "150px 90px minmax(0,1fr) 120px 120px 130px 140px";

const prazan = (mjesec: string): MjesecPrometa => ({ mjesec, servisa: 0, rad: 0, dijelovi: 0, promet: 0, nenaplaceno: 0 });

export function PrometPoMjesecima() {
  const navigate = useNavigate();
  const { podaci: svi = [] } = useUpit(prometPoMjesecima);
  const danas = new Date();
  const ovaGodina = danas.getFullYear();
  const godine = [...new Set([ovaGodina, ...svi.map((m) => Number(m.mjesec.slice(0, 4)))])].sort((a, b) => b - a);
  const [godina, setGodina] = useState(ovaGodina);
  const toast = useToast();
  const { firma } = usePostavke();
  async function excel() {
    try {
      const putanja = await sacuvajExcel(godina, firma.naziv);
      if (putanja) toast(`Excel je sačuvan: ${putanja.split(/[\\/]/).pop()}`);
    } catch (e) {
      toast(String(e));
    }
  }

  // Svih 12 mjeseci (za tekuću godinu do današnjeg mjeseca), i oni bez ijednog servisa.
  const zadnjiMjesec = godina === ovaGodina ? danas.getMonth() + 1 : 12;
  const redovi = Array.from({ length: zadnjiMjesec }, (_, i) => {
    const kljuc = `${godina}-${String(i + 1).padStart(2, "0")}`;
    return svi.find((m) => m.mjesec === kljuc) ?? prazan(kljuc);
  }).reverse();

  const ukupno = redovi.reduce(
    (a, m) => ({
      servisa: a.servisa + m.servisa,
      rad: a.rad + m.rad,
      dijelovi: a.dijelovi + m.dijelovi,
      promet: a.promet + m.promet,
      nenaplaceno: a.nenaplaceno + m.nenaplaceno,
    }),
    { servisa: 0, rad: 0, dijelovi: 0, promet: 0, nenaplaceno: 0 },
  );
  const najvise = Math.max(1, ...redovi.map((m) => m.promet));
  const saPrometom = redovi.filter((m) => m.promet > 0);
  const prosjek = saPrometom.length ? ukupno.promet / saPrometom.length : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 20, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 8 }}>
          {godine.map((g) => (
            <button
              key={g}
              onClick={() => setGodina(g)}
              aria-pressed={g === godina}
              style={{
                height: 38,
                padding: "0 16px",
                borderRadius: 19,
                border: `1px solid ${g === godina ? "var(--tekst)" : "var(--ivica-input)"}`,
                background: g === godina ? "var(--tekst)" : "var(--kartica)",
                color: g === godina ? "var(--sidebar)" : "var(--tekst)",
                fontSize: 15,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {g}.
            </button>
          ))}
        </div>
        <span style={{ fontSize: 15, color: "var(--prigusen)" }}>
          Prosjek po mjesecu: <b style={{ color: "var(--tekst)" }}>{fmtKM(prosjek)} KM</b>
        </span>
      </div>

      <div
        aria-label="Za knjigovođu"
        style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", border: "1px solid var(--ivica)", borderRadius: 10, background: "var(--kartica)" }}
      >
        <span style={{ flex: 1, fontSize: 15 }}>
          <b>Za knjigovođu — {godina}.</b>{" "}
          <span style={{ color: "var(--prigusen)" }}>promet po mjesecima, sve izdane fakture i uplate</span>
        </span>
        <button className="dugme-sekundarno" style={{ height: 38, fontSize: 14.5 }} onClick={excel}>
          Excel
        </button>
        <button className="dugme-sekundarno" style={{ height: 38, fontSize: 14.5 }} onClick={() => navigate(`/izvjestaj/${godina}`)}>
          PDF / štampa
        </button>
      </div>

      <div className={s.tabela}>
        <div className={s.th} style={{ gridTemplateColumns: KOLONE }}>
          <span>Mjesec</span>
          <span className={s.desno}>Servisa</span>
          <span />
          <span className={s.desno}>Rad KM</span>
          <span className={s.desno}>Dijelovi KM</span>
          <span className={s.desno}>Promet KM</span>
          <span className={s.desno}>Nije naplaćeno</span>
        </div>
        {redovi.map((m) => {
          const prazanMjesec = m.servisa === 0;
          return (
            <button
              key={m.mjesec}
              className={s.tr}
              disabled={prazanMjesec}
              onClick={() => navigate(`/servisi?mjesec=${m.mjesec}`)}
              style={{ gridTemplateColumns: KOLONE, minHeight: 50, cursor: prazanMjesec ? "default" : "pointer", opacity: prazanMjesec ? 0.55 : 1 }}
            >
              <span className={s.datum}>{MJESECI[Number(m.mjesec.slice(5)) - 1]}</span>
              <span className={`${s.desno} ${s.sporedno}`}>{prazanMjesec ? "—" : m.servisa}</span>
              <span style={{ height: 10, borderRadius: 5, background: "var(--razdjelnik)", overflow: "hidden" }} aria-hidden>
                <span style={{ display: "block", height: "100%", width: `${(m.promet / najvise) * 100}%`, background: "var(--bakar)", borderRadius: 5 }} />
              </span>
              <span className={`${s.desno} ${s.sporedno}`}>{prazanMjesec ? "—" : fmtKM(m.rad)}</span>
              <span className={`${s.desno} ${s.sporedno}`}>{prazanMjesec ? "—" : fmtKM(m.dijelovi)}</span>
              <span className={`${s.desno} ${s.jako}`}>{prazanMjesec ? "—" : fmtKM(m.promet)}</span>
              <span className={s.desno} style={{ color: m.nenaplaceno > 0.005 ? "var(--crveno)" : "var(--labela)", fontWeight: m.nenaplaceno > 0.005 ? 600 : 400 }}>
                {m.nenaplaceno > 0.005 ? fmtKM(m.nenaplaceno) : "—"}
              </span>
            </button>
          );
        })}
        <div
          className={s.th}
          style={{ gridTemplateColumns: KOLONE, height: "auto", minHeight: 58, background: "var(--bakar-svijetli)", color: "var(--tekst)", fontSize: 15 }}
        >
          <span style={{ fontFamily: "var(--font-naslov)", fontSize: 19, fontWeight: 500 }}>Ukupno {godina}.</span>
          <span className={s.desno}>{ukupno.servisa}</span>
          <span />
          <span className={s.desno}>{fmtKM(ukupno.rad)}</span>
          <span className={s.desno}>{fmtKM(ukupno.dijelovi)}</span>
          <span className={s.desno} style={{ fontFamily: "var(--font-naslov)", fontSize: 21, fontWeight: 500 }}>{fmtKM(ukupno.promet)}</span>
          <span className={s.desno} style={{ color: ukupno.nenaplaceno > 0.005 ? "var(--crveno)" : "var(--labela)" }}>
            {ukupno.nenaplaceno > 0.005 ? fmtKM(ukupno.nenaplaceno) : "—"}
          </span>
        </div>
      </div>
      <span style={{ fontSize: 13.5, color: "var(--labela)" }}>
        Promet je zbir svih servisa u mjesecu, bez storniranih faktura. Kliknite na mjesec da vidite njegove servise.
      </span>
    </div>
  );
}
