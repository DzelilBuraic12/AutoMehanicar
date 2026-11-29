import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useToast } from "../app/Toast";
import { obrisiUpis } from "../data/komande";
import type { UpisKnjige } from "../data/upiti";
import { osvjezi } from "../data/useUpit";
import { fmtBrojFakture, fmtDatum, fmtKM, fmtKm } from "../lib/format";
import { Tablica } from "./Tablica";

// Servisna knjiga: datum + km | opis (+ dijelovi / tablica) | iznos + faktura.
// Upis bez fakture ima „Obriši upis“ sa potvrdom; upis sa fakturom se ne briše (samo storno fakture).

type Props = {
  upisi: UpisKnjige[];
  /** Na Klijentu se prikazuje tablica vozila iznad opisa. */
  saTablicom?: boolean;
  /** Kuda vodi „Nazad“ sa fakture. */
  nazad: { labela: string; put: string };
  /** Na Vozilu: sadašnji vlasnik — upisi ranijih vlasnika dobiju „Vlasnik tada: …“. */
  sadasnjiVlasnik?: number;
  /** Obrisan klijent/vozilo: samo pregled, bez brisanja upisa. */
  samoCitanje?: boolean;
};

export function KnjigaUpisa({ upisi, saTablicom, nazad, sadasnjiVlasnik, samoCitanje }: Props) {
  const navigate = useNavigate();
  const toast = useToast();
  const [pita, setPita] = useState<number | null>(null);

  async function obrisi(u: UpisKnjige) {
    try {
      await obrisiUpis(u.id);
      setPita(null);
      osvjezi();
      toast(`Upis od ${fmtDatum(u.datum)} je obrisan.`);
    } catch (e) {
      toast(String(e));
    }
  }

  const link = { border: "none", background: "transparent", padding: 0, fontSize: 13.5, cursor: "pointer" } as const;
  const malo = { height: 30, padding: "0 10px", fontSize: 13.5 } as const;

  return (
    <div
      style={{
        border: "1px solid var(--ivica)",
        borderRadius: 10,
        overflow: "hidden",
        background: "var(--razdjelnik)",
        display: "flex",
        flexDirection: "column",
        gap: 1,
      }}
    >
      {upisi.length === 0 && (
        <div style={{ padding: "16px 20px", background: "var(--kartica)", color: "var(--prigusen)" }}>
          Još nema upisanih servisa.
        </div>
      )}
      {upisi.map((u) => (
        <div
          key={u.id}
          style={{
            display: "grid",
            gridTemplateColumns: "120px minmax(0,1fr) 150px",
            gap: 20,
            padding: "15px 20px",
            background: "var(--kartica)",
            alignItems: "start",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span className="broj" style={{ fontFamily: "var(--font-naslov)", fontSize: 18, fontWeight: 500, lineHeight: 1.25 }}>
              {fmtDatum(u.datum)}
            </span>
            {u.km != null && <span style={{ fontSize: 13.5, color: "var(--labela)" }}>{fmtKm(u.km)} km</span>}
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: saTablicom ? 6 : 3, minWidth: 0, paddingTop: 1 }}>
            {saTablicom && <Tablica reg={u.registracija} velicina="mala" />}
            <span style={{ fontSize: 15.5, fontWeight: 600 }}>{u.opis}</span>
            {!saTablicom && u.dijelovi && <span style={{ fontSize: 14, color: "var(--prigusen)" }}>{u.dijelovi}</span>}
            {sadasnjiVlasnik != null && u.vlasnik_id !== sadasnjiVlasnik && (
              <span style={{ fontSize: 13.5, color: "var(--labela)" }}>
                Vlasnik tada:{" "}
                <button style={{ ...link, color: "var(--bakar-hover)" }} onClick={() => navigate(`/klijent/${u.vlasnik_id}`)}>
                  {u.vlasnik}
                </button>
              </span>
            )}
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3, paddingTop: 1 }}>
            <span style={{ fontSize: 15.5, fontWeight: 600 }}>{fmtKM(u.iznos)} KM</span>
            {u.faktura_id ? (
              <button
                style={{ ...link, color: "var(--bakar-hover)" }}
                onClick={() => navigate(`/faktura/${u.faktura_id}`, { state: { nazad } })}
              >
                Faktura {fmtBrojFakture(u.f_broj!, u.f_godina!)}
                {u.f_status === "stornirana" ? " · stornirana" : ""}
              </button>
            ) : (
              <>
                <span style={{ fontSize: 13.5, color: "var(--labela)" }}>bez fakture</span>
                {samoCitanje ? null : pita === u.id ? (
                  <span style={{ display: "flex", gap: 6, marginTop: 2 }}>
                    <button className="dugme-primarno" style={{ ...malo, background: "var(--crveno)" }} onClick={() => obrisi(u)}>
                      Obriši
                    </button>
                    <button className="dugme-sekundarno" style={malo} onClick={() => setPita(null)}>Ne</button>
                  </span>
                ) : (
                  <button style={{ ...link, color: "var(--crveno)" }} onClick={() => setPita(u.id)}>Obriši upis</button>
                )}
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
