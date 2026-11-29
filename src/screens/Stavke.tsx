import { Fragment, useState } from "react";
import { useToast } from "../app/Toast";
import { Ikona } from "../components/Ikona";
import { Tabovi } from "../components/Tabovi";
import { sacuvajCijene } from "../data/komande";
import { dodajStavku, obrisiStavku, sacuvajPodsjetnikStavke, sifarnik, type StavkaSifarnika } from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { fmtKm, mnozina, parseBroj, zaPolje } from "../lib/format";
import { normalizuj } from "../lib/search";
import s from "./Lista.module.css";

type Tab = "sve" | "rad" | "dio";
const KOLONE = "60px minmax(0,1fr) 130px 56px 120px 180px 130px";

const imaPodsjetnik = (x: StavkaSifarnika) => !!x.razlog && !!(x.interval_mj || x.interval_km);

function opisPodsjetnika(x: StavkaSifarnika): string {
  const km = x.interval_km ? `${fmtKm(x.interval_km)} km` : "";
  if (!x.interval_mj) return km ? `na ${km}` : "—";
  const vrijeme =
    x.interval_mj < 12 || x.interval_mj % 12 !== 0
      ? `za ${x.interval_mj} ${mnozina(x.interval_mj, "mjesec", "mjeseca", "mjeseci")}`
      : `za ${x.interval_mj / 12} ${mnozina(x.interval_mj / 12, "godinu", "godine", "godina")}`;
  return km ? `${vrijeme} ili ${km}` : vrijeme;
}

