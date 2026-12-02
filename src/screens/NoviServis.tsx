import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useToast } from "../app/Toast";
import { BiracVozila } from "../components/BiracVozila";
import { Ikona } from "../components/Ikona";
import { Tablica } from "../components/Tablica";
import { sacuvajServis, type NacinPlacanja } from "../data/komande";
import { ucitajPostavke } from "../data/postavke";
import { sifarnik, vozilaZaIzbor, type StavkaSifarnika } from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { dodajDane, dodajMjesece, fmtDatum, fmtKM, fmtKm, isoDatum, parseBroj, zaPolje } from "../lib/format";
import { normalizuj } from "../lib/search";
import { JEDINICE, vrstaJedinice } from "../lib/jedinice";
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

type VlastitiPodsjetnik = { uid: string; razlog: string; rok_datum: string };

/** Brzi izbor roka podsjetnika (u mjesecima od datuma servisa). */
const BRZI_ROKOVI: [number, string][] = [
  [1, "1 mj"],
  [3, "3 mj"],
  [6, "6 mj"],
  [12, "1 god"],
];

/** Razlika od zadnje kilometraže preko koje tražimo potvrdu (vjerovatno cifra viška). */
const SUMNJIV_SKOK_KM = 100_000;

/** Cijena cijele stavke iz cjenovnika: cijena × zadana količina (npr. 4,5 l × 14 KM). */
const cijenaStavke = (x: StavkaSifarnika) => Math.round(x.cijena * (x.zadana_kolicina || 1) * 100) / 100;

/** Fokus i oznaka polja stavke (npr. cijena nove ručne stavke ili polje sa greškom). */
function fokusirajPolje(id: string) {
  const el = document.getElementById(id);
  el?.focus();
  if (el instanceof HTMLInputElement) el.select(); // padajući izbor (jedinica) nema .select()
}

