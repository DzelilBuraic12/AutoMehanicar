import { useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useToast } from "../app/Toast";
import { BiracVozila } from "../components/BiracVozila";
import { Ikona } from "../components/Ikona";
import { Tablica } from "../components/Tablica";
import { zakaziTermin } from "../data/komande";
import { otkaziTermin } from "../data/komande";
import { usePostavke } from "../data/postavke";
import { labelaPoziva, podsjetnici, pomjeriTermin, termini, vozilaZaIzbor, type Poziv, type Termin } from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { fmtDatum, fmtMjesecGodina, isoDatum, mnozina, MJESECI, zaDana } from "../lib/format";
import s from "./Lista.module.css";

// Termini: zakazani termini (ko kad dolazi) i podsjetnici (ko kad treba doći), po mjesecima.
// Na vrhu pregled narednih 12 mjeseci — koliko je koji mjesec popunjen. Propušteni termini su prvi.

const KOLONE = "90px minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr) 290px";

/** Podsjetnik koji ide u Termine: rok danas ili kasnije, nije zakazan, a klijent nije rekao „ne treba“. */
const ocekivan = (danas: string) => (p: Poziv) =>
  !!p.rokDatum && p.rokDatum >= danas && !p.terminDatum && p.rezultat !== "netreba" && p.rezultat !== "uradjeno";

type Unos =
  | { vrsta: "termin"; datum: string; kljuc: string; t: Termin }
  | { vrsta: "podsjetnik"; datum: string; kljuc: string; p: Poziv };

/** Januar–decembar izabrane godine: "2027-01" … "2027-12" */
const mjeseciGodine = (g: number) => Array.from({ length: 12 }, (_, i) => `${g}-${String(i + 1).padStart(2, "0")}`);

const brojeva = (n: number, jedan: string, dva: string, pet: string) => `${n} ${mnozina(n, jedan, dva, pet)}`;