export function Stavke() {
  const toast = useToast();
  const { podaci: stavke = [] } = useUpit(sifarnik);
  const [tab, setTab] = useState<Tab>("sve");
  const [q, setQ] = useState("");
  /** Nesačuvane cijene: stavka_id → upisani tekst. Ne koriste se dok se ne sačuvaju. */
  const [nacrt, setNacrt] = useState<Record<number, string>>({});
  const [pitaBrisanje, setPitaBrisanje] = useState<number | null>(null);
  const [nova, setNova] = useState<{ naziv: string; jm: string; cijena: string; vrsta: "rad" | "dio"; mj: string; km: string } | null>(null);
  const [uredjujePodsjetnik, setUredjujePodsjetnik] = useState<number | null>(null);

  const brojIzmjena = Object.keys(nacrt).length;
  const qn = normalizuj(q.trim());
  const redovi = stavke
    .filter((x) => tab === "sve" || x.vrsta === tab)
    .filter((x) => !qn || normalizuj(x.naziv).includes(qn) || x.sifra.startsWith(qn));

  async function sacuvajNacrt() {
    if (!brojIzmjena) return;
    try {
      await sacuvajCijene(Object.entries(nacrt).map(([id, t]) => ({ stavka_id: Number(id), cijena: parseBroj(t) })));
      setNacrt({});
      osvjezi();
      toast(brojIzmjena === 1 ? "Cijena je sačuvana." : "Cijene su sačuvane.");
    } catch (e) {
      toast(String(e));
    }
  }

  async function sacuvajNovu() {
    if (!nova) return;
    if (!nova.naziv.trim()) return toast("Upišite naziv stavke.");
    const mj = Math.round(parseBroj(nova.mj));
    const km = Math.round(parseBroj(nova.km));
    await dodajStavku({
      naziv: nova.naziv,
      vrsta: nova.vrsta,
      jm: nova.jm,
      cijena: parseBroj(nova.cijena),
      podsjetnik: mj > 0 || km > 0 ? { razlog: nova.naziv, interval_mj: mj > 0 ? mj : null, interval_km: km > 0 ? km : null } : null,
    });
    osvjezi();
    toast(`Stavka „${nova.naziv.trim()}“ je dodana. Možete je odmah birati u Novom servisu.`);
    setNova(null);
  }

  async function obrisi(x: StavkaSifarnika) {
    await obrisiStavku(x.id);
    setPitaBrisanje(null);
    setNacrt(({ [x.id]: _, ...ostalo }) => ostalo);
    osvjezi();
    toast(`Stavka „${x.naziv}“ je obrisana.`);
  }

  return (
    <div className={s.ekran} style={{ gap: 20 }}>
      <div className={s.zaglavlje}>
        <div className={s.naslovBlok} style={{ minWidth: 0 }}>
          <h1>Stavke i cijene</h1>
          <span className={s.podnaslov} style={{ maxWidth: 560 }}>
            Usluge i dijelovi koje birate u Novom servisu. Promjena cijene važi za sve nove servise.
          </span>
        </div>
        <div className={s.alati}>
          <div className={s.pretraga} style={{ width: 280 }}>
            <Ikona ime="search" velicina={18} style={{ position: "absolute", left: 12, top: 12, color: "var(--labela)" }} />
            <input className="polje" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Naziv ili šifra" />
          </div>
          <button
            className={`dugme-primarno ${s.dugmeNovi}`}
            onClick={() => setNova(nova ? null : { naziv: "", jm: "usl.", cijena: "", vrsta: "rad", mj: "", km: "" })}
          >
            <Ikona ime="plus" velicina={18} />
            Nova stavka
          </button>
        </div>
      </div>

      {nova && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0,1fr) 100px 110px 130px 120px 120px auto",
            gap: 14,
            alignItems: "end",
            padding: "16px 18px",
            border: "1px solid var(--ivica-dugme)",
            borderRadius: 10,
            background: "var(--red-hover)",
          }}
        >
          <label className="labelaPolja">
            <span>Naziv</span>
            <input className="polje" autoFocus value={nova.naziv} placeholder="npr. Zamjena svjećica" onChange={(e) => setNova({ ...nova, naziv: e.target.value })} />
          </label>
          <label className="labelaPolja">
            <span>Jedinica mjere</span>
            <input className="polje" value={nova.jm} placeholder="kom, l, h, usl." onChange={(e) => setNova({ ...nova, jm: e.target.value })} />
          </label>
          <label className="labelaPolja">
            <span>Cijena KM</span>
            <input className="polje" value={nova.cijena} placeholder="0,00" onChange={(e) => setNova({ ...nova, cijena: e.target.value })} />
          </label>
          <div className="labelaPolja">
            <span>Vrsta</span>
            <div style={{ display: "flex", gap: 3, padding: 3, height: 42, border: "1px solid var(--ivica-input)", borderRadius: 8, background: "#fff" }}>
              {(["rad", "dio"] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setNova({ ...nova, vrsta: v, jm: v === "dio" ? "kom" : "usl." })}
                  style={{
                    flex: 1,
                    border: "none",
                    borderRadius: 6,
                    background: nova.vrsta === v ? "var(--tekst)" : "transparent",
                    color: nova.vrsta === v ? "var(--sidebar)" : "var(--tekst-2)",
                    fontSize: 14.5,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {v === "rad" ? "Rad" : "Dio"}
                </button>
              ))}
            </div>
          </div>
          <label className="labelaPolja">
            <span>Podsjeti za (mj.)</span>
            <input className="polje" value={nova.mj} placeholder="npr. 12" onChange={(e) => setNova({ ...nova, mj: e.target.value })} />
          </label>
          <label className="labelaPolja">
            <span>ili za (km)</span>
            <input className="polje" value={nova.km} placeholder="npr. 10.000" onChange={(e) => setNova({ ...nova, km: e.target.value })} />
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="dugme-primarno" style={{ padding: "0 16px" }} onClick={sacuvajNovu}>Sačuvaj</button>
            <button className="dugme-sekundarno" style={{ padding: "0 14px" }} onClick={() => setNova(null)}>Odustani</button>
          </div>
        </div>
      )}

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 14,
          padding: "12px 16px",
          border: `1px solid ${brojIzmjena ? "#E2CBB0" : "var(--ivica)"}`,
          borderRadius: 10,
          background: brojIzmjena ? "var(--bakar-bg)" : "var(--kartica)",
        }}
      >
        <span style={{ flex: 1, fontSize: 15, color: "var(--tekst-2)" }}>
          {brojIzmjena
            ? `Promijenili ste ${brojIzmjena} ${mnozina(brojIzmjena, "cijenu", "cijene", "cijena")}. Kliknite „Sačuvaj cijene“ da važe za nove servise.`
            : "Kliknite na cijenu da je promijenite, pa sačuvajte."}
        </span>
        {brojIzmjena > 0 && (
          <button className="dugme-sekundarno" onClick={() => setNacrt({})}>Poništi promjene</button>
        )}
        <button
          className="dugme-primarno"
          disabled={!brojIzmjena}
          onClick={sacuvajNacrt}
          style={{
            padding: "0 20px",
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            background: brojIzmjena ? undefined : "#C9BFAF",
            cursor: brojIzmjena ? "pointer" : "default",
          }}
        >
          <Ikona ime="check" velicina={17} />
          Sačuvaj cijene
        </button>
      </div>

      <Tabovi<Tab>
        tabovi={[
          { kljuc: "sve", labela: "Sve", broj: stavke.length },
          { kljuc: "rad", labela: "Usluge (rad)", broj: stavke.filter((x) => x.vrsta === "rad").length },
          { kljuc: "dio", labela: "Dijelovi i materijal", broj: stavke.filter((x) => x.vrsta === "dio").length },
        ]}
        aktivan={tab}
        onIzbor={setTab}
      />

      <div className={s.tabela}>
        <div className={s.th} style={{ gridTemplateColumns: KOLONE }}>
          <span>Šifra</span>
          <span>Naziv</span>
          <span>Vrsta</span>
          <span>JM</span>
          <span className={s.desno}>Cijena KM</span>
          <span>Podsjetnik za sljedeći put</span>
          <span />
        </div>
        {redovi.map((x) => {
          const izmijenjena = nacrt[x.id] !== undefined;
          return (
            <Fragment key={x.id}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: KOLONE,
                  gap: 18,
                  alignItems: "center",
                  minHeight: 52,
                  padding: "6px 20px",
                  background: "var(--kartica)",
                  fontSize: 15,
                }}
              >
                <span className="broj" style={{ color: "var(--labela)" }}>{x.sifra}</span>
                <span className={s.jako}>{x.naziv}</span>
                <span className={s.sporedno}>{x.vrsta === "dio" ? "Dio / materijal" : "Rad"}</span>
                <span className={s.sporedno}>{x.jm}</span>
                <input
                  aria-label={`Cijena za ${x.naziv}`}
                  value={nacrt[x.id] ?? zaPolje(x.cijena, 2)}
                  onChange={(e) => setNacrt({ ...nacrt, [x.id]: e.target.value })}
                  style={{
                    width: "100%",
                    height: 38,
                    border: `1.5px solid ${izmijenjena ? "var(--bakar)" : "#DDD4C5"}`,
                    borderRadius: 6,
                    background: izmijenjena ? "var(--bakar-bg)" : "#fff",
                    padding: "0 10px",
                    fontSize: 15,
                    textAlign: "right",
                    color: "var(--tekst)",
                  }}
                />
                <button
                  aria-label={`Podsjetnik za ${x.naziv}`}
                  title="Promijeni podsjetnik"
                  onClick={() => setUredjujePodsjetnik(uredjujePodsjetnik === x.id ? null : x.id)}
                  style={{
                    justifySelf: "start",
                    border: "none",
                    background: "transparent",
                    padding: "6px 0",
                    fontSize: 14,
                    textAlign: "left",
                    cursor: "pointer",
                    color: imaPodsjetnik(x) ? "var(--prigusen)" : "var(--placeholder)",
                    fontWeight: imaPodsjetnik(x) ? 400 : 500,
                    textDecoration: imaPodsjetnik(x) ? "underline dotted" : "none",
                    textUnderlineOffset: 4,
                  }}
                >
                  {imaPodsjetnik(x) ? opisPodsjetnika(x) : "+ Dodaj podsjetnik"}
                </button>
                <span style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                  {pitaBrisanje === x.id ? (
                    <>
                      <button className="dugme-primarno" style={{ height: 34, padding: "0 11px", fontSize: 14, background: "var(--crveno)" }} onClick={() => obrisi(x)}>
                        Obriši
                      </button>
                      <button className="dugme-sekundarno" style={{ height: 34, padding: "0 11px", fontSize: 14 }} onClick={() => setPitaBrisanje(null)}>
                        Ne
                      </button>
                    </>
                  ) : (
                    <button
                      title="Obriši stavku"
                      onClick={() => setPitaBrisanje(x.id)}
                      style={{
                        width: 34,
                        height: 34,
                        border: "none",
                        borderRadius: 6,
                        background: "transparent",
                        color: "#8C8374",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                      }}
                    >
                      <Ikona ime="trash" velicina={16} />
                    </button>
                  )}
                </span>
              </div>
              {uredjujePodsjetnik === x.id && <UrediPodsjetnik x={x} onZatvori={() => setUredjujePodsjetnik(null)} />}
            </Fragment>
          );
        })}
        {redovi.length === 0 && <div className={s.prazno}>{q ? `Nema stavke „${q}“.` : "Nema stavki."}</div>}
      </div>
    </div>
  );
}

