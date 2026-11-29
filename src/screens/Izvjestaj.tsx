import type { CSSProperties, ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useToast } from "../app/Toast";
import { Ikona } from "../components/Ikona";
import { izvjestajGodine, sacuvajExcel, type FakturaIzvjestaja } from "../data/izvoz";
import { usePostavke, type Firma } from "../data/postavke";
import { sacuvajPdf, stampajStranicu } from "../data/sistem";
import { useUpit } from "../data/useUpit";
import { fmtDatum, fmtKM, isoDatum, mnozina, MJESECI } from "../lib/format";

// Izvještaj za knjigovođu za jednu godinu, kao A4 listovi: 1. strana promet po mjesecima i zbirovi,
// zatim sve izdane fakture i uplate (po REDOVA_PO_STRANI). Štampa i PDF kao faktura (stampa.rs);
// CSS za štampu: global.css „Štampa izvještaja“. Isti podaci idu u Excel (izvoz.rs).

const REDOVA_PO_STRANI = 40;
const SIVA = "#6F675B";
const STATUS: Record<FakturaIzvjestaja["status"], string> = {
  placena: "Plaćena",
  neplacena: "Nije plaćena",
  djelimicno: "Djelimično",
  stornirana: "Stornirana",
};

function naStrane<T>(redovi: T[]): T[][] {
  const strane: T[][] = [];
  for (let i = 0; i < redovi.length; i += REDOVA_PO_STRANI) strane.push(redovi.slice(i, i + REDOVA_PO_STRANI));
  return strane.length ? strane : [[]];
}

