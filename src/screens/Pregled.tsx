import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Ikona } from "../components/Ikona";
import { Tablica } from "../components/Tablica";
import { useToast } from "../app/Toast";
import { zakaziTermin } from "../data/komande";
import { RedTermina } from "./Termini";
import { usePostavke } from "../data/postavke";
import {
  IZBORI_POZIVA,
  labelaPoziva,
  podsjetnici,
  statistikaPregleda,
  termini,
  upisiPoziv,
  zadnjiServisi,
  type Poziv,
  type RezultatPoziva,
} from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { open } from "@tauri-apps/plugin-dialog";
import { vratiPodatkeIzKopije } from "../data/kopije";
import { danaBezUsbKopije, listaKopija } from "../data/sistem";
import { fmtDatum, fmtDugiDatum, fmtKM, fmtKm, fmtMjesec, isoDatum, zaDana } from "../lib/format";
import s from "./Pregled.module.css";

const CRVENO = "var(--crveno)";
const ZELENO = "var(--zeleno)";


/** USB stik nije priključen, a nije dobio kopiju 3+ dana (ili nikad) — podaci su samo na računaru. */
function UpozorenjeUsb() {
  const navigate = useNavigate();
  const { podaci: l } = useUpit(listaKopija);
  if (!l || l.usb_dostupan) return null;
  const dana = danaBezUsbKopije(l);
  if (dana === null || dana < 3) return null;
  const zadnja = l.usb?.[0]?.vrijeme;
  return (
    <div
      role="alert"
      style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 16px", border: "1px solid var(--crveno)", borderRadius: 10, background: "var(--kartica)", fontSize: 15 }}
    >
      <Ikona ime="alert" velicina={20} style={{ color: CRVENO, flex: "none" }} />
      <span style={{ flex: 1 }}>
        {zadnja ? (
          <>
            <b>USB stik nije dobio kopiju od {fmtDatum(zadnja.slice(0, 10))}</b> (prije {dana} dana).
          </>
        ) : (
          <b>Na USB stiku još nema nijedne kopije.</b>
        )}{" "}
        Podaci su sada samo na ovom računaru. Utaknite stik — kopija se napravi sama za minut.
      </span>
      <button className="dugme-sekundarno" style={{ height: 36, fontSize: 14 }} onClick={() => navigate("/postavke")}>
        Postavke kopija
      </button>
    </div>
  );
}

function naslovPoziva(preostalo: number) {
  if (preostalo === 0) return "Svi su nazvani. Dobar posao.";
  if (preostalo === 1) return "Još jedan poziv za danas.";
  if (preostalo < 5) return `Danas treba nazvati ${preostalo} klijenta.`;
  return `Danas treba nazvati ${preostalo} klijenata.`;
}

