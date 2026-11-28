import { useNavigate } from "react-router-dom";
import { zakazaniTermini } from "../data/upiti";
import { useUpit } from "../data/useUpit";
import { fmtDan, isoDatum } from "../lib/format";
import { Ikona } from "./Ikona";

// Desna kolona na Vozilu i Klijentu: zakazani termini + „Zakaži termin“.
export function ZakazaniTermini({ voziloId, klijentId, zaVozilo }: { voziloId?: number; klijentId?: number; zaVozilo?: number }) {
  const navigate = useNavigate();
  const { podaci: lista = [] } = useUpit(
    () => zakazaniTermini(voziloId ? { vozilo_id: voziloId } : { klijent_id: klijentId }),
    [voziloId, klijentId],
  );
  const danas = isoDatum();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={{ fontSize: 13.5, fontWeight: 600, color: "var(--labela)" }}>Zakazani termin</span>
      {lista.map((t) => (
        <button
          key={t.id}
          onClick={() => navigate("/termini")}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            padding: "10px 12px",
            border: `1px solid ${t.datum < danas ? "var(--crveno-ivica)" : "var(--bakar-ivica)"}`,
            borderRadius: 8,
            background: t.datum < danas ? "var(--crveno-bg)" : "var(--bakar-bg-2)",
            textAlign: "left",
            cursor: "pointer",
            color: "var(--tekst)",
          }}
        >
          <span style={{ fontSize: 15, fontWeight: 600, color: t.datum < danas ? "var(--crveno)" : "var(--bakar-hover)" }}>
            {fmtDan(t.datum)}{t.vrijeme ? ` u ${t.vrijeme}` : ""}{t.datum < danas ? " · nije došao" : ""}
          </span>
          <span style={{ fontSize: 14, color: "var(--prigusen)" }}>
            {[klijentId ? t.registracija : "", t.opis].filter(Boolean).join(" · ") || "bez opisa"}
          </span>
        </button>
      ))}
      <button
        onClick={() => navigate(`/termini?novi=1${zaVozilo ? `&vozilo=${zaVozilo}` : ""}`)}
        className="dugme-sekundarno"
        style={{ alignSelf: "flex-start", height: 38, fontSize: 14.5, display: "inline-flex", alignItems: "center", gap: 7 }}
      >
        <Ikona ime="calendar" velicina={16} />
        Zakaži termin
      </button>
    </div>
  );
}
