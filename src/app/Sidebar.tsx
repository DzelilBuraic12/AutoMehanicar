import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { Ikona, type ImeIkone } from "../components/Ikona";
import { Tablica } from "../components/Tablica";
import { listaKlijenata, vozilaZaIzbor } from "../data/upiti";
import { useUpit } from "../data/useUpit";
import { normalizuj, odgovaraVozilu, samoCifre } from "../lib/search";
import s from "./Sidebar.module.css";

const NAV: { put: string; labela: string; ikona: ImeIkone }[] = [
  { put: "/", labela: "Pregled", ikona: "home" },
  { put: "/novi-servis", labela: "Novi servis", ikona: "plus" },
  { put: "/termini", labela: "Termini", ikona: "calendar" },
  { put: "/servisi", labela: "Servisi i fakture", ikona: "invoice" },
  { put: "/klijenti", labela: "Klijenti", ikona: "users" },
  { put: "/stavke", labela: "Stavke i cijene", ikona: "wrench" },
  { put: "/obavijesti", labela: "Obavijesti", ikona: "bell" },
  { put: "/postavke", labela: "Postavke", ikona: "sliders" },
];

type Props = {
  /** Broj klijenata koje treba nazvati — bedž na „Obavijesti“. */
  trebaNazvati: number;
  /** Broj termina danas (još nisu došli) — bedž na „Termini“. */
  terminaDanas: number;
  lozinkaUkljucena: boolean;
  onZakljucaj: () => void;
};

export function Sidebar({ trebaNazvati, terminaDanas, lozinkaUkljucena, onZakljucaj }: Props) {
  const navigate = useNavigate();

  return (
    <aside className={s.sidebar}>
      <button className={s.logo} onClick={() => navigate("/")}>
        <img src="/assets/logo-svijetli.png" alt="Autoservis Arnel" />
      </button>

      <GlobalnaPretraga />

      <nav className={s.nav}>
        {NAV.map((n) => (
          <NavLink
            key={n.put}
            to={n.put}
            end={n.put === "/"}
            className={({ isActive }) => `${s.stavka} ${isActive ? s.aktivna : ""}`}
          >
            <Ikona ime={n.ikona} velicina={19} />
            <span className={s.labela}>{n.labela}</span>
            {n.put === "/obavijesti" && trebaNazvati > 0 && <span className={s.bedz}>{trebaNazvati}</span>}
            {n.put === "/termini" && terminaDanas > 0 && <span className={s.bedz}>{terminaDanas}</span>}
          </NavLink>
        ))}
      </nav>

      <div className={s.razmak} />

      {lozinkaUkljucena && (
        <button className={s.zakljucaj} onClick={onZakljucaj}>
          <Ikona ime="lock" velicina={18} />
          Zaključaj
        </button>
      )}
    </aside>
  );
}

/** Pretraga po registraciji, imenu ili telefonu — dropdown 430px: vozila, pa klijenti. */
function GlobalnaPretraga() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [otvoreno, setOtvoreno] = useState(false);
  const { podaci: vozila = [] } = useUpit(vozilaZaIzbor);
  const { podaci: klijenti = [] } = useUpit(listaKlijenata);

  const t = q.trim();
  const qn = normalizuj(t);
  const qCifre = samoCifre(t);
  const v = t ? vozila.filter((x) => odgovaraVozilu(x, t)).slice(0, 5) : [];
  const k = t
    ? klijenti
        .filter((x) => normalizuj(x.ime).includes(qn) || (qCifre.length >= 3 && samoCifre(x.telefon).includes(qCifre)))
        .slice(0, 5)
    : [];

  function idi(put: string) {
    setQ("");
    setOtvoreno(false);
    navigate(put);
  }

  const red = { display: "flex", alignItems: "center", gap: 12, padding: "6px 10px", border: "none", borderRadius: 6, background: "transparent", textAlign: "left", cursor: "pointer", color: "var(--tekst)", fontSize: 15 } as const;

  return (
    <div className={s.pretraga}>
      <Ikona ime="search" velicina={18} style={{ position: "absolute", left: 12, top: 11, color: "var(--labela)" }} />
      <input
        value={q}
        onChange={(e) => { setQ(e.target.value); setOtvoreno(true); }}
        onFocus={() => setOtvoreno(true)}
        onBlur={() => setOtvoreno(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") { setQ(""); (e.target as HTMLInputElement).blur(); }
          if (e.key === "Enter") {
            if (v[0]) idi(`/vozilo/${v[0].id}`);
            else if (k[0]) idi(`/klijent/${k[0].id}`);
          }
        }}
        placeholder="Registracija, ime ili telefon"
        aria-label="Pretraga"
      />
      {otvoreno && t && (
        <div
          style={{
            position: "absolute",
            top: 46,
            left: 0,
            width: 430,
            zIndex: 40,
            background: "var(--kartica)",
            border: "1px solid var(--ivica-dugme)",
            borderRadius: 10,
            boxShadow: "var(--sjena-dropdown)",
            padding: 6,
            display: "flex",
            flexDirection: "column",
          }}
        >
          {v.map((x) => (
            <button key={`v${x.id}`} className={s.rezultat} style={{ ...red, minHeight: 46 }} onMouseDown={() => idi(`/vozilo/${x.id}`)}>
              <Tablica reg={x.registracija} />
              <span style={{ flex: 1, minWidth: 0 }}>{x.model}</span>
              <span style={{ color: "var(--prigusen)", fontSize: 14 }}>{x.ime}</span>
            </button>
          ))}
          {v.length > 0 && k.length > 0 && <div style={{ height: 1, background: "var(--ivica)", margin: "4px 6px" }} />}
          {k.map((x) => (
            <button
              key={`k${x.id}`}
              className={s.rezultat}
              style={{ ...red, minHeight: 44, justifyContent: "space-between" }}
              onMouseDown={() => idi(`/klijent/${x.id}`)}
            >
              <span style={{ fontWeight: 600 }}>{x.ime}</span>
              <span style={{ color: "var(--prigusen)" }}>{x.telefon}</span>
            </button>
          ))}
          {v.length === 0 && k.length === 0 && (
            <div style={{ padding: "12px 10px", color: "var(--prigusen)" }}>
              Ništa za „{t}“. Probajte samo brojeve registracije.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