export function Pregled() {
  const navigate = useNavigate();
  const danas = new Date();
  const { dana_prije: danaPrije } = usePostavke();

  const { podaci: stat } = useUpit(() => statistikaPregleda());
  const { podaci: pozivi = [] } = useUpit(() => podsjetnici(danaPrije), [danaPrije]);
  const { podaci: zadnji = [] } = useUpit(() => zadnjiServisi(6));
  const { podaci: sviTermini = [] } = useUpit(() => termini());
  const danasDolaze = sviTermini.filter((t) => t.datum === isoDatum());

  const zaZvati = pozivi.filter((p) => p.grupa !== "kasnije");
  const preostalo = zaZvati.filter((p) => !p.nazvanDanas).length;
  const kasniPreostalo = zaZvati.filter((p) => p.grupa === "kasni" && !p.nazvanDanas).length;

  const kartice = [
    {
      labela: "Servisa ovaj mjesec",
      vrijednost: String(stat?.servisaMjesec ?? "–"),
      pod: fmtMjesec(danas),
      na: "/servisi",
    },
    {
      labela: "Promet ovaj mjesec",
      vrijednost: stat ? fmtKM(stat.prometMjesec) : "–",
      jedinica: "KM",
      pod: fmtMjesec(danas),
      na: "/servisi?tab=mjeseci",
    },
    {
      labela: "Nisu platili",
      vrijednost: String(stat?.dugujuKlijenata ?? "–"),
      pod: stat?.dugujuKlijenata ? `duguju ukupno ${fmtKM(stat.dugujuUkupno)} KM` : "svi su platili",
      boja: stat?.dugujuKlijenata ? CRVENO : ZELENO,
      na: "/servisi?tab=dug",
    },
    {
      labela: "Treba nazvati",
      vrijednost: String(preostalo),
      pod: `kasne i dolaze na red u ${danaPrije} dana`,
      na: "/obavijesti",
    },
    {
      labela: "Kasne sa servisom",
      vrijednost: String(kasniPreostalo),
      pod: kasniPreostalo ? "rok je već prošao" : "nema zakašnjelih",
      boja: kasniPreostalo ? CRVENO : ZELENO,
      na: "/obavijesti",
    },
  ];

  const grupe = [
    { naslov: "Kasne sa servisom", boja: CRVENO, redovi: zaZvati.filter((p) => p.grupa === "kasni") },
    {
      naslov: `Na red u narednih ${danaPrije} ${danaPrije === 1 ? "dan" : "dana"}`,
      boja: "var(--tekst)",
      redovi: zaZvati.filter((p) => p.grupa === "uskoro"),
    },
  ].filter((g) => g.redovi.length > 0);

  return (
    <div className={s.ekran}>
      <div className={s.zaglavlje}>
        <span className={s.datum}>{fmtDugiDatum(danas)}</span>
        <h1>Pregled</h1>
      </div>

      {stat?.klijenata === 0 && <PraznaKnjiga />}

      <UpozorenjeUsb />

      <div className={s.kartice}>
        {kartice.map((k) => (
          <button key={k.labela} className={s.kartica} onClick={() => navigate(k.na)}>
            <span className={s.karticaLabela}>{k.labela}</span>
            <span className={s.karticaVrijednost} style={{ color: k.boja ?? "var(--tekst)" }}>
              {k.vrijednost} {k.jedinica && <span className={s.karticaJedinica}>{k.jedinica}</span>}
            </span>
            <span className={s.karticaPod}>{k.pod}</span>
          </button>
        ))}
      </div>

      {danasDolaze.length > 0 && (
        <section className={s.sekcija}>
          <div className={s.tabelaNaslov}>
            <h2>Danas dolaze</h2>
            <button className={s.linkSvi} onClick={() => navigate("/termini")}>Svi termini →</button>
          </div>
          <div className={s.lista}>
            {danasDolaze.map((t) => (
              <RedTermina key={t.id} t={t} danas={isoDatum()} kompaktno />
            ))}
          </div>
        </section>
      )}

      <section className={s.sekcija}>
        <div className={s.sekcijaNaslov}>
          <h2>{naslovPoziva(preostalo)}</h2>
          <span className={s.uputa}>
            Kad završite razgovor, kliknite „Nazvao sam“ i odaberite šta je klijent rekao.
          </span>
        </div>
        <div className={s.grupe}>
          {grupe.map((g) => (
            <div key={g.naslov} className={s.grupa}>
              <span className={s.grupaNaslov} style={{ color: g.boja }}>{g.naslov}</span>
              <div className={s.lista}>
                {g.redovi.map((p) => (
                  <RedPoziva key={p.id} p={p} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={s.tabelaSekcija}>
        <div className={s.tabelaNaslov}>
          <h2>Zadnji servisi</h2>
          <button className={s.linkSvi} onClick={() => navigate("/servisi")}>Svi servisi →</button>
        </div>
        <div className={s.tabela}>
          <div className={s.th}>
            <span>Datum</span>
            <span>Registracija</span>
            <span>Vozilo i vlasnik</span>
            <span>Šta je urađeno</span>
            <span className={s.desno}>Iznos KM</span>
          </div>
          {zadnji.length === 0 && <div className={s.prazno}>Još nema upisanih servisa.</div>}
          {zadnji.map((x) => (
            <button key={x.id} className={s.tr} onClick={() => navigate(`/vozilo/${x.vozilo_id}`)}>
              <span className={s.trDatum}>{fmtDatum(x.datum)}</span>
              <span><Tablica reg={x.registracija} velicina="mala" /></span>
              <span className={s.trVozilo}>
                <span style={{ fontWeight: 600 }}>{x.model}</span>
                <span className={s.trVlasnik}>{x.ime}</span>
              </span>
              <span className={s.trOpis}>{x.opis}</span>
              <span className={s.desno} style={{ fontWeight: 600 }}>{fmtKM(x.iznos)}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function RedPoziva({ p }: { p: Poziv }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [otvoreno, setOtvoreno] = useState(false);
  /** „Dolazi“ → pita kada (datum, vrijeme) i zakaže termin. */
  const [kada, setKada] = useState<{ datum: string; vrijeme: string } | null>(null);
  const zatamni = p.nazvanDanas ? 0.45 : 1;

  async function upisi(r: RezultatPoziva | null) {
    await upisiPoziv(p.id, r);
    setOtvoreno(false);
    setKada(null);
    osvjezi();
  }

  async function zakazi() {
    if (!kada?.datum) return;
    await zakaziTermin({
      vozilo_id: p.vozilo_id,
      datum: kada.datum,
      vrijeme: kada.vrijeme || null,
      opis: p.razlog,
      podsjetnik_id: p.id,
      danas: isoDatum(),
    });
    setOtvoreno(false);
    setKada(null);
    osvjezi();
    toast(`Zakazano: ${p.ime} dolazi ${fmtDatum(kada.datum)}${kada.vrijeme ? ` u ${kada.vrijeme}` : ""}. Vidite ga u Terminima.`);
  }

  return (
    <div className={s.poziv}>
      <div className={s.pozivRed}>
        <div className={s.kolona} style={{ opacity: zatamni }}>
          <button className={s.linkIme} onClick={() => navigate(`/klijent/${p.klijent_id}`)}>{p.ime}</button>
          <span className={s.telefon}>{p.telefon || "nema broja"}</span>
        </div>
        <button className={s.linkVozilo} style={{ opacity: zatamni }} onClick={() => navigate(`/vozilo/${p.vozilo_id}`)}>
          <span>{p.model}</span>
          <Tablica reg={p.registracija} />
        </button>
        <div className={s.razlog} style={{ opacity: zatamni }}>
          <span className={s.razlogNaziv}>{p.razlog}</span>
          <span className={s.razlogRok} style={{ color: p.grupa === "kasni" ? CRVENO : "var(--prigusen)" }}>
            {p.opisRoka}
          </span>
          <span className={s.razlogZadnji}>
            {p.zadnjiDatum
              ? `Zadnji servis ${fmtDatum(p.zadnjiDatum)} · ${fmtKm(p.zadnjiKm ?? 0)} km`
              : "Još nije bio kod nas"}
          </span>
        </div>
        <div className={s.akcija}>
          {p.nazvanDanas && p.rezultat ? (
            <div className={s.gotovo}>
              <span className={s.gotovoLabela}>
                <Ikona ime="check" velicina={15} />
                {labelaPoziva(p.rezultat, p.datumPoziva, p.terminDatum)}
              </span>
              {p.rezultat !== "uradjeno" && (
                <button className={s.ponisti} onClick={() => upisi(null)}>Poništi</button>
              )}
            </div>
          ) : (
            <button
              className={`${s.dugmeNazvao} ${otvoreno ? s.otvoreno : ""}`}
              onClick={() => setOtvoreno(!otvoreno)}
            >
              <Ikona ime="phone" velicina={16} />
              {otvoreno ? "Odustani" : "Nazvao sam"}
            </button>
          )}
        </div>
      </div>
      {otvoreno && !p.nazvanDanas && !kada && (
        <div className={s.izbori}>
          <span className={s.izboriPitanje}>Šta je rekao?</span>
          {IZBORI_POZIVA.map(([kljuc, labela]) => (
            <button
              key={kljuc}
              className={s.pilula}
              onClick={() => (kljuc === "dolazi" ? setKada({ datum: zaDana(1), vrijeme: "" }) : upisi(kljuc))}
            >
              {labela}
            </button>
          ))}
        </div>
      )}
      {otvoreno && kada && (
        <div className={s.izbori}>
          <span className={s.izboriPitanje}>Kada dolazi?</span>
          <input
            type="date"
            className="polje"
            aria-label="Datum dolaska"
            style={{ width: 170, height: 38 }}
            min={isoDatum()}
            value={kada.datum}
            onChange={(e) => e.target.value && setKada({ ...kada, datum: e.target.value })}
          />
          <input
            type="time"
            className="polje"
            aria-label="Vrijeme dolaska"
            style={{ width: 120, height: 38 }}
            value={kada.vrijeme}
            onChange={(e) => setKada({ ...kada, vrijeme: e.target.value })}
          />
          <button className="dugme-primarno" style={{ height: 38, fontSize: 14.5, padding: "0 15px" }} onClick={zakazi}>
            Zakaži termin
          </button>
          <button className={s.pilula} onClick={() => upisi("dolazi")}>Bez datuma</button>
        </div>
      )}
    </div>
  );
}

/** Prazna knjiga (prvo pokretanje ili novi računar): ponudi vraćanje podataka iz kopije, npr. sa USB stika. */
function PraznaKnjiga() {
  const toast = useToast();
  const [radi, setRadi] = useState(false);

  async function vrati() {
    const izbor = await open({
      title: "Odaberite kopiju servisne knjige (npr. sa USB stika)",
      directory: false,
      multiple: false,
      filters: [{ name: "Kopija servisne knjige", extensions: ["db"] }],
    });
    if (typeof izbor !== "string") return;
    setRadi(true);
    try {
      const iPostavke = await vratiPodatkeIzKopije(izbor);
      toast(iPostavke ? "Podaci i postavke su vraćeni iz kopije." : "Podaci su vraćeni iz kopije.");
    } catch (e) {
      toast(String(e));
    } finally {
      setRadi(false);
    }
  }

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "16px 20px",
        border: "1px solid var(--bakar-ivica)",
        borderRadius: 10,
        background: "var(--bakar-bg)",
      }}
    >
      <Ikona ime="upload" velicina={22} style={{ color: "var(--bakar-hover)", flex: "none" }} />
      <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontSize: 16, fontWeight: 600 }}>Knjiga je prazna</span>
        <span style={{ fontSize: 14.5, color: "var(--tekst-2)" }}>
          Prelazite na novi računar? Priključite USB stik sa kopijom i vratite sve podatke i postavke. Ako počinjete
          ispočetka, samo upišite prvi servis.
        </span>
      </span>
      <button className="dugme-primarno" style={{ flex: "none" }} onClick={vrati} disabled={radi}>
        Vrati podatke iz kopije…
      </button>
    </div>
  );
}