export function Termini() {
  const [params, setParams] = useSearchParams();
  const { dana_prije } = usePostavke();
  const { podaci: lista = [] } = useUpit(() => termini());
  const { podaci: pods = [] } = useUpit(() => podsjetnici(dana_prije, new Date(), true), [dana_prije]);
  const danas = isoDatum();
  const noviOtvoren = params.has("novi");
  const izabran = params.get("mjesec");
  const tekucaGodina = Number(danas.slice(0, 4));
  const godina = Number(params.get("godina")) || (izabran ? Number(izabran.slice(0, 4)) : tekucaGodina);

  const propusteni = lista.filter((t) => t.status === "zakazan" && t.datum < danas);
  const unosi: Unos[] = [
    ...lista.filter((t) => t.datum >= danas).map((t): Unos => ({ vrsta: "termin", datum: t.datum, kljuc: `t${t.id}`, t })),
    ...pods.filter(ocekivan(danas)).map((p): Unos => ({ vrsta: "podsjetnik", datum: p.rokDatum!, kljuc: `p${p.id}`, p })),
  ].sort((a, b) => a.datum.localeCompare(b.datum) || (a.vrsta === b.vrsta ? 0 : a.vrsta === "termin" ? -1 : 1));

  const uMjesecu = (m: string) => unosi.filter((u) => u.datum.startsWith(m));
  const brojevi = (m: string) => {
    const u = uMjesecu(m);
    return { termina: u.filter((x) => x.vrsta === "termin").length, podsjetnika: u.filter((x) => x.vrsta === "podsjetnik").length };
  };
  // Godine za izbor: od tekuće do zadnje u kojoj ima termina ili podsjetnika (najmanje i sljedeća), bez rupa.
  const zadnjaGodina = Math.max(tekucaGodina + 1, godina, ...unosi.map((u) => Number(u.datum.slice(0, 4))));
  const godine = Array.from({ length: zadnjaGodina - tekucaGodina + 1 }, (_, i) => tekucaGodina + i);
  const mjeseciSaUnosima = [...new Set(unosi.map((u) => u.datum.slice(0, 7)))].filter((m) => m.startsWith(String(godina)));
  const prikazani = izabran ? [izabran] : mjeseciSaUnosima;
  const izaberi = (m: string | null) =>
    setParams(m ? { mjesec: m } : godina !== tekucaGodina ? { godina: String(godina) } : {}, { replace: true });
  const izaberiGodinu = (g: number) => setParams(g !== tekucaGodina ? { godina: String(g) } : {}, { replace: true });

  return (
    <div className={s.ekran}>
      <div className={s.zaglavlje}>
        <div className={s.naslovBlok}>
          <h1>Termini</h1>
          <span className={s.podnaslov}>
            Ko kad dolazi i ko kad treba doći (podsjetnici), po mjesecima. Upisan servis označi termin kao „Došao“.
          </span>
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

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ fontSize: 15, fontWeight: 600, color: "var(--prigusen)" }}>Godina</span>
        <div role="group" aria-label="Godina" style={{ display: "flex", gap: 3, padding: 3, border: "1px solid var(--ivica-input)", borderRadius: 9, background: "#fff" }}>
          {godine.map((g) => (
            <button
              key={g}
              aria-pressed={g === godina}
              onClick={() => izaberiGodinu(g)}
              style={{
                height: 34,
                padding: "0 16px",
                border: "none",
                borderRadius: 6,
                background: g === godina ? "var(--tekst)" : "transparent",
                color: g === godina ? "var(--sidebar)" : "var(--tekst-2)",
                fontSize: 15,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      <PregledMjeseci mjeseci={mjeseciGodine(godina)} trenutni={danas.slice(0, 7)} brojevi={brojevi} izabran={izabran} onIzbor={izaberi} />

      {propusteni.length === 0 && unosi.length === 0 && !noviOtvoren && (
        <div className={s.prazno} style={{ border: "1px solid var(--ivica)", borderRadius: 10 }}>
          Nema zakazanih termina ni podsjetnika. Kliknite „Novi termin“, ili na Pregledu „Nazvao sam“ → „Dolazi“.
        </div>
      )}

      {propusteni.length > 0 && !izabran && godina === tekucaGodina && (
        <Grupa naslov="Propušteni — nisu došli" boja="var(--crveno)" pod={brojeva(propusteni.length, "termin", "termina", "termina")}>
          {propusteni.map((t) => (
            <RedTermina key={t.id} t={t} danas={danas} saDatumom />
          ))}
        </Grupa>
      )}

      {izabran && (
        <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 15, color: "var(--tekst-2)" }}>
          <span>Prikazan je samo <b>{fmtMjesecGodina(izabran).toLowerCase()}</b>.</span>
          <button className="dugme-sekundarno" style={{ height: 34, fontSize: 14, padding: "0 12px" }} onClick={() => izaberi(null)}>
            Prikaži cijelu {godina}.
          </button>
        </div>
      )}

      {!izabran && prikazani.length === 0 && unosi.length > 0 && (
        <div className={s.prazno} style={{ border: "1px solid var(--ivica)", borderRadius: 10 }}>
          U {godina}. godini još nema zakazanih termina ni podsjetnika.
        </div>
      )}

      {prikazani.map((m) => {
        const b = brojevi(m);
        const u = uMjesecu(m);
        return (
          <Grupa
            key={m}
            naslov={fmtMjesecGodina(m)}
            boja={m === danas.slice(0, 7) ? "var(--bakar-hover)" : "var(--tekst)"}
            pod={`${brojeva(b.termina, "termin", "termina", "termina")} · ${brojeva(b.podsjetnika, "podsjetnik", "podsjetnika", "podsjetnika")}`}
          >
            {u.map((x) =>
              x.vrsta === "termin" ? (
                <RedTermina key={x.kljuc} t={x.t} danas={danas} saDatumom />
              ) : (
                <RedPodsjetnika key={x.kljuc} p={x.p} danas={danas} />
              ),
            )}
            {u.length === 0 && <div className={s.prazno}>U ovom mjesecu nema termina ni podsjetnika.</div>}
          </Grupa>
        );
      })}
    </div>
  );
}

function Grupa({ naslov, boja, pod, children }: { naslov: string; boja: string; pod: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <span style={{ display: "flex", alignItems: "baseline", gap: 10, fontSize: 16, fontWeight: 600, color: boja }}>
        {naslov}
        <span style={{ color: "var(--labela)", fontWeight: 500, fontSize: 14.5 }}>{pod}</span>
      </span>
      <div className={s.tabela}>{children}</div>
    </div>
  );
}

/** 12 mjeseci: koliko je koji popunjen (zakazani termini + podsjetnici). Klik = samo taj mjesec. */
function PregledMjeseci({
  mjeseci,
  trenutni,
  brojevi,
  izabran,
  onIzbor,
}: {
  mjeseci: string[];
  /** "2026-11" — mjeseci prije njega su prošli. */
  trenutni: string;
  brojevi: (m: string) => { termina: number; podsjetnika: number };
  izabran: string | null;
  onIzbor: (m: string | null) => void;
}) {
  const max = Math.max(1, ...mjeseci.map((m) => brojevi(m).termina + brojevi(m).podsjetnika));
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0,1fr))", gap: 10 }} aria-label="Popunjenost po mjesecima">
      {mjeseci.map((m) => {
        const b = brojevi(m);
        const ukupno = b.termina + b.podsjetnika;
        const aktivan = izabran === m;
        const proslo = m < trenutni;
        return (
          <button
            key={m}
            disabled={proslo}
            onClick={() => onIzbor(aktivan ? null : m)}
            aria-pressed={aktivan}
            aria-label={`${fmtMjesecGodina(m)}: ${b.termina} zakazano, ${b.podsjetnika} podsjetnika`}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              padding: "10px 12px 12px",
              border: `1px solid ${aktivan ? "var(--bakar)" : "var(--ivica)"}`,
              borderRadius: 10,
              background: aktivan ? "var(--bakar-bg)" : "var(--kartica)",
              textAlign: "left",
              cursor: proslo ? "default" : "pointer",
              color: "var(--tekst)",
              opacity: proslo ? 0.45 : 1,
            }}
          >
            <span style={{ fontSize: 13.5, fontWeight: 600, color: m === trenutni ? "var(--bakar-hover)" : "var(--prigusen)" }}>
              {MJESECI[Number(m.slice(5)) - 1]}
            </span>
            <span style={{ fontFamily: "var(--font-naslov)", fontSize: 26, lineHeight: 1, color: ukupno ? "var(--tekst)" : "var(--labela)" }}>
              {ukupno}
            </span>
            <span style={{ display: "flex", flexDirection: "column", gap: 1, fontSize: 12.5, color: "var(--labela)", minHeight: 32 }}>
              {ukupno ? (
                <>
                  <span><Tacka boja="var(--bakar)" /> {b.termina} zakazano</span>
                  <span><Tacka boja="var(--bakar-ivica)" /> {brojeva(b.podsjetnika, "podsjetnik", "podsjetnika", "podsjetnika")}</span>
                </>
              ) : proslo ? (
                "prošlo"
              ) : (
                "slobodno"
              )}
            </span>
            <span style={{ display: "flex", height: 6, borderRadius: 3, background: "var(--razdjelnik)", overflow: "hidden" }}>
              <span style={{ width: `${(b.termina / max) * 100}%`, background: "var(--bakar)" }} />
              <span style={{ width: `${(b.podsjetnika / max) * 100}%`, background: "var(--bakar-ivica)" }} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

const Tacka = ({ boja }: { boja: string }) => (
  <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: boja, marginRight: 2 }} />
);

