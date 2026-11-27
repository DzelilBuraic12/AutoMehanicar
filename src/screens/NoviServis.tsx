import { useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useToast } from "../app/Toast";
import { FormaKlijent, prefillIzPretrage, type PocetneVrijednosti } from "../components/FormaKlijent";
import { Ikona } from "../components/Ikona";
import { Tablica } from "../components/Tablica";
import { sacuvajServis, type NacinPlacanja } from "../data/komande";
import { sifarnik, vozilaZaIzbor, type StavkaSifarnika } from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { dodajMjesece, fmtDatum, fmtKM, fmtKm, isoDatum, parseBroj, zaPolje } from "../lib/format";
import { normalizuj, odgovaraVozilu } from "../lib/search";
import s from "./NoviServis.module.css";

type StavkaUnos = {
  uid: string;
  stavka_id: number | null;
  opis: string;
  vrsta: "rad" | "dio";
  jm: string;
  kol: string;
  cijena: string;
};

const NACINI: [NacinPlacanja, string][] = [
  ["gotovina", "Gotovina"],
  ["ziralno", "Žiralno"],
  ["djelimicno", "Djelimično"],
  ["kasnije", "Plaća kasnije"],
];

let brojac = 0;
const noviUid = () => `u${++brojac}`;

export function NoviServis() {
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();

  const { podaci: vozila = [] } = useUpit(vozilaZaIzbor);
  const { podaci: sif = [] } = useUpit(sifarnik);

  const [datum, setDatum] = useState(isoDatum());
  const [voziloId, setVoziloId] = useState<number | null>(() => Number(params.get("vozilo")) || null);
  const [pickQ, setPickQ] = useState(params.get("q") ?? "");
  const [noviKlijent, setNoviKlijent] = useState<PocetneVrijednosti | null>(null);

  const [stavke, setStavke] = useState<StavkaUnos[]>([]);
  const [sifQ, setSifQ] = useState("");
  const [sifOtvoren, setSifOtvoren] = useState(false);

  const [km, setKm] = useState("");
  const [nacin, setNacin] = useState<NacinPlacanja>("gotovina");
  const [placenoSada, setPlacenoSada] = useState("");
  const [podsjetnikIskljucen, setPodsjetnikIskljucen] = useState<Set<string>>(new Set());
  const [napraviFakturu, setNapraviFakturu] = useState(true);
  const [snima, setSnima] = useState(false);
  const datumRef = useRef<HTMLInputElement>(null);

  const vozilo = vozila.find((v) => v.id === voziloId) ?? null;
  const pronadjena = vozila.filter((v) => odgovaraVozilu(v, pickQ)).slice(0, 6);

  // ── Stavke ──
  function dodajIzSifarnika(x: StavkaSifarnika) {
    setStavke((st) => {
      const postoji = st.find((i) => i.stavka_id === x.id);
      if (postoji) {
        return st.map((i) => (i === postoji ? { ...i, kol: zaPolje(parseBroj(i.kol) + 1) } : i));
      }
      return [
        ...st,
        {
          uid: noviUid(),
          stavka_id: x.id,
          opis: x.naziv,
          vrsta: x.vrsta,
          jm: x.jm,
          kol: zaPolje(x.zadana_kolicina),
          cijena: zaPolje(x.cijena, 2),
        },
      ];
    });
    setSifQ("");
  }

  function dodajSlobodnu() {
    const t = sifQ.trim();
    if (!t) return;
    setStavke((st) => [
      ...st,
      { uid: noviUid(), stavka_id: null, opis: t.charAt(0).toUpperCase() + t.slice(1), vrsta: "rad", jm: "usl.", kol: "1", cijena: "0,00" },
    ]);
    setSifQ("");
  }

  const izmijeni = (uid: string, p: Partial<StavkaUnos>) =>
    setStavke((st) => st.map((i) => (i.uid === uid ? { ...i, ...p } : i)));

  const sifUpit = normalizuj(sifQ.trim());
  const sifRezultati = sifUpit
    ? sif.filter((x) => normalizuj(x.naziv).includes(sifUpit) || x.sifra.startsWith(sifUpit)).slice(0, 6)
    : [];
  const brzePilule = sif.filter((x) => x.cesta > 0).sort((a, b) => a.cesta - b.cesta);

  // ── Iznosi ──
  const { rad, dio } = stavke.reduce(
    (a, i) => {
      const iznos = parseBroj(i.kol) * parseBroj(i.cijena);
      if (i.vrsta === "dio") a.dio += iznos;
      else a.rad += iznos;
      return a;
    },
    { rad: 0, dio: 0 },
  );
  const ukupno = Math.round((rad + dio) * 100) / 100;
  const placeno = Math.min(parseBroj(placenoSada), ukupno);
  const ostatak = nacin === "kasnije" ? ukupno : nacin === "djelimicno" ? Math.max(0, ukupno - placeno) : 0;
  const ostajeDug = !!vozilo && ostatak > 0.005;

  // ── Podsjetnici iz stavki koje imaju interval ──
  const kmSada = parseBroj(km) || vozilo?.km || 0;
  const podsjetnici = useMemo(() => {
    const out: { razlog: string; rok_datum: string | null; rok_km: number | null }[] = [];
    for (const i of stavke) {
      const x = i.stavka_id ? sif.find((q) => q.id === i.stavka_id) : undefined;
      if (!x?.razlog || (!x.interval_mj && !x.interval_km) || out.some((r) => r.razlog === x.razlog)) continue;
      out.push({
        razlog: x.razlog,
        rok_datum: x.interval_mj ? dodajMjesece(datum, x.interval_mj) : null,
        rok_km: x.interval_km && kmSada ? kmSada + x.interval_km : null,
      });
    }
    return out;
  }, [stavke, sif, datum, kmSada]);

  // ── Snimanje ──
  async function sacuvaj() {
    if (!vozilo) return toast("Prvo odaberite vozilo.");
    if (stavke.length === 0) return toast("Dodajte barem jednu stavku.");
    const radovi = stavke.filter((i) => i.vrsta === "rad").map((i) => i.opis);
    const dijelovi = stavke.filter((i) => i.vrsta === "dio").map((i) => i.opis);
    setSnima(true);
    try {
      const r = await sacuvajServis({
        vozilo_id: vozilo.id,
        datum,
        km: parseBroj(km) || null,
        opis: (radovi.length ? radovi : dijelovi).slice(0, 2).join(", "),
        nacin,
        placeno_sada: nacin === "djelimicno" ? placeno : 0,
        stavke: stavke.map((i) => ({
          stavka_id: i.stavka_id,
          opis: i.opis,
          vrsta: i.vrsta,
          kolicina: parseBroj(i.kol),
          jm: i.jm,
          cijena: parseBroj(i.cijena),
        })),
        podsjetnici: podsjetnici.filter((p) => !podsjetnikIskljucen.has(p.razlog)),
        razlozi: podsjetnici.map((p) => p.razlog),
        napravi_fakturu: napraviFakturu,
      });
      osvjezi();
      if (r.faktura_id) {
        toast(`Upisano u knjigu. Faktura ${r.broj_fakture} je spremna za štampu.`);
        navigate(`/faktura/${r.faktura_id}`, {
          state: { nazad: { labela: "Nazad na vozilo", put: `/vozilo/${vozilo.id}` } },
        });
      } else {
        toast("Servis je upisan u servisnu knjigu." + (r.ostaje_dug ? " Dug je upisan kod klijenta." : ""));
        navigate(`/vozilo/${vozilo.id}`);
      }
    } catch (e) {
      toast(String(e));
    } finally {
      setSnima(false);
    }
  }

  return (
    <div className={s.ekran}>
      <div className={s.zaglavlje}>
        <h1>Novi servis</h1>
        <label className={s.datumLabela}>
          Datum
          <input
            ref={datumRef}
            type="date"
            className="polje"
            value={datum}
            onChange={(e) => e.target.value && setDatum(e.target.value)}
            onClick={() => datumRef.current?.showPicker?.()}
          />
        </label>
      </div>

      {/* ── 1. Vozilo ── */}
      <section className={s.korak}>
        <Korak broj={1} naslov="Vozilo" />
        {vozilo ? (
          <div className={s.izabrano}>
            <Tablica reg={vozilo.registracija} velicina="srednjaVelika" />
            <div className={s.izabranoTekst}>
              <span className={s.izabranoModel}>{vozilo.model}</span>
              <span className={s.izabranoSub}>
                {vozilo.ime} · {vozilo.telefon} ·{" "}
                {vozilo.zadnji_datum ? `zadnji servis ${fmtDatum(vozilo.zadnji_datum)}` : "prvi put kod nas"}
              </span>
            </div>
            <button className={`dugme-sekundarno ${s.malodugme}`} onClick={() => setVoziloId(null)}>
              Promijeni vozilo
            </button>
          </div>
        ) : (
          <div className={s.birac}>
            <div className={s.biracVrh}>
              <span className={s.biracPitanje}>Koje vozilo?</span>
              <div className={s.pretraga}>
                <Ikona ime="search" velicina={18} style={{ position: "absolute", left: 12, top: 12, color: "var(--labela)" }} />
                <input
                  className="polje"
                  autoFocus
                  value={pickQ}
                  onChange={(e) => setPickQ(e.target.value)}
                  placeholder="Upišite registraciju, marku ili ime vlasnika"
                />
              </div>
            </div>
            <div className={s.rezultati}>
              {pronadjena.map((v) => (
                <button key={v.id} className={s.rezultat} onClick={() => { setVoziloId(v.id); setPickQ(""); }}>
                  <Tablica reg={v.registracija} />
                  <span className={s.rezultatModel}>{v.model}</span>
                  <span className={s.rezultatIme}>{v.ime}</span>
                </button>
              ))}
              {pronadjena.length === 0 && (
                <div className={s.nemaRezultata}>
                  Nema „{pickQ}“ u knjizi. Ako je novi klijent, upišite ga ispod.
                </div>
              )}
              {noviKlijent ? (
                <FormaKlijent
                  voziloObavezno
                  pocetno={noviKlijent}
                  onOdustani={() => setNoviKlijent(null)}
                  onSacuvano={(r) => {
                    osvjezi();
                    setVoziloId(r.vozilo_id);
                    setNoviKlijent(null);
                    setPickQ("");
                    toast(`${r.ime} i ${r.registracija} su upisani u knjigu. Nastavite sa servisom.`);
                  }}
                />
              ) : (
                <button className={s.noviKlijent} onClick={() => setNoviKlijent(prefillIzPretrage(pickQ))}>
                  <Ikona ime="plus" velicina={18} />
                  Novi klijent<span className={s.noviKlijentPod}>— upišite ime, telefon i vozilo</span>
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* ── 2. Šta je urađeno ── */}
      <section className={s.korak}>
        <Korak broj={2} naslov="Šta je urađeno" />
        <span className={s.uputa}>
          Kliknite šta ste uradili ili potražite po nazivu. Cijena se upiše sama, a možete je promijeniti.
        </span>
        <div className={s.pilule}>
          {brzePilule.map((x) => (
            <button key={x.id} className={s.pilula} onClick={() => dodajIzSifarnika(x)}>
              + {x.kratko ?? x.naziv}
            </button>
          ))}
        </div>
        <div className={s.sifPretraga}>
          <Ikona ime="plus" velicina={18} style={{ position: "absolute", left: 12, top: 12, color: "var(--labela)" }} />
          <input
            className="polje"
            value={sifQ}
            onChange={(e) => { setSifQ(e.target.value); setSifOtvoren(true); }}
            onFocus={() => setSifOtvoren(true)}
            onBlur={() => setSifOtvoren(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (sifRezultati[0]) dodajIzSifarnika(sifRezultati[0]);
                else dodajSlobodnu();
              }
              if (e.key === "Escape") setSifQ("");
            }}
            placeholder="Nešto drugo? Kucajte naziv ili šifru"
          />
          {sifOtvoren && sifUpit && (
            <div className={s.dropdown}>
              {sifRezultati.map((x) => (
                <button key={x.id} className={s.dropdownRed} onMouseDown={() => dodajIzSifarnika(x)}>
                  <span className={s.dropdownSifra}>{x.sifra}</span>
                  <span style={{ flex: 1 }}>{x.naziv}</span>
                  <span className={s.dropdownCijena}>{fmtKM(x.cijena)} / {x.jm}</span>
                </button>
              ))}
              <button className={`${s.dropdownRed} ${s.dropdownSlobodna}`} onMouseDown={dodajSlobodnu}>
                <span className={s.dropdownSifra} />
                Dodaj „{sifQ.trim()}“ kao novu stavku
              </button>
            </div>
          )}
        </div>

        {stavke.length > 0 && (
          <div className={s.stavke}>
            {stavke.map((i) => (
              <div key={i.uid} className={s.stavka}>
                <span className={s.stavkaOpis}>
                  <span className={s.stavkaNaziv}>{i.opis}</span>
                  <span className={s.stavkaVrsta}>{i.vrsta === "dio" ? "dio / materijal" : "rad"}</span>
                </span>
                <span className="saSufiksom">
                  <input
                    className={s.stavkaPolje}
                    style={{ padding: "0 44px 0 8px" }}
                    value={i.kol}
                    onChange={(e) => izmijeni(i.uid, { kol: e.target.value })}
                    aria-label="Količina"
                  />
                  <span className={s.stavkaSufiks}>{i.jm}</span>
                </span>
                <span className="saSufiksom">
                  <input
                    className={s.stavkaPolje}
                    style={{ padding: "0 38px 0 8px" }}
                    value={i.cijena}
                    onChange={(e) => izmijeni(i.uid, { cijena: e.target.value })}
                    aria-label="Cijena"
                  />
                  <span className={s.stavkaSufiks}>KM</span>
                </span>
                <span className={s.stavkaIznos}>{fmtKM(parseBroj(i.kol) * parseBroj(i.cijena))}</span>
                <button
                  className={s.ukloni}
                  title="Ukloni"
                  onClick={() => setStavke((st) => st.filter((x) => x.uid !== i.uid))}
                >
                  <Ikona ime="x" velicina={16} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── 3. Kilometraža i plaćanje ── */}
      <section className={s.korak}>
        <Korak broj={3} naslov="Kilometraža i plaćanje" />
        <div className={s.kmPlacanje}>
          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span className="saSufiksom">
              <input
                className={`polje ${s.kmPolje}`}
                value={km}
                onChange={(e) => setKm(e.target.value)}
                placeholder="Kilometraža"
              />
              <span className="sufiks">km</span>
            </span>
            {vozilo?.km ? <span className={s.kmHint}>zadnje {fmtKm(vozilo.km)}</span> : null}
          </label>
          <div className={s.segment}>
            {NACINI.map(([k, l]) => (
              <button
                key={k}
                className={`${s.segmentDugme} ${nacin === k ? s.aktivno : ""}`}
                onClick={() => setNacin(k)}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        {nacin === "djelimicno" && (
          <div className={s.djelimicno}>
            <span className={s.djelimicnoPitanje}>Koliko je platio sada?</span>
            <span className="saSufiksom" style={{ width: 160 }}>
              <input
                className={`polje ${s.djelimicnoPolje}`}
                value={placenoSada}
                onChange={(e) => setPlacenoSada(e.target.value)}
                placeholder="0,00"
              />
              <span className="sufiks">KM</span>
            </span>
            <span className={s.djelimicnoOd}>od {fmtKM(ukupno)} KM</span>
          </div>
        )}
        {ostajeDug && vozilo && (
          <div className={s.dug}>
            <Ikona ime="alert" velicina={18} style={{ color: "var(--crveno)" }} />
            <span>
              Ostaje dug: <b>{vozilo.ime} · {fmtKM(ostatak)} KM</b>. Vidite ga u Servisi i fakture → Ko nije platio.
            </span>
          </div>
        )}
      </section>

      {podsjetnici.length > 0 && (
        <div className={s.podsjetnici}>
          <span className={s.podsjetniciNaslov}>Podsjeti me za sljedeći put:</span>
          {podsjetnici.map((p) => {
            const ukljucen = !podsjetnikIskljucen.has(p.razlog);
            return (
              <button
                key={p.razlog}
                className={`${s.podsjetnik} ${ukljucen ? s.ukljucen : ""}`}
                onClick={() =>
                  setPodsjetnikIskljucen((set) => {
                    const n = new Set(set);
                    if (ukljucen) n.add(p.razlog);
                    else n.delete(p.razlog);
                    return n;
                  })
                }
              >
                <Ikona ime="check" velicina={15} style={{ opacity: ukljucen ? 1 : 0 }} />
                {p.razlog} · {p.rok_datum ? fmtDatum(p.rok_datum) : `na ${fmtKm(p.rok_km ?? 0)} km`}
              </button>
            );
          })}
        </div>
      )}
      <div style={{ height: 64 }} />

      {/* ── Donja traka ── */}
      <div className={s.traka}>
        <div className={s.ukupno}>
          <span className={s.ukupnoRed}>
            <span className={s.ukupnoLabela}>Ukupno</span>
            <span className={s.ukupnoIznos}>
              {fmtKM(ukupno)} <span className={s.ukupnoKM}>KM</span>
            </span>
          </span>
          <span className={s.ukupnoPod}>rad {fmtKM(rad)} · dijelovi {fmtKM(dio)}</span>
        </div>
        <div className={s.razmak} />
        <button className={s.kvacica} onClick={() => setNapraviFakturu(!napraviFakturu)} aria-pressed={napraviFakturu}>
          <span className={`${s.kvadrat} ${napraviFakturu ? s.ukljucen : ""}`}>
            {napraviFakturu && <Ikona ime="check" velicina={14} />}
          </span>
          Napravi i fakturu
        </button>
        <button className={`dugme-primarno ${s.sacuvaj}`} onClick={sacuvaj} disabled={snima}>
          Sačuvaj servis
        </button>
      </div>
    </div>
  );
}

function Korak({ broj, naslov }: { broj: number; naslov: string }) {
  return (
    <span className={s.korakNaslov}>
      <span className={s.korakBroj}>{broj}</span>
      {naslov}
    </span>
  );
}
