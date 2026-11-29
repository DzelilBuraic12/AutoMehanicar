import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Tablica } from "../components/Tablica";
import { usePostavke } from "../data/postavke";
import { useToast } from "../app/Toast";
import { labelaPoziva, obrisiPodsjetnik, podsjetnici, upisiPoziv, type Poziv } from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import s from "./Lista.module.css";

const KOLONE = "170px minmax(0,1fr) minmax(0,1fr) 130px 210px";

/** „05.11.2026 · kasni 20 dana“ → ["05.11.2026", "kasni 20 dana"] */
function podijeliRok(opis: string): [string, string] {
  const i = opis.indexOf(" · ");
  return i < 0 ? [opis, ""] : [opis.slice(0, i), opis.slice(i + 3)];
}

export function Obavijesti() {
  const navigate = useNavigate();
  const { dana_prije } = usePostavke();
  const { podaci: svi = [] } = useUpit(() => podsjetnici(dana_prije, new Date(), true), [dana_prije]);

  const grupe = [
    { naslov: "Kasne sa servisom", boja: "var(--crveno)", redovi: svi.filter((p) => p.grupa === "kasni") },
    {
      naslov: `Na red u narednih ${dana_prije} ${dana_prije === 1 ? "dan" : "dana"}`,
      boja: "var(--tekst)",
      redovi: svi.filter((p) => p.grupa === "uskoro"),
    },
    { naslov: "Kasnije", boja: "var(--tekst)", redovi: svi.filter((p) => p.grupa === "kasnije") },
  ];

  return (
    <div className={s.ekran} style={{ gap: 26 }}>
      <div className={s.naslovBlok}>
        <h1>Obavijesti</h1>
        <span className={s.podnaslov}>
          Podsjetnike knjiga pravi sama kad upišete servis. Pozive označavate na Pregledu. Podsjetnik koji više ne
          treba (npr. klijent ne dolazi) obrišite — ostaje zapisan u historiji vozila.
        </span>
      </div>

      {svi.length === 0 && (
        <div className={s.prazno} style={{ border: "1px solid var(--ivica)", borderRadius: 10 }}>
          Nema podsjetnika. Pojaviće se kad upišete servis sa stavkom koja ima rok (npr. zamjena ulja).
        </div>
      )}

      {grupe
        .filter((g) => g.redovi.length > 0)
        .map((g) => (
          <div key={g.naslov} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <span style={{ display: "flex", gap: 8, fontSize: 14.5, fontWeight: 600, color: g.boja }}>
              {g.naslov}
              <span style={{ color: "var(--labela)", fontWeight: 500 }}>{g.redovi.length}</span>
            </span>
            <div className={s.tabela}>
              {g.redovi.map((p) => (
                <Red key={p.id} p={p} onKlik={() => navigate(`/vozilo/${p.vozilo_id}`)} />
              ))}
            </div>
          </div>
        ))}
    </div>
  );
}

function Red({ p, onKlik }: { p: Poziv; onKlik: () => void }) {
  const toast = useToast();
  const [pitaBrisanje, setPitaBrisanje] = useState(false);
  const [rok, pod] = podijeliRok(p.opisRoka);

  async function obrisi(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await obrisiPodsjetnik(p.id);
    } catch (err) {
      return toast(String(err));
    }
    osvjezi();
    toast(`Podsjetnik „${p.razlog}“ za ${p.ime} (${p.registracija}) je obrisan. Ostaje u historiji vozila.`);
  }
  const link = { border: "none", background: "transparent", padding: 0, fontSize: 13, cursor: "pointer", textDecoration: "underline" } as const;
  const malo = { height: 30, padding: "0 10px", fontSize: 13.5 } as const;
  // Upisan rezultat poziva (npr. „Ne treba mu“ greškom) može se poništiti i kasnije.
  const mozeVratiti = !!p.rezultat && p.rezultat !== "uradjeno";

  async function vratiNaZvanje(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await upisiPoziv(p.id, null);
    } catch (err) {
      return toast(String(err));
    }
    osvjezi();
    toast(`${p.ime} je vraćen na listu za zvanje.`);
  }
  const [stanje, boja] = p.rezultat
    ? [labelaPoziva(p.rezultat, p.datumPoziva, p.terminDatum), "var(--zeleno)"]
    : p.grupa === "kasnije"
      ? ["Čeka rok", "var(--labela)"]
      : ["Treba nazvati", "var(--bakar-hover)"];

  return (
    <div
      role="button"
      tabIndex={0}
      className={s.tr}
      style={{ gridTemplateColumns: KOLONE, minHeight: 58, padding: "9px 20px" }}
      onClick={onKlik}
      onKeyDown={(e) => e.key === "Enter" && onKlik()}
    >
      <span className={s.kolona}>
        <span className={s.jako}>{rok}</span>
        <span style={{ fontSize: 13.5, color: p.grupa === "kasni" ? "var(--crveno)" : "var(--labela)" }}>{pod}</span>
      </span>
      <span className={s.kolona}>
        <span className={s.jako}>{p.razlog}</span>
        <span className={s.vlasnik}>{p.model}</span>
      </span>
      <span className={s.kolona}>
        <span>{p.ime}</span>
        <span className={s.vlasnik}>{p.telefon}</span>
      </span>
      <span><Tablica reg={p.registracija} velicina="mala" /></span>
      {pitaBrisanje ? (
        <span
          style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 5 }}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <span style={{ fontSize: 13.5, color: "var(--tekst-2)", textAlign: "right" }}>Obrisati podsjetnik?</span>
          <span style={{ display: "flex", gap: 6 }}>
            <button className="dugme-primarno" style={{ ...malo, background: "var(--crveno)" }} onClick={obrisi}>
              Da, obriši
            </button>
            <button className="dugme-sekundarno" style={malo} onClick={() => setPitaBrisanje(false)}>Ne</button>
          </span>
        </span>
      ) : (
        <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
          <span style={{ textAlign: "right", fontSize: 14.5, fontWeight: 600, color: boja }}>{stanje}</span>
          <span style={{ display: "flex", gap: 12 }}>
            {mozeVratiti && (
              <button onClick={vratiNaZvanje} style={{ ...link, color: "var(--bakar)" }}>
                Vrati na zvanje
              </button>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                setPitaBrisanje(true);
              }}
              style={{ ...link, color: "var(--crveno)" }}
              aria-label={`Obriši podsjetnik ${p.razlog} za ${p.ime}`}
            >
              Obriši
            </button>
          </span>
        </span>
      )}
    </div>
  );
}