/** Podsjetnik u Terminima: klijent treba doći oko tog dana. „Zakaži termin“ kad potvrdi. */
function RedPodsjetnika({ p, danas }: { p: Poziv; danas: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [zakazuje, setZakazuje] = useState(false);
  const [datum, setDatum] = useState(p.rokDatum && p.rokDatum >= danas ? p.rokDatum : danas);
  const [vrijeme, setVrijeme] = useState("");
  const malo = { height: 36, padding: "0 12px", fontSize: 14 } as const;

  async function zakazi() {
    if (datum < danas) return toast("Taj datum je prošao. Odaberite današnji ili kasniji.");
    try {
      await zakaziTermin({ vozilo_id: p.vozilo_id, datum, vrijeme: vrijeme || null, opis: p.razlog, podsjetnik_id: p.id, danas });
    } catch (e) {
      return toast(String(e));
    }
    osvjezi();
    toast(`Zakazano: ${p.ime} dolazi ${fmtDatum(datum)}${vrijeme ? ` u ${vrijeme}` : ""}.`);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", background: "var(--bakar-bg-2)" }} data-podsjetnik>
      <div style={{ display: "grid", gridTemplateColumns: KOLONE, gap: 18, alignItems: "center", minHeight: 58, padding: "9px 20px" }}>
        <span className={s.kolona}>
          <span style={{ fontFamily: "var(--font-naslov)", fontSize: 19, color: "var(--prigusen)" }}>
            {p.poKm ? "≈ " : ""}
            {fmtDatum(p.rokDatum!).slice(0, 6)}
          </span>
          <span className={s.sitno}>podsjetnik</span>
        </span>
        <span className={s.kolona}>
          <button
            onClick={() => navigate(`/klijent/${p.klijent_id}`)}
            style={{ alignSelf: "flex-start", border: "none", background: "transparent", padding: 0, fontSize: 16, fontWeight: 600, color: "var(--tekst)", cursor: "pointer", textAlign: "left" }}
          >
            {p.ime}
          </button>
          <span style={{ fontSize: 15, color: "var(--tekst-2)" }}>{p.telefon}</span>
        </span>
        <button
          onClick={() => navigate(`/vozilo/${p.vozilo_id}`)}
          style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 5, border: "none", background: "transparent", padding: 0, cursor: "pointer", textAlign: "left", color: "var(--tekst)", fontSize: 15, minWidth: 0 }}
        >
          <span>{p.model}</span>
          <Tablica reg={p.registracija} velicina="mala" />
        </button>
        <span className={s.kolona}>
          <span style={{ fontSize: 15, fontWeight: 500 }}>{p.razlog}</span>
          <span className={s.sitno}>
            {p.rezultat ? labelaPoziva(p.rezultat, p.datumPoziva, p.terminDatum) : p.poKm ? "po procjeni kilometraže" : "još nije zakazano"}
          </span>
        </span>
        <span style={{ display: "flex", justifyContent: "flex-end" }}>
          {!zakazuje && (
            <button className="dugme-sekundarno" style={malo} onClick={() => setZakazuje(true)}>
              Zakaži termin
            </button>
          )}
        </span>
      </div>
      {zakazuje && (
        <div className={s.uplataTraka}>
          <span style={{ fontSize: 14.5, color: "var(--prigusen)" }}>Kada dolazi?</span>
          <input type="date" className="polje" style={{ width: 170, height: 40 }} value={datum} min={danas} aria-label="Datum termina" onChange={(e) => e.target.value && setDatum(e.target.value)} />
          <input type="time" className="polje" style={{ width: 120, height: 40 }} value={vrijeme} aria-label="Vrijeme termina" onChange={(e) => setVrijeme(e.target.value)} />
          <button className="dugme-primarno" style={{ height: 40, fontSize: 14.5 }} onClick={zakazi}>Zakaži</button>
          <button className={s.odustani} onClick={() => setZakazuje(false)}>Odustani</button>
        </div>
      )}
    </div>
  );
}

