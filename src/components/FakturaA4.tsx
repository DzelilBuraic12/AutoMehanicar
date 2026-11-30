import type { Firma } from "../data/postavke";
import { NACIN_NA_FAKTURI, type FakturaDetalj } from "../data/upiti";
import { fmtBrojFakture, fmtDatum, fmtKM, fmtKm, zaPolje } from "../lib/format";

// A4 list fakture — README ekran 4. Na ekranu 620px; pri štampi se skalira na cijelu A4 stranu.
// Nema PDV-a: „Firma nije u sistemu PDV-a.“, ukupno = zbir stavki.

const SIVA = "#6F675B";
const kolone = "22px minmax(0,1fr) 40px 32px 62px 70px";

export function FakturaA4({ f, firma }: { f: FakturaDetalj; firma: Firma }) {
  const storno = f.status === "stornirana";
  return (
    <div
      className="faktura-a4"
      style={{
        width: 620,
        minHeight: 877,
        background: "#fff",
        boxShadow: "0 1px 2px rgba(60,40,20,.08), 0 10px 30px rgba(60,40,20,.10)",
        padding: "44px 46px 38px",
        display: "flex",
        flexDirection: "column",
        gap: 20,
        fontSize: 11,
        lineHeight: 1.45,
        color: "var(--tekst)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 20 }}>
        <img src="/assets/logo-svijetli.png" alt={firma.naziv} style={{ width: 150, height: "auto", display: "block" }} />
        <div style={{ textAlign: "right", fontSize: 10.5, lineHeight: 1.55, color: "var(--tekst-2)" }}>
          <div style={{ fontWeight: 700, fontSize: 12.5, color: "var(--tekst)" }}>{firma.naziv}</div>
          {firma.adresa && <div>{firma.adresa}</div>}
          {firma.telefon && <div>Tel. {firma.telefon}</div>}
          {firma.id_broj && <div>ID {firma.id_broj}</div>}
        </div>
      </div>

      {storno && (
        <div
          style={{
            borderTop: "1.5px solid var(--crveno)",
            borderBottom: "1.5px solid var(--crveno)",
            padding: "5px 0",
            textAlign: "center",
            fontWeight: 700,
            letterSpacing: ".14em",
            color: "var(--crveno)",
            fontSize: 11,
          }}
        >
          STORNIRANO — FAKTURA NE VAŽI
        </div>
      )}

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: 20,
          borderTop: "1px solid var(--tekst)",
          paddingTop: 18,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontFamily: "var(--font-naslov)", fontSize: 32, fontWeight: 500, lineHeight: 1 }}>Faktura</span>
          <span style={{ fontSize: 13 }}>
            broj <b>{fmtBrojFakture(f.broj, f.godina)}</b>
          </span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "auto auto", gap: "2px 16px", fontSize: 10.5 }}>
          <span style={{ color: SIVA }}>Datum izdavanja</span>
          <span style={{ textAlign: "right" }}>{fmtDatum(f.datum)}</span>
          {f.datum_servisa !== f.datum && (
            <>
              <span style={{ color: SIVA }}>Datum usluge</span>
              <span style={{ textAlign: "right" }}>{fmtDatum(f.datum_servisa)}</span>
            </>
          )}
          <span style={{ color: SIVA }}>Mjesto izdavanja</span>
          <span style={{ textAlign: "right" }}>{firma.mjesto}</span>
          <span style={{ color: SIVA }}>Način plaćanja</span>
          <span style={{ textAlign: "right" }}>{NACIN_NA_FAKTURI[f.nacin_placanja] ?? f.nacin_placanja}</span>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <Okvir naslov="KUPAC" glavno={f.ime} sporedno={f.adresa} />
        <Okvir
          naslov="VOZILO"
          glavno={f.model}
          sporedno={`${f.registracija ? `Reg. ${f.registracija}` : "Bez registracije"}${f.km ? ` · ${fmtKm(f.km)} km` : ""}`}
        />
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: kolone,
            gap: 8,
            padding: "0 0 6px",
            borderBottom: "1px solid var(--tekst)",
            fontSize: 9.5,
            fontWeight: 600,
            color: "var(--prigusen)",
          }}
        >
          <span>R.br.</span>
          <span>Opis</span>
          <span style={{ textAlign: "right" }}>Kol.</span>
          <span>JM</span>
          <span style={{ textAlign: "right" }}>Cijena</span>
          <span style={{ textAlign: "right" }}>Iznos</span>
        </div>
        {f.stavke.map((l, i) => (
          <div
            key={i}
            style={{ display: "grid", gridTemplateColumns: kolone, gap: 8, padding: "6px 0", borderBottom: "1px solid var(--razdjelnik)" }}
          >
            <span style={{ color: SIVA }}>{i + 1}.</span>
            <span>{l.opis}</span>
            <span style={{ textAlign: "right" }}>{zaPolje(l.kolicina)}</span>
            <span>{l.jm}</span>
            <span style={{ textAlign: "right" }}>{fmtKM(l.cijena)}</span>
            <span style={{ textAlign: "right" }}>{fmtKM(l.kolicina * l.cijena)}</span>
          </div>
        ))}
      </div>

      <div style={{ alignSelf: "flex-end", width: 250, display: "flex", flexDirection: "column", gap: 4 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            borderTop: "1px solid var(--tekst)",
            marginTop: 4,
            paddingTop: 7,
          }}
        >
          <span style={{ fontWeight: 700, fontSize: 11.5 }}>Ukupno za platiti</span>
          <span style={{ fontWeight: 700, fontSize: 15 }}>{fmtKM(f.iznos)} KM</span>
        </div>
        <span style={{ color: SIVA, fontSize: 10, marginTop: 4 }}>Firma nije u sistemu PDV-a.</span>
      </div>

      <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 30 }}>
        {firma.ziro && (
          <span style={{ fontSize: 10.5, color: "var(--tekst-2)" }}>
            Uplatu izvršiti na žiro račun <b>{firma.ziro}</b>. Kao poziv na broj navedite broj fakture.
          </span>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 60 }}>
          <Potpis tekst="Fakturisao" />
          <Potpis tekst="Robu i uslugu preuzeo" />
        </div>
      </div>
    </div>
  );
}

function Okvir({ naslov, glavno, sporedno }: { naslov: string; glavno: string; sporedno: string }) {
  return (
    <div style={{ background: "var(--th-bg)", borderRadius: 5, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 1 }}>
      <span style={{ fontSize: 9.5, fontWeight: 600, color: SIVA, letterSpacing: ".06em" }}>{naslov}</span>
      <span style={{ fontSize: 12.5, fontWeight: 700 }}>{glavno}</span>
      {sporedno && <span>{sporedno}</span>}
    </div>
  );
}

function Potpis({ tekst }: { tekst: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={{ height: 26, borderBottom: "1px solid var(--tekst)" }} />
      <span style={{ fontSize: 10, color: "var(--prigusen)" }}>{tekst}</span>
    </div>
  );
}