export function Izvjestaj() {
  const godina = Number(useParams().godina);
  const navigate = useNavigate();
  const toast = useToast();
  const { firma, stampac } = usePostavke();
  const { podaci: iz, greska } = useUpit(() => izvjestajGodine(godina), [godina]);

  if (greska) return <p>Izvještaj se ne može napraviti: {String(greska)}</p>;
  if (!iz) return null;

  const vazece = iz.fakture.filter((f) => f.status !== "stornirana");
  const fakturisano = vazece.reduce((a, f) => a + f.iznos, 0);
  const promet = iz.mjeseci.reduce((a, m) => a + m.promet, 0);
  const nenaplaceno = iz.mjeseci.reduce((a, m) => a + m.nenaplaceno, 0);
  const uplaceno = iz.uplate.reduce((a, u) => a + u.iznos, 0);
  const straneF = naStrane(iz.fakture);
  const straneU = naStrane(iz.uplate);
  const ukupnoStrana = 1 + straneF.length + straneU.length;
  const naslovFajla = `Knjigovođa ${godina} - ${firma.naziv}`;

  async function stampaj() {
    const r = await stampajStranicu(stampac);
    if ("greska" in r) toast(r.greska);
    else if (r.nacin === "direktno") toast(`Izvještaj (${ukupnoStrana} ${mnozina(ukupnoStrana, "strana", "strane", "strana")}) je poslan na štampač.`);
  }
  async function pdf() {
    try {
      const putanja = await sacuvajPdf(naslovFajla);
      if (putanja) toast(`Sačuvano u Dokumenti → Fakture: ${putanja.split(/[\\/]/).pop()}`);
      else toast("U prozoru za štampu odaberite „Sačuvaj kao PDF“.");
    } catch (e) {
      toast(String(e));
    }
  }
  async function excel() {
    try {
      const putanja = await sacuvajExcel(godina, firma.naziv);
      if (putanja) toast(`Excel je sačuvan: ${putanja.split(/[\\/]/).pop()}`);
    } catch (e) {
      toast(String(e));
    }
  }

  const dugme = (h: number): CSSProperties => ({ width: "100%", height: h, justifyContent: "center", display: "flex", alignItems: "center", gap: 9 });
  let strana = 1;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <button
        className="ne-stampaj"
        onClick={() => navigate("/servisi?tab=mjeseci")}
        style={{ alignSelf: "flex-start", height: 28, padding: 0, border: "none", background: "transparent", display: "flex", alignItems: "center", gap: 7, fontSize: 15, fontWeight: 600, color: "var(--bakar-hover)", cursor: "pointer" }}
      >
        <Ikona ime="back" velicina={17} />
        Po mjesecima
      </button>

      <div style={{ display: "grid", gridTemplateColumns: "620px minmax(0,1fr)", gap: 48, alignItems: "start" }}>
        <div className="izvjestaj-a4" style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          {/* 1. strana: zbirovi i po mjesecima */}
          <List firma={firma} godina={godina} strana={strana++} ukupno={ukupnoStrana}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", borderTop: "1px solid var(--tekst)", paddingTop: 16 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                <span style={{ fontFamily: "var(--font-naslov)", fontSize: 27, fontWeight: 500, lineHeight: 1 }}>Izvještaj za knjigovođu</span>
                <span style={{ fontSize: 13 }}><b>{godina}.</b> godina</span>
              </div>
              <span style={{ fontSize: 10, color: SIVA }}>Izrađeno {fmtDatum(isoDatum())}</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: 8 }}>
              <Zbir labela="Fakturisano" iznos={fakturisano} pod={`${vazece.length} ${mnozina(vazece.length, "faktura", "fakture", "faktura")}`} />
              <Zbir
                labela="Stornirano"
                iznos={iz.fakture.filter((f) => f.status === "stornirana").reduce((a, f) => a + f.iznos, 0)}
                pod={`${iz.fakture.length - vazece.length} ${mnozina(iz.fakture.length - vazece.length, "faktura", "fakture", "faktura")} (ne važe)`}
              />
              <Zbir labela="Promet (svi servisi)" iznos={promet} pod={`${iz.mjeseci.reduce((a, m) => a + m.servisa, 0)} servisa`} />
              <Zbir labela="Nije naplaćeno" iznos={nenaplaceno} pod="na današnji dan" />
            </div>
            <Tabela
              kolone="minmax(0,1fr) 46px 72px 72px 78px 78px 72px"
              zaglavlje={["Mjesec", "Servisa", "Rad", "Dijelovi", "Promet", "Fakturisano", "Nenapl."]}
              desno={[1, 2, 3, 4, 5, 6]}
              redovi={iz.mjeseci.map((m) => [
                MJESECI[m.mjesec - 1], m.servisa ? String(m.servisa) : "—", km(m.rad), km(m.dijelovi), km(m.promet), km(m.fakturisano), km(m.nenaplaceno),
              ])}
              ukupno={[
                `Ukupno ${godina}.`, String(iz.mjeseci.reduce((a, m) => a + m.servisa, 0)),
                fmtKM(iz.mjeseci.reduce((a, m) => a + m.rad, 0)), fmtKM(iz.mjeseci.reduce((a, m) => a + m.dijelovi, 0)),
                fmtKM(promet), fmtKM(fakturisano), fmtKM(nenaplaceno),
              ]}
              visina={22}
            />
            <div style={{ fontSize: 9.5, color: SIVA, lineHeight: 1.5 }}>
              Iznosi u KM, bez PDV-a (firma nije u sistemu PDV-a). Promet = svi servisi u mjesecu (po datumu servisa),
              fakturisano = fakture izdane u mjesecu; stornirane fakture se ne računaju. Uplate (dugovi, žiralno) u {godina}.:{" "}
              {fmtKM(uplaceno)} KM. Spisak faktura i uplata je na sljedećim stranama.
            </div>
          </List>

          {straneF.map((redovi, i) => (
            <List key={`f${i}`} firma={firma} godina={godina} strana={strana++} ukupno={ukupnoStrana} naslov={`Izdane fakture ${godina}.`}>
              <Tabela
                kolone="52px 58px minmax(0,1fr) 74px 60px 64px 64px"
                zaglavlje={["Broj", "Datum", "Kupac", "Registracija", "Plaćanje", "Status", "Iznos KM"]}
                desno={[6]}
                redovi={redovi.map((f) => [
                  `${String(f.broj).padStart(3, "0")}/${f.godina}`, fmtDatum(f.datum), f.kupac, f.registracija, f.nacin, STATUS[f.status], fmtKM(f.iznos),
                ])}
                sivi={redovi.map((f) => f.status === "stornirana")}
                ukupno={i === straneF.length - 1 && iz.fakture.length ? ["Ukupno (bez storniranih)", "", "", "", "", "", fmtKM(fakturisano)] : undefined}
                prazno={`U ${godina}. nema izdanih faktura.`}
              />
            </List>
          ))}

          {straneU.map((redovi, i) => (
            <List key={`u${i}`} firma={firma} godina={godina} strana={strana++} ukupno={ukupnoStrana} naslov={`Uplate ${godina}. (dugovi, žiralno, djelimično)`}>
              <Tabela
                kolone="58px minmax(0,1fr) 74px 92px minmax(0,0.8fr) 64px"
                zaglavlje={["Datum", "Kupac", "Registracija", "Faktura", "Servis", "Iznos KM"]}
                desno={[5]}
                redovi={redovi.map((u) => [fmtDatum(u.datum), u.kupac, u.registracija, u.faktura ?? "bez fakture", u.opis, fmtKM(u.iznos)])}
                ukupno={i === straneU.length - 1 && iz.uplate.length ? ["Ukupno", "", "", "", "", fmtKM(uplaceno)] : undefined}
                prazno={`U ${godina}. nema naknadnih uplata.`}
              />
            </List>
          ))}
        </div>

        <div className="ne-stampaj" style={{ position: "sticky", top: 0, display: "flex", flexDirection: "column", gap: 22, maxWidth: 340 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 14.5, color: "var(--labela)" }}>Izvještaj za knjigovođu</span>
            <h1 className="broj" style={{ lineHeight: 1.05 }}>{godina}.</h1>
            <span style={{ fontSize: 15, color: "var(--tekst-2)" }}>
              {ukupnoStrana} {mnozina(ukupnoStrana, "strana", "strane", "strana")} · {iz.fakture.length}{" "}
              {mnozina(iz.fakture.length, "faktura", "fakture", "faktura")} · {iz.uplate.length} {mnozina(iz.uplate.length, "uplata", "uplate", "uplata")}
            </span>
          </div>
          <span className="broj" style={{ fontFamily: "var(--font-naslov)", fontSize: 36, fontWeight: 500, lineHeight: 1.05 }}>
            {fmtKM(fakturisano)} <span style={{ fontSize: 18, color: "var(--prigusen)" }}>KM fakturisano</span>
          </span>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <button className="dugme-primarno" style={dugme(46)} onClick={stampaj}>
              <Ikona ime="printer" velicina={18} />
              Štampaj
            </button>
            <button className="dugme-sekundarno" style={dugme(44)} onClick={pdf}>
              <Ikona ime="download" velicina={17} />
              Sačuvaj kao PDF
            </button>
            <button className="dugme-sekundarno" style={dugme(44)} onClick={excel}>
              <Ikona ime="download" velicina={17} />
              Sačuvaj kao Excel
            </button>
          </div>
          <span style={{ fontSize: 13.5, color: "var(--labela)", lineHeight: 1.5 }}>
            Excel ima tri lista: Po mjesecima, Fakture (sa adresom kupca, datumom usluge i plaćenim iznosom) i Uplate —
            knjigovođa ga može dalje sortirati i filtrirati.
          </span>
        </div>
      </div>
    </div>
  );
}

