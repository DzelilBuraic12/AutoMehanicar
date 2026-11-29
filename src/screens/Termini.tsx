import { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useToast } from "../app/Toast";
import { BiracVozila } from "../components/BiracVozila";
import { Ikona } from "../components/Ikona";
import { Tablica } from "../components/Tablica";
import { zakaziTermin } from "../data/komande";
import { otkaziTermin } from "../data/komande";
import { pomjeriTermin, termini, vozilaZaIzbor, type Termin } from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { fmtDan, fmtDatum, isoDatum, zaDana } from "../lib/format";
import s from "./Lista.module.css";

// Zakazani termini: ko kad dolazi na servis. Propušteni (datum prošao, nije došao) su na vrhu.

const KOLONE = "90px minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr) 290px";

export function Termini() {
  const [params, setParams] = useSearchParams();
  const { podaci: lista = [] } = useUpit(() => termini());
  const danas = isoDatum();
  const sutra = zaDana(1);
  const noviOtvoren = params.has("novi");

  const propusteni = lista.filter((t) => t.status === "zakazan" && t.datum < danas);
  const buduci = lista.filter((t) => t.datum >= danas);
  const dani = [...new Set(buduci.map((t) => t.datum))];

  return (
    <div className={s.ekran}>
      <div className={s.zaglavlje}>
        <div className={s.naslovBlok}>
          <h1>Termini</h1>
          <span className={s.podnaslov}>Ko kad dolazi na servis. Kad upišete servis, termin se sam označi kao „Došao“.</span>
        </div>
        {!noviOtvoren && (
          <button className={`dugme-primarno ${s.dugmeNovi}`} onClick={() => setParams({ novi: "1" }, { replace: true })}>
            <Ikona ime="plus" velicina={18} />
            Novi termin
          </button>
        )}
      </div>

      {noviOtvoren && (
        <NoviTermin
          voziloId={Number(params.get("vozilo")) || null}
          opis={params.get("opis") ?? ""}
          onZatvori={() => setParams({}, { replace: true })}
        />
      )}

      {lista.filter((t) => t.status === "zakazan").length === 0 && !noviOtvoren && (
        <div className={s.prazno} style={{ border: "1px solid var(--ivica)", borderRadius: 10 }}>
          Nema zakazanih termina. Kliknite „Novi termin“, ili na Pregledu „Nazvao sam“ → „Dolazi“.
        </div>
      )}

      {propusteni.length > 0 && (
        <Grupa naslov="Propušteni — nisu došli" boja="var(--crveno)" termini={propusteni} danas={danas} />
      )}
      {dani.map((d) => (
        <Grupa
          key={d}
          naslov={d === danas ? `Danas · ${fmtDatum(d)}` : d === sutra ? `Sutra · ${fmtDatum(d)}` : fmtDan(d)}
          boja={d === danas ? "var(--bakar-hover)" : "var(--tekst)"}
          termini={buduci.filter((t) => t.datum === d)}
          danas={danas}
        />
      ))}
    </div>
  );
}

function Grupa({ naslov, boja, termini, danas }: { naslov: string; boja: string; termini: Termin[]; danas: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <span style={{ display: "flex", gap: 8, fontSize: 15, fontWeight: 600, color: boja }}>
        {naslov}
        <span style={{ color: "var(--labela)", fontWeight: 500 }}>{termini.length}</span>
      </span>
      <div className={s.tabela}>
        {termini.map((t) => (
          <RedTermina key={t.id} t={t} danas={danas} />
        ))}
      </div>
    </div>
  );
}

