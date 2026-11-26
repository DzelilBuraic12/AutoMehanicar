import { NavLink, useNavigate } from "react-router-dom";
import { Ikona, type ImeIkone } from "../components/Ikona";
import s from "./Sidebar.module.css";

const NAV: { put: string; labela: string; ikona: ImeIkone }[] = [
  { put: "/", labela: "Pregled", ikona: "home" },
  { put: "/novi-servis", labela: "Novi servis", ikona: "plus" },
  { put: "/servisi", labela: "Servisi i fakture", ikona: "invoice" },
  { put: "/klijenti", labela: "Klijenti", ikona: "users" },
  { put: "/stavke", labela: "Stavke i cijene", ikona: "wrench" },
  { put: "/obavijesti", labela: "Obavijesti", ikona: "bell" },
  { put: "/postavke", labela: "Postavke", ikona: "sliders" },
];

type Props = {
  /** Broj klijenata koje treba nazvati — bedž na „Obavijesti“. */
  trebaNazvati: number;
  lozinkaUkljucena: boolean;
  onZakljucaj: () => void;
};

export function Sidebar({ trebaNazvati, lozinkaUkljucena, onZakljucaj }: Props) {
  const navigate = useNavigate();

  return (
    <aside className={s.sidebar}>
      <button className={s.logo} onClick={() => navigate("/")}>
        <img src="/assets/logo-svijetli.png" alt="Autoservis Arnel" />
      </button>

      {/* TODO: dropdown sa rezultatima (vozila, pa klijenti) — 430px */}
      <div className={s.pretraga}>
        <Ikona ime="search" velicina={18} style={{ position: "absolute", left: 12, top: 11, color: "var(--labela)" }} />
        <input placeholder="Registracija, ime ili telefon" />
      </div>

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