const km = (x: number) => (Math.abs(x) < 0.005 ? "—" : fmtKM(x));

function List({ firma, godina, strana, ukupno, naslov, children }: { firma: Firma; godina: number; strana: number; ukupno: number; naslov?: string; children: ReactNode }) {
  return (
    <div
      className="list-a4"
      style={{
        width: 620,
        height: 876,
        overflow: "hidden",
        background: "#fff",
        boxShadow: "0 1px 2px rgba(60,40,20,.08), 0 10px 30px rgba(60,40,20,.10)",
        padding: "36px 42px 26px",
        display: "flex",
        flexDirection: "column",
        gap: 16,
        fontSize: 10,
        lineHeight: 1.4,
        color: "var(--tekst)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 20 }}>
        {strana === 1 ? (
          <img src="/assets/logo-svijetli.png" alt={firma.naziv} style={{ width: 130, height: "auto", display: "block" }} />
        ) : (
          <span style={{ fontFamily: "var(--font-naslov)", fontSize: 17, fontWeight: 500 }}>{naslov}</span>
        )}
        <div style={{ textAlign: "right", fontSize: 9.5, lineHeight: 1.5, color: "var(--tekst-2)" }}>
          <div style={{ fontWeight: 700, fontSize: 11, color: "var(--tekst)" }}>{firma.naziv}</div>
          {strana === 1 && firma.adresa && <div>{firma.adresa}</div>}
          {strana === 1 && firma.id_broj && <div>ID {firma.id_broj}</div>}
        </div>
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16, minHeight: 0 }}>{children}</div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 8.5, color: SIVA, borderTop: "1px solid #E4DDD2", paddingTop: 6 }}>
        <span>{firma.naziv} · izvještaj za {godina}.</span>
        <span>strana {strana} od {ukupno}</span>
      </div>
    </div>
  );
}

