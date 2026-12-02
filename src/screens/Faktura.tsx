import { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useToast } from "../app/Toast";
import { FakturaA4 } from "../components/FakturaA4";
import { Ikona } from "../components/Ikona";
import { Tablica } from "../components/Tablica";
import { obrisiZadnjuFakturu, oznaciPlacenu, stornirajFakturu } from "../data/komande";
import { usePostavke, type Firma } from "../data/postavke";
import { sacuvajPdf, stampajStranicu } from "../data/sistem";
import { fakturaDetalj, NACIN_NA_FAKTURI, sacuvajNapomenuFakture, STATUS_FAKTURE, upisiPovrat, type FakturaDetalj } from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { fmtBrojFakture, fmtDatum, fmtKM, isoDatum } from "../lib/format";

/** Odakle se došlo na fakturu — za dugme „Nazad“. Šalje se kroz navigate(…, { state: { nazad } }). */
export type Nazad = { labela: string; put: string };

export function Faktura() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const toast = useToast();
  const { firma: firmaSada, stampac } = usePostavke();
  const nazad: Nazad = (useLocation().state as { nazad?: Nazad } | null)?.nazad ?? {
    labela: "Sve fakture",
    put: "/servisi?tab=sve",
  };
  const { podaci: f, greska } = useUpit(() => fakturaDetalj(id), [id]);
  const [pitaStorno, setPitaStorno] = useState(false);
  const [pitaBrisanje, setPitaBrisanje] = useState(false);

  if (greska) return <p>Faktura se ne može učitati.</p>;
  if (f === undefined) return null;
  if (f === null) return <p>Faktura nije pronađena.</p>;

  // Podaci firme kakvi su bili kad je faktura izdana (stare fakture: sadašnji iz Postavki).
  const firma: Firma = f.firma ? { ...firmaSada, ...(JSON.parse(f.firma) as Partial<Firma>) } : firmaSada;
  const broj = fmtBrojFakture(f.broj, f.godina);
  const st = STATUS_FAKTURE[f.status];
  const mozePlatiti = f.status === "neplacena" || f.status === "djelimicno";
  /** Koliko je klijent već platio (gotovina odmah nema posebnu uplatu). */
  const placeno = f.status === "placena" ? f.iznos : f.uplaceno;
  const placenoPrijeStorna = f.nacin_placanja === "gotovina" ? f.iznos : f.uplaceno;

  async function radi(akcija: () => Promise<void>, poruka: string) {
    try {
      await akcija();
      osvjezi();
      toast(poruka);
    } catch (e) {
      toast(String(e));
    }
  }

  async function stampaj() {
    const r = await stampajStranicu(stampac);
    if ("greska" in r) toast(r.greska);
    else if (r.nacin === "direktno") toast(`Faktura ${broj} je poslana na štampač${stampac ? ` ${stampac}` : ""}.`);
  }

  async function pdf() {
    try {
      const putanja = await sacuvajPdf(`Faktura ${broj.replace("/", "-")}`);
      if (putanja) toast(`Sačuvano u Dokumenti → Fakture: ${putanja.split(/[\\/]/).pop()}`);
      else toast("U prozoru za štampu odaberite „Sačuvaj kao PDF“.");
    } catch (e) {
      toast(String(e));
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <button
        onClick={() => navigate(nazad.put)}
        style={{
          alignSelf: "flex-start",
          height: 28,
          padding: 0,
          border: "none",
          background: "transparent",
          color: "var(--bakar-hover)",
          fontSize: 15,
          fontWeight: 600,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          cursor: "pointer",
        }}
      >
        <Ikona ime="back" velicina={17} />
        {nazad.labela}
      </button>

      <div style={{ display: "grid", gridTemplateColumns: "620px minmax(0,1fr)", gap: 48, alignItems: "start" }}>
        <FakturaA4 f={f} firma={firma} />

        <div style={{ position: "sticky", top: 0, display: "flex", flexDirection: "column", gap: 24, maxWidth: 340 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 14.5, color: "var(--labela)" }}>Faktura</span>
            <h1 className="broj" style={{ lineHeight: 1.05 }}>{broj}</h1>
            <span style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, fontSize: 15, fontWeight: 600, color: st.boja }}>
              <span style={{ width: 9, height: 9, borderRadius: 5, background: "currentColor" }} />
              {st.labela}
              <span style={{ color: "var(--labela)", fontWeight: 400 }}>· {NACIN_NA_FAKTURI[f.nacin_placanja]}</span>
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span
              className="broj"
              style={{ fontFamily: "var(--font-naslov)", fontSize: 40, fontWeight: 500, lineHeight: 1.05, letterSpacing: "-.01em" }}
            >
              {fmtKM(f.iznos)} <span style={{ fontSize: 19, color: "var(--prigusen)" }}>KM</span>
            </span>
            {f.status === "stornirana" && placenoPrijeStorna > 0.005 && (
              <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6, fontSize: 14.5, color: "var(--tekst-2)" }}>
                Prije storna je uplaćeno {fmtKM(placenoPrijeStorna)} KM.
                {f.povrat_datum ? (
                  <b style={{ color: "var(--zeleno)" }}>
                    Vraćeno kupcu {fmtDatum(f.povrat_datum)}: {fmtKM(f.povrat_iznos ?? 0)} KM.
                  </b>
                ) : (
                  <button
                    className="dugme-sekundarno"
                    style={{ height: 36, fontSize: 14 }}
                    onClick={() =>
                      radi(
                        () => upisiPovrat(f.id, placenoPrijeStorna, isoDatum()),
                        `Upisano: ${fmtKM(placenoPrijeStorna)} KM vraćeno kupcu.`,
                      )
                    }
                  >
                    Novac je vraćen kupcu ({fmtKM(placenoPrijeStorna)} KM)
                  </button>
                )}
              </span>
            )}
            {f.status === "djelimicno" && (
              <span style={{ fontSize: 14.5, color: "var(--tekst-2)" }}>
                Uplaćeno {fmtKM(f.uplaceno)} KM, ostalo {fmtKM(f.iznos - f.uplaceno)} KM.
              </span>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <button className="dugme-primarno" style={dugme(46)} onClick={stampaj}>
              <Ikona ime="printer" velicina={18} />
              Štampaj
            </button>
            <button className="dugme-sekundarno" style={dugme(44)} onClick={pdf}>
              <Ikona ime="download" velicina={17} />
              Sačuvaj kao PDF
            </button>
            {mozePlatiti && (
              <button
                style={{
                  ...dugme(44),
                  border: "1px solid var(--zeleno-ivica)",
                  borderRadius: 8,
                  background: "var(--zeleno-bg)",
                  color: "var(--zeleno)",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
                onClick={() => radi(() => oznaciPlacenu(f.id, isoDatum()), `Faktura ${broj} je označena kao plaćena.`)}
              >
                <Ikona ime="check" velicina={17} />
                Označi kao plaćenu
              </button>
            )}
          </div>

          {f.status !== "stornirana" && <NapomenaFakture key={f.id} f={f} />}

          <button
            onClick={() => navigate(`/vozilo/${f.vozilo_id}`)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              padding: "12px 14px",
              border: "1px solid var(--ivica)",
              borderRadius: 8,
              background: "var(--kartica)",
              textAlign: "left",
              cursor: "pointer",
              color: "var(--tekst)",
            }}
          >
            <Tablica reg={f.registracija} />
            <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 14.5, fontWeight: 600 }}>{f.model}</span>
              <span style={{ fontSize: 13.5, color: "var(--prigusen)" }}>{f.ime}</span>
            </span>
            <Ikona ime="chevron" velicina={16} style={{ color: "var(--chevron)" }} />
          </button>

          {f.status !== "stornirana" &&
            (pitaStorno ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                  padding: 16,
                  border: "1px solid var(--crveno-ivica)",
                  borderRadius: 8,
                  background: "var(--crveno-bg)",
                }}
              >
                <span style={{ fontSize: 14.5, color: "var(--tekst-2)", lineHeight: 1.45 }}>
                  Faktura ostaje u knjizi, ali se više ne računa u promet. Servis se poništava: podsjetnici i
                  termin vraćaju se kao prije njega. Ako je samo faktura bila pogrešna, upišite servis ponovo.
                </span>
                {placeno > 0.005 && (
                  <span style={{ fontSize: 14.5, fontWeight: 600, color: "var(--crveno)", lineHeight: 1.45 }}>
                    Klijent je za ovu fakturu već platio {fmtKM(placeno)} KM. Poslije storna mu taj novac vratite ili ga
                    uračunajte kad ponovo upišete ispravan servis.
                  </span>
                )}
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    className="dugme-primarno"
                    style={{ height: 40, background: "var(--crveno)" }}
                    onClick={() => {
                      setPitaStorno(false);
                      radi(() => stornirajFakturu(f.id), `Faktura ${broj} je stornirana.`);
                    }}
                  >
                    Da, storniraj
                  </button>
                  <button className="dugme-sekundarno" style={{ height: 40 }} onClick={() => setPitaStorno(false)}>
                    Odustani
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => setPitaStorno(true)}
                style={{
                  alignSelf: "flex-start",
                  border: "none",
                  background: "transparent",
                  padding: 0,
                  fontSize: 14.5,
                  fontWeight: 600,
                  color: "var(--crveno)",
                  cursor: "pointer",
                }}
              >
                Storniraj fakturu…
              </button>
            ))}

          {/* Greška pri upisu: zadnja faktura u godini se može obrisati (broj dobije sljedeća). */}
          {f.zadnja === 1 &&
            (pitaBrisanje ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16, border: "1px solid var(--crveno-ivica)", borderRadius: 8, background: "var(--crveno-bg)" }}>
                <span style={{ fontSize: 14.5, color: "var(--tekst-2)", lineHeight: 1.45 }}>
                  Faktura {broj} je zadnja izdana, pa se može obrisati zajedno sa servisom (stavke i uplate se brišu,
                  podsjetnici i termin vraćaju kao prije servisa). Sljedeća faktura će ponovo dobiti broj <b>{broj}</b>.
                </span>
                <span style={{ fontSize: 14.5, fontWeight: 600, color: "var(--crveno)", lineHeight: 1.45 }}>
                  Brišite samo ako faktura još nije data kupcu ni knjigovođi — inače je stornirajte.
                </span>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    className="dugme-primarno"
                    style={{ height: 40, background: "var(--crveno)" }}
                    onClick={async () => {
                      setPitaBrisanje(false);
                      try {
                        const oslobodjen = await obrisiZadnjuFakturu(f.id);
                        osvjezi();
                        toast(`Faktura ${oslobodjen} i servis su obrisani. Upišite servis ponovo — dobiće broj ${oslobodjen}.`);
                        navigate(`/vozilo/${f.vozilo_id}`);
                      } catch (e) {
                        toast(String(e));
                      }
                    }}
                  >
                    Da, obriši fakturu i servis
                  </button>
                  <button className="dugme-sekundarno" style={{ height: 40 }} onClick={() => setPitaBrisanje(false)}>
                    Odustani
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => setPitaBrisanje(true)}
                style={{ alignSelf: "flex-start", border: "none", background: "transparent", padding: 0, fontSize: 14.5, fontWeight: 600, color: "var(--crveno)", cursor: "pointer" }}
              >
                Obriši fakturu i servis (greška pri upisu)…
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}