/** Podsjetnik stavke: poslije servisa sa ovom stavkom knjiga ponudi podsjetnik za toliko mjeseci / km. */
function UrediPodsjetnik({ x, onZatvori }: { x: StavkaSifarnika; onZatvori: () => void }) {
  const toast = useToast();
  const [razlog, setRazlog] = useState(x.razlog ?? x.kratko ?? x.naziv);
  const [mj, setMj] = useState(x.interval_mj ? String(x.interval_mj) : "");
  const [km, setKm] = useState(x.interval_km ? fmtKm(x.interval_km) : "");
  const [greska, setGreska] = useState("");

  async function sacuvaj() {
    const m = Math.round(parseBroj(mj));
    const k = Math.round(parseBroj(km));
    if (!razlog.trim()) return setGreska("Upišite naziv podsjetnika.");
    if (m <= 0 && k <= 0) return setGreska("Upišite za koliko mjeseci ili kilometara da vas podsjeti.");
    try {
      await sacuvajPodsjetnikStavke(x.id, { razlog, interval_mj: m > 0 ? m : null, interval_km: k > 0 ? k : null });
    } catch (e) {
      return setGreska(String(e));
    }
    osvjezi();
    onZatvori();
    toast(`Podsjetnik za „${x.naziv}“ je sačuvan.`);
  }

  async function ukloni() {
    try {
      await sacuvajPodsjetnikStavke(x.id, null);
    } catch (e) {
      return setGreska(String(e));
    }
    osvjezi();
    onZatvori();
    toast(`Podsjetnik za „${x.naziv}“ je uklonjen.`);
  }

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: "14px 20px 16px",
        background: "var(--red-hover)",
        borderTop: "1px solid var(--razdjelnik)",
      }}
    >
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 150px 150px auto", gap: 14, alignItems: "end" }}>
        <label className="labelaPolja">
          <span>Naziv podsjetnika (vidi se u Obavijestima)</span>
          <input className="polje" autoFocus value={razlog} onChange={(e) => setRazlog(e.target.value)} placeholder="npr. Ulje + filteri" />
        </label>
        <label className="labelaPolja">
          <span>Za koliko mjeseci</span>
          <input className="polje" value={mj} onChange={(e) => setMj(e.target.value)} placeholder="npr. 12" />
        </label>
        <label className="labelaPolja">
          <span>ili kilometara</span>
          <input className="polje" value={km} onChange={(e) => setKm(e.target.value)} placeholder="npr. 10.000" />
        </label>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="dugme-primarno" style={{ padding: "0 16px" }} onClick={sacuvaj}>Sačuvaj podsjetnik</button>
          {imaPodsjetnik(x) && (
            <button className="dugme-sekundarno" style={{ padding: "0 14px", color: "var(--crveno)" }} onClick={ukloni}>
              Ukloni
            </button>
          )}
          <button className="dugme-sekundarno" style={{ padding: "0 14px" }} onClick={onZatvori}>Odustani</button>
        </div>
      </div>
      {greska && <span className="greska-tekst">{greska}</span>}
      <span style={{ fontSize: 13.5, color: "var(--labela)" }}>
        Kad upišete servis sa ovom stavkom, knjiga ponudi podsjetnik. Tačan datum možete promijeniti u Novom servisu.
      </span>
    </div>
  );
}