export function RedTermina({ t, danas, kompaktno }: { t: Termin; danas: string; kompaktno?: boolean }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [rezim, setRezim] = useState<"normalno" | "pomjeri" | "otkazi">("normalno");
  const [datum, setDatum] = useState(t.datum);
  const [vrijeme, setVrijeme] = useState(t.vrijeme ?? "");
  const dosao = t.status === "dosao";
  const propusten = t.datum < danas;
  const malo = { height: 36, padding: "0 12px", fontSize: 14 } as const;

  async function pomjeri() {
    if (datum < danas) return toast("Taj datum je prošao. Odaberite današnji ili kasniji.");
    try {
      await pomjeriTermin(t.id, datum, vrijeme || null);
    } catch (e) {
      return toast(String(e));
    }
    setRezim("normalno");
    osvjezi();
    toast(`Termin za ${t.ime} je pomjeren na ${fmtDatum(datum)}${vrijeme ? ` u ${vrijeme}` : ""}.`);
  }

  async function otkazi() {
    try {
      await otkaziTermin(t.id);
    } catch (e) {
      return toast(String(e));
    }
    osvjezi();
    toast(`Termin za ${t.ime} je otkazan.`);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", background: "var(--kartica)" }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: kompaktno ? "90px minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr) 160px" : KOLONE,
          gap: 18,
          alignItems: "center",
          minHeight: 62,
          padding: "10px 20px",
          opacity: dosao ? 0.5 : 1,
        }}
      >
        <span style={{ fontFamily: "var(--font-naslov)", fontSize: 21, fontWeight: 500, color: t.vrijeme ? "var(--tekst)" : "var(--labela)" }}>
          {t.vrijeme ?? (propusten ? fmtDatum(t.datum).slice(0, 6) : "—")}
        </span>
        <span className={s.kolona}>
          <button
            onClick={() => navigate(`/klijent/${t.klijent_id}`)}
            style={{ alignSelf: "flex-start", border: "none", background: "transparent", padding: 0, fontSize: 16, fontWeight: 600, color: "var(--tekst)", cursor: "pointer", textAlign: "left" }}
          >
            {t.ime}
          </button>
          <span style={{ fontSize: 15, color: "var(--tekst-2)" }}>{t.telefon}</span>
        </span>
        <button
          onClick={() => navigate(`/vozilo/${t.vozilo_id}`)}
          style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 5, border: "none", background: "transparent", padding: 0, cursor: "pointer", textAlign: "left", color: "var(--tekst)", fontSize: 15, minWidth: 0 }}
        >
          <span>{t.model}</span>
          <Tablica reg={t.registracija} velicina="mala" />
        </button>
        <span style={{ fontSize: 15, fontWeight: 500, color: t.opis ? "var(--tekst)" : "var(--labela)" }}>{t.opis || "—"}</span>
        <span style={{ display: "flex", justifyContent: "flex-end", gap: 6, flexWrap: "wrap" }}>
          {dosao ? (
            <span style={{ fontSize: 14.5, fontWeight: 600, color: "var(--zeleno)", display: "flex", alignItems: "center", gap: 6 }}>
              <Ikona ime="check" velicina={15} />
              Došao
            </span>
          ) : (
            <>
              {t.datum <= danas && (
                <button className="dugme-primarno" style={malo} onClick={() => navigate(`/novi-servis?vozilo=${t.vozilo_id}`)}>
                  Upiši servis
                </button>
              )}
              {!kompaktno && rezim === "normalno" && (
                <>
                  <button className="dugme-sekundarno" style={malo} onClick={() => setRezim("pomjeri")}>Pomjeri</button>
                  <button className="dugme-sekundarno" style={{ ...malo, color: "var(--crveno)" }} onClick={() => setRezim("otkazi")}>
                    Otkaži
                  </button>
                </>
              )}
            </>
          )}
        </span>
      </div>
      {rezim === "pomjeri" && (
        <div className={s.uplataTraka}>
          <span style={{ fontSize: 14.5, color: "var(--prigusen)" }}>Novi datum:</span>
          <input type="date" className="polje" style={{ width: 170, height: 40 }} value={datum} min={danas} onChange={(e) => e.target.value && setDatum(e.target.value)} />
          <input type="time" className="polje" style={{ width: 120, height: 40 }} value={vrijeme} onChange={(e) => setVrijeme(e.target.value)} aria-label="Vrijeme" />
          <button className="dugme-primarno" style={{ height: 40, fontSize: 14.5 }} onClick={pomjeri}>Sačuvaj</button>
          <button className={s.odustani} onClick={() => setRezim("normalno")}>Odustani</button>
        </div>
      )}
      {rezim === "otkazi" && (
        <div className={s.uplataTraka} style={{ background: "var(--crveno-bg)" }}>
          <span style={{ fontSize: 14.5, color: "var(--tekst-2)", flex: 1 }}>Otkazati termin za {t.ime} ({fmtDatum(t.datum)})?</span>
          <button className="dugme-primarno" style={{ height: 38, fontSize: 14.5, background: "var(--crveno)" }} onClick={otkazi}>Da, otkaži</button>
          <button className="dugme-sekundarno" style={{ height: 38, fontSize: 14.5 }} onClick={() => setRezim("normalno")}>Ne</button>
        </div>
      )}
    </div>
  );
}