function Zbir({ labela, iznos, pod }: { labela: string; iznos: number; pod: string }) {
  return (
    <div style={{ border: "1px solid #E4DDD2", borderRadius: 6, padding: "8px 10px", display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ fontSize: 9, color: SIVA }}>{labela}</span>
      <span style={{ fontSize: 13.5, fontWeight: 700 }}>{fmtKM(iznos)} KM</span>
      <span style={{ fontSize: 8.5, color: SIVA }}>{pod}</span>
    </div>
  );
}

function Tabela({
  kolone, zaglavlje, redovi, desno, ukupno, sivi, prazno, visina = 17,
}: {
  kolone: string;
  zaglavlje: string[];
  redovi: string[][];
  desno: number[];
  ukupno?: string[];
  sivi?: boolean[];
  prazno?: string;
  visina?: number;
}) {
  const celija = (i: number, jako = false): CSSProperties => ({
    textAlign: desno.includes(i) ? "right" : "left",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    fontWeight: jako ? 700 : 400,
  });
  const red: CSSProperties = { display: "grid", gridTemplateColumns: kolone, gap: 8, alignItems: "center", minHeight: visina };
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ ...red, borderBottom: "1px solid var(--tekst)", fontSize: 8.5, color: SIVA, paddingBottom: 3 }}>
        {zaglavlje.map((z, i) => <span key={i} style={celija(i)}>{z}</span>)}
      </div>
      {redovi.map((r, j) => (
        <div
          key={j}
          style={{ ...red, borderBottom: "1px solid #EFEAE2", fontSize: 9.5, color: sivi?.[j] ? "#9A938A" : undefined, fontStyle: sivi?.[j] ? "italic" : undefined }}
        >
          {r.map((c, i) => <span key={i} style={celija(i)}>{c}</span>)}
        </div>
      ))}
      {redovi.length === 0 && prazno && <div style={{ padding: "10px 0", color: SIVA }}>{prazno}</div>}
      {ukupno && (
        <div style={{ ...red, borderTop: "1.5px solid var(--tekst)", fontSize: 10, minHeight: visina + 4 }}>
          {ukupno.slice(1, -1).every((c) => c === "") ? (
            <>
              <span style={{ ...celija(0, true), gridColumn: `1 / span ${ukupno.length - 1}` }}>{ukupno[0]}</span>
              <span style={celija(ukupno.length - 1, true)}>{ukupno[ukupno.length - 1]}</span>
            </>
          ) : (
            ukupno.map((c, i) => <span key={i} style={celija(i, true)}>{c}</span>)
          )}
        </div>
      )}
    </div>
  );
}