const dugme = (h: number) =>
  ({
    height: h,
    fontSize: 15.5,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  }) as const;

/** Napomena ispod iznosa na fakturi (npr. garancija) — može se dopisati i poslije izdavanja. */
function NapomenaFakture({ f }: { f: FakturaDetalj }) {
  const toast = useToast();
  const [tekst, setTekst] = useState(f.napomena ?? "");
  const izmijenjeno = tekst.trim() !== (f.napomena ?? "");
  async function sacuvaj() {
    try {
      await sacuvajNapomenuFakture(f.id, tekst);
      osvjezi();
      toast(tekst.trim() ? "Napomena je upisana na fakturu." : "Napomena je uklonjena sa fakture.");
    } catch (e) {
      toast(String(e));
    }
  }
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 14, fontWeight: 500 }}>
        Napomena na fakturi <span style={{ color: "var(--labela)", fontWeight: 400 }}>(nije obavezno)</span>
      </span>
      <textarea
        className="polje"
        rows={3}
        maxLength={300}
        value={tekst}
        onChange={(e) => setTekst(e.target.value)}
        placeholder="npr. Garancija na rad 6 mjeseci ili 10.000 km"
        aria-label="Napomena na fakturi"
        style={{ resize: "vertical", padding: "10px 12px", height: "auto", lineHeight: 1.4 }}
      />
      {izmijenjeno && (
        <button className="dugme-sekundarno" style={{ height: 38, fontSize: 14, alignSelf: "flex-start", padding: "0 14px" }} onClick={sacuvaj}>
          Sačuvaj napomenu
        </button>
      )}
    </label>
  );
}