export function NoviServis() {
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();

  const { podaci: vozila = [] } = useUpit(vozilaZaIzbor);
  const { podaci: sif = [] } = useUpit(sifarnik);

  const [datum, setDatum] = useState(isoDatum());
  const [voziloId, setVoziloId] = useState<number | null>(() => Number(params.get("vozilo")) || null);

  const [stavke, setStavke] = useState<StavkaUnos[]>([]);
  const [sifQ, setSifQ] = useState("");
  const [sifOtvoren, setSifOtvoren] = useState(false);

  const [km, setKm] = useState("");
  /** Kilometraža koju je korisnik potvrdio iako izgleda pogrešno. */
  const [kmPotvrdjen, setKmPotvrdjen] = useState<string | null>(null);
  /** Id polja koje treba dobiti fokus poslije crtanja (cijena nove stavke, „Zbog čega?“ novog podsjetnika). */
  const [fokusPolja, setFokusPolja] = useState<string | null>(null);
  const [nacin, setNacin] = useState<NacinPlacanja>("gotovina");
  const [placenoSada, setPlacenoSada] = useState("");
  const [podsjetnikIskljucen, setPodsjetnikIskljucen] = useState<Set<string>>(new Set());
  /** Datum koji je korisnik sam izabrao za podsjetnik iz stavke: razlog → datum. */
  const [rokIzmjena, setRokIzmjena] = useState<Record<string, string>>({});
  /** Podsjetnici koje je korisnik sam dodao („klijent treba doći zbog …“). */
  const [vlastiti, setVlastiti] = useState<VlastitiPodsjetnik[]>([]);
  const [napraviFakturu, setNapraviFakturu] = useState(true);
  /** Napomena ispod iznosa na fakturi (npr. garancija). */
  const [napomena, setNapomena] = useState("");
  const danas = isoDatum();
  const [snima, setSnima] = useState(false);
  const datumRef = useRef<HTMLInputElement>(null);

  const vozilo = vozila.find((v) => v.id === voziloId) ?? null;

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
          // Cijena je za cijelu stavku: iz cjenovnika za zadanu količinu (npr. 4,5 l ulja).
          cijena: zaPolje(cijenaStavke(x), 2),
        },
      ];
    });
    setSifQ("");
  }

  function dodajSlobodnu() {
    const t = sifQ.trim();
    if (!t) return;
    const uid = noviUid();
    setStavke((st) => [
      ...st,
      // Jedinica (pa i rad/dio) se mora izabrati — ne podrazumijeva se rad.
      { uid, stavka_id: null, opis: t.charAt(0).toUpperCase() + t.slice(1), vrsta: "rad", jm: "", kol: "1", cijena: "" },
    ]);
    setSifQ("");
    setFokusPolja(`jm-${uid}`);
  }

  // Nova ručna stavka → polje za cijenu; novi podsjetnik → „Zbog čega?“.
  useEffect(() => {
    if (fokusPolja) fokusirajPolje(fokusPolja);
  }, [fokusPolja]);

  /** Cijena iz cjenovnika ako je korisnik za ovaj servis upisao drugu (cjenovnik se ne mijenja). */
  const cijenaIzCjenovnika = (i: StavkaUnos): number | null => {
    const x = i.stavka_id ? sif.find((q) => q.id === i.stavka_id) : undefined;
    return x && i.cijena.trim() && Math.abs(parseBroj(i.cijena) - cijenaStavke(x)) > 0.005 ? cijenaStavke(x) : null;
  };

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
      const iznos = parseBroj(i.cijena); // količina ne množi cijenu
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

  // ── Kilometraža: manja od zadnje ili ogroman skok = vjerovatno greška u kucanju ──
  const kmUnos = parseBroj(km);
  const zadnjiKm = vozilo?.km ?? 0;
  const kmSumnja =
    kmUnos > 0 && zadnjiKm > 0
      ? kmUnos < zadnjiKm
        ? `Kilometraža ${fmtKm(kmUnos)} je manja od zadnje upisane (${fmtKm(zadnjiKm)} km).`
        : kmUnos - zadnjiKm > SUMNJIV_SKOK_KM
          ? `Kilometraža ${fmtKm(kmUnos)} je za ${fmtKm(kmUnos - zadnjiKm)} km veća od zadnje upisane (${fmtKm(zadnjiKm)} km).`
          : null
      : null;
  const kmTrebaPotvrdu = !!kmSumnja && kmPotvrdjen !== km;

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

  const vlastitiPopunjeni = vlastiti.filter((v) => v.razlog.trim() || v.rok_datum);
  const podsjetniciZaSnimanje = [
    ...podsjetnici
      .filter((p) => !podsjetnikIskljucen.has(p.razlog))
      .map((p) => ({ ...p, rok_datum: rokIzmjena[p.razlog] ?? p.rok_datum })),
    ...vlastitiPopunjeni.map((v) => ({ razlog: v.razlog.trim(), rok_datum: v.rok_datum, rok_km: null })),
  ];

  // ── Snimanje ──
  // Žiralno se plaća na račun po fakturi — bez fakture se ne bi znalo šta je plaćeno.
  const fakturaObavezna = nacin === "ziralno";
  const saFakturom = napraviFakturu || fakturaObavezna;

  async function sacuvaj() {
    if (!vozilo) return toast("Prvo odaberite vozilo.");
    if (datum > isoDatum()) return toast("Datum servisa ne može biti u budućnosti.");
    if (stavke.length === 0) return toast("Dodajte barem jednu stavku.");
    for (const i of stavke) {
      if (!(parseBroj(i.kol) > 0)) {
        fokusirajPolje(`kol-${i.uid}`);
        return toast(`Količina za „${i.opis}“ mora biti veća od nule.`);
      }
      if (!i.jm) {
        fokusirajPolje(`jm-${i.uid}`);
        return toast(`Za „${i.opis}“ odaberite da li je rad (usluga, sat) ili dio (kom, l, set, par).`);
      }
      if (!(parseBroj(i.cijena) > 0)) {
        fokusirajPolje(`cijena-${i.uid}`);
        return toast(`Upišite cijenu za „${i.opis}“ ili uklonite stavku.`);
      }
    }
    for (const v of vlastitiPopunjeni) {
      if (!v.razlog.trim()) {
        fokusirajPolje(`razlog-${v.uid}`);
        return toast("Upišite zbog čega je podsjetnik ili ga uklonite.");
      }
      if (!v.rok_datum) return toast(`Odaberite datum za podsjetnik „${v.razlog.trim()}“.`);
    }
    const prerano = podsjetniciZaSnimanje.find((p) => p.rok_datum && p.rok_datum <= datum);
    if (prerano) return toast(`Datum podsjetnika „${prerano.razlog}“ mora biti poslije datuma servisa.`);
    if (kmTrebaPotvrdu) {
      fokusirajPolje("km-polje");
      return toast("Provjerite kilometražu, pa kliknite „Tačno je“.");
    }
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
        podsjetnici: podsjetniciZaSnimanje,
        razlozi: podsjetnici.map((p) => p.razlog),
        napravi_fakturu: saFakturom,
        danas: isoDatum(),
        firma: JSON.stringify((await ucitajPostavke()).firma),
        napomena: saFakturom ? napomena.trim() || null : null,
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
        <div className={s.datumBlok}>
          <label className={s.datumLabela}>
            Datum
            <input
              ref={datumRef}
              type="date"
              className="polje"
              value={datum}
              max={danas}
              onChange={(e) => e.target.value && setDatum(e.target.value)}
              onClick={() => datumRef.current?.showPicker?.()}
            />
          </label>
          {datum < danas && saFakturom && (
            <span className={s.datumNapomena}>Servis je od {fmtDatum(datum)} — faktura dobija današnji datum.</span>
          )}
        </div>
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
                {[vozilo.ime, vozilo.telefon].filter(Boolean).join(" · ")} ·{" "}
                {vozilo.zadnji_datum ? `zadnji servis ${fmtDatum(vozilo.zadnji_datum)}` : "prvi put kod nas"}
              </span>
            </div>
            <button className={`dugme-sekundarno ${s.malodugme}`} onClick={() => setVoziloId(null)}>
              Promijeni vozilo
            </button>
          </div>
        ) : (
          <BiracVozila
            vozila={vozila}
            pocetniUpit={params.get("q") ?? ""}
            nastavak="Nastavite sa servisom."
            onIzbor={setVoziloId}
          />
        )}
      </section>

      {/* ── 2. Šta je urađeno ── */}
      <section className={s.korak}>
        <Korak broj={2} naslov="Šta je urađeno" />
        <span className={s.uputa}>
          Kliknite šta ste uradili ili potražite po nazivu. Cijena je za cijelu stavku — kad promijenite
          količinu, upišite i cijenu (ne množi se). Nova stavka koju upišete ostaje u cjenovniku za sljedeći put.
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
                  <span className={s.stavkaVrsta} style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <select
                      id={`jm-${i.uid}`}
                      aria-label={`Jedinica za ${i.opis}`}
                      value={i.jm}
                      onChange={(e) => izmijeni(i.uid, { jm: e.target.value, vrsta: vrstaJedinice(e.target.value) ?? i.vrsta })}
                      style={{
                        height: 26,
                        padding: "0 6px",
                        borderRadius: 5,
                        fontSize: 12.5,
                        border: `1px solid ${i.jm ? "var(--ivica-input)" : "var(--crveno)"}`,
                        background: i.jm ? "#fff" : "var(--crveno-bg)",
                        color: "var(--tekst-2)",
                      }}
                    >
                      {!i.jm && <option value="">Odaberite: rad ili dio…</option>}
                      <optgroup label="Rad">
                        {JEDINICE.filter((j) => j.vrsta === "rad").map((j) => (
                          <option key={j.jm} value={j.jm}>rad · {j.labela}</option>
                        ))}
                      </optgroup>
                      <optgroup label="Dio / materijal">
                        {JEDINICE.filter((j) => j.vrsta === "dio").map((j) => (
                          <option key={j.jm} value={j.jm}>dio · {j.labela}</option>
                        ))}
                      </optgroup>
                      {i.jm && !vrstaJedinice(i.jm) && (
                        <option value={i.jm}>{i.vrsta === "dio" ? "dio" : "rad"} · {i.jm}</option>
                      )}
                    </select>
                    {cijenaIzCjenovnika(i) != null && (
                      <span className={s.stavkaDrugaCijena}>
                        {" "}· samo za ovaj servis (cjenovnik {fmtKM(cijenaIzCjenovnika(i)!)})
                      </span>
                    )}
                  </span>
                </span>
                <span className="saSufiksom">
                  <input
                    className={s.stavkaPolje}
                    style={{ padding: "0 44px 0 8px" }}
                    value={i.kol}
                    onChange={(e) => izmijeni(i.uid, { kol: e.target.value })}
                    id={`kol-${i.uid}`}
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
                    id={`cijena-${i.uid}`}
                    aria-label="Cijena"
                    title="Cijena za cijelu stavku (ne množi se količinom)"
                  />
                  <span className={s.stavkaSufiks}>KM</span>
                </span>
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
                id="km-polje"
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
        {kmTrebaPotvrdu && (
          <div className={s.dug}>
            <Ikona ime="alert" velicina={18} style={{ color: "var(--crveno)", flexShrink: 0 }} />
            <span style={{ flex: 1 }}>{kmSumnja} Provjerite da nema greške u kucanju.</span>
            <button className="dugme-sekundarno" style={{ height: 36, fontSize: 14 }} onClick={() => setKmPotvrdjen(km)}>
              Tačno je
            </button>
          </div>
        )}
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
        {saFakturom && (
          <label style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 14 }}>
            <span style={{ fontSize: 14, fontWeight: 500 }}>
              Napomena na fakturi <span style={{ color: "var(--labela)", fontWeight: 400 }}>(nije obavezno)</span>
            </span>
            <textarea
              className="polje"
              rows={2}
              maxLength={300}
              value={napomena}
              onChange={(e) => setNapomena(e.target.value)}
              placeholder="npr. Garancija na rad 6 mjeseci ili 10.000 km"
              aria-label="Napomena na fakturi"
              style={{ resize: "vertical", padding: "10px 12px", height: "auto", lineHeight: 1.4 }}
            />
          </label>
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

      <section className={s.podsjetnici}>
        <span className={s.podsjetniciNaslov}>Podsjeti me za sljedeći put</span>
        {podsjetnici.map((p) => {
          const ukljucen = !podsjetnikIskljucen.has(p.razlog);
          const rok = rokIzmjena[p.razlog] ?? p.rok_datum ?? "";
          return (
            <div key={p.razlog} className={s.podsjetnikRed}>
              <button
                className={`${s.podsjetnik} ${ukljucen ? s.ukljucen : ""}`}
                aria-pressed={ukljucen}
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
                {p.razlog}
              </button>
              {ukljucen ? (
                <RokPodsjetnika
                  razlog={p.razlog}
                  datumServisa={datum}
                  rok={rok}
                  onRok={(d) => setRokIzmjena((r) => ({ ...r, [p.razlog]: d }))}
                  km={p.rok_km}
                />
              ) : (
                <span className={s.podsjetnikIskljucen}>neće podsjetiti</span>
              )}
            </div>
          );
        })}
        {vlastiti.map((v) => (
          <div key={v.uid} className={s.podsjetnikRed}>
            <input
              id={`razlog-${v.uid}`}
              className={`polje ${s.podsjetnikRazlog}`}
              value={v.razlog}
              placeholder="Zbog čega? npr. diskovi"
              aria-label="Zbog čega je podsjetnik"
              onChange={(e) => setVlastiti((l) => l.map((x) => (x.uid === v.uid ? { ...x, razlog: e.target.value } : x)))}
            />
            <RokPodsjetnika
              razlog={v.razlog.trim() || "novi podsjetnik"}
              datumServisa={datum}
              rok={v.rok_datum}
              onRok={(d) => setVlastiti((l) => l.map((x) => (x.uid === v.uid ? { ...x, rok_datum: d } : x)))}
            />
            <button
              className={s.ukloni}
              title="Ukloni podsjetnik"
              onClick={() => setVlastiti((l) => l.filter((x) => x.uid !== v.uid))}
            >
              <Ikona ime="x" velicina={16} />
            </button>
          </div>
        ))}
        <button
          className={s.dodajPodsjetnik}
          onClick={() => {
            const uid = noviUid();
            setVlastiti((l) => [...l, { uid, razlog: "", rok_datum: "" }]);
            setFokusPolja(`razlog-${uid}`);
          }}
        >
          <Ikona ime="plus" velicina={16} />
          Dodaj podsjetnik
          <span className={s.dodajPodsjetnikPod}>— npr. klijent treba doći zbog nečeg drugog</span>
        </button>
      </section>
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
        <button
          className={s.kvacica}
          onClick={() => setNapraviFakturu(!napraviFakturu)}
          aria-pressed={saFakturom}
          disabled={fakturaObavezna}
          title={fakturaObavezna ? "Za žiralno plaćanje faktura je obavezna." : undefined}
        >
          <span className={`${s.kvadrat} ${saFakturom ? s.ukljucen : ""}`}>
            {saFakturom && <Ikona ime="check" velicina={14} />}
          </span>
          <span className={s.kvacicaTekst}>
            Napravi i fakturu
            {fakturaObavezna && <span className={s.kvacicaPod}>obavezna za žiralno</span>}
          </span>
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

/** Datum podsjetnika: bilo koji dan poslije servisa, ili brzi izbor (za 1/3/6 mjeseci, godinu). */
function RokPodsjetnika({
  razlog,
  datumServisa,
  rok,
  onRok,
  km,
}: {
  razlog: string;
  datumServisa: string;
  rok: string;
  onRok: (datum: string) => void;
  km?: number | null;
}) {
  const sutra = dodajDane(datumServisa, 1);
  return (
    <>
      <input
        type="date"
        className={`polje ${s.podsjetnikDatum}`}
        value={rok}
        min={sutra}
        aria-label={`Datum podsjetnika ${razlog}`}
        onChange={(e) => e.target.value && onRok(e.target.value)}
        onClick={(e) => e.currentTarget.showPicker?.()}
      />
      <span className={s.brziRokovi}>
        za
        {BRZI_ROKOVI.map(([mj, l]) => {
          const d = dodajMjesece(datumServisa, mj);
          return (
            <button key={mj} className={`${s.brziRok} ${rok === d ? s.aktivno : ""}`} onClick={() => onRok(d)}>
              {l}
            </button>
          );
        })}
      </span>
      {km ? <span className={s.podsjetnikKm}>ili na {fmtKm(km)} km</span> : null}
    </>
  );
}