// ───────────── Novi termin ─────────────

function NoviTermin({ voziloId, opis: pocetniOpis, onZatvori }: { voziloId: number | null; opis: string; onZatvori: () => void }) {
  const toast = useToast();
  const { podaci: vozila = [] } = useUpit(vozilaZaIzbor);
  const [vozilo, setVozilo] = useState<number | null>(voziloId);
  const [datum, setDatum] = useState(zaDana(1));
  const [vrijeme, setVrijeme] = useState("");
  const [opis, setOpis] = useState(pocetniOpis);
  const datumRef = useRef<HTMLInputElement>(null);
  const v = vozila.find((x) => x.id === vozilo);

  async function zakazi() {
    if (!vozilo) return toast("Odaberite vozilo.");
    if (!datum) return toast("Odaberite datum.");
    if (datum < isoDatum()) return toast("Taj datum je prošao. Odaberite današnji ili kasniji.");
    try {
      await zakaziTermin({ vozilo_id: vozilo, datum, vrijeme: vrijeme || null, opis, podsjetnik_id: null, danas: isoDatum() });
      osvjezi();
      toast(`Zakazano: ${v?.ime ?? ""} dolazi ${fmtDatum(datum)}${vrijeme ? ` u ${vrijeme}` : ""}.`);
      onZatvori();
    } catch (e) {
      toast(String(e));
    }
  }

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 16,
        padding: "18px 20px",
        border: "1px solid var(--ivica-dugme)",
        borderRadius: 10,
        background: "var(--red-hover)",
      }}
    >
      <span style={{ fontSize: 16.5, fontWeight: 600 }}>Novi termin</span>
      {v ? (
        <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "12px 16px", border: "1px solid var(--ivica)", borderRadius: 10, background: "var(--kartica)" }}>
          <Tablica reg={v.registracija} velicina="srednjaVelika" />
          <span style={{ flex: 1, display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 16, fontWeight: 600 }}>{v.model}</span>
            <span style={{ fontSize: 14, color: "var(--prigusen)" }}>{v.ime} · {v.telefon}</span>
          </span>
          <button className="dugme-sekundarno" style={{ height: 38, fontSize: 14.5 }} onClick={() => setVozilo(null)}>Promijeni vozilo</button>
        </div>
      ) : (
        <BiracVozila vozila={vozila} nastavak="Odaberite datum termina." onIzbor={setVozilo} />
      )}
      <div style={{ display: "grid", gridTemplateColumns: "180px 130px minmax(0,1fr)", gap: 14 }}>
        <label className="labelaPolja">
          <span>Datum</span>
          <input
            ref={datumRef}
            type="date"
            className="polje"
            value={datum}
            min={isoDatum()}
            onChange={(e) => e.target.value && setDatum(e.target.value)}
            onClick={() => datumRef.current?.showPicker?.()}
            style={{ cursor: "pointer" }}
          />
        </label>
        <label className="labelaPolja">
          <span>Vrijeme</span>
          <input type="time" className="polje" value={vrijeme} onChange={(e) => setVrijeme(e.target.value)} />
        </label>
        <label className="labelaPolja">
          <span>Šta treba uraditi</span>
          <input className="polje" value={opis} placeholder="npr. zamjena ulja, kočnice, gume" onChange={(e) => setOpis(e.target.value)} />
        </label>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button className="dugme-primarno" onClick={zakazi}>Zakaži termin</button>
        <button className="dugme-sekundarno" onClick={onZatvori}>Odustani</button>
        <span style={{ fontSize: 14, color: "var(--labela)", marginLeft: 8 }}>Vrijeme nije obavezno.</span>
      </div>
    </div>
  );
}