export function RedTermina({
  t,
  danas,
  kompaktno,
  saDatumom,
}: {
  t: Termin;
  danas: string;
  kompaktno?: boolean;
  /** Prvi stupac: datum (i vrijeme ispod) — u Terminima po mjesecima. */
  saDatumom?: boolean;
}) {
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
        {saDatumom ? (
          <span className={s.kolona}>
            <span style={{ fontFamily: "var(--font-naslov)", fontSize: 19, fontWeight: 500, color: propusten ? "var(--crveno)" : "var(--tekst)" }}>
              {t.datum === danas ? "Danas" : t.datum === zaDana(1) ? "Sutra" : fmtDatum(t.datum).slice(0, 6)}
            </span>
            <span className={s.sitno}>{t.vrijeme ?? "bez vremena"}</span>
          </span>
        ) : (
          <span style={{ fontFamily: "var(--font-naslov)", fontSize: 21, fontWeight: 500, color: t.vrijeme ? "var(--tekst)" : "var(--labela)" }}>
            {t.vrijeme ?? (propusten ? fmtDatum(t.datum).slice(0, 6) : "—")}
          </span>
        )}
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
            <span style={{ fontSize: 14, color: "var(--prigusen)" }}>{[v.ime, v.telefon].filter(Boolean).join(" · ")}</span>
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
