import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Ikona } from "../components/Ikona";
import { Tablica } from "../components/Tablica";
import { usePostavke } from "../data/postavke";
import {
  IZBORI_POZIVA,
  podsjetnici,
  statistikaPregleda,
  upisiPoziv,
  zadnjiServisi,
  type Poziv,
  type RezultatPoziva,
  type StanjePoziva,
} from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { fmtDatum, fmtDugiDatum, fmtKM, fmtKm, fmtMjesec } from "../lib/format";
import s from "./Pregled.module.css";

const CRVENO = "var(--crveno)";
const ZELENO = "var(--zeleno)";

function labelaRezultata(r: StanjePoziva): string {
  if (r === "uradjeno") return "Urađeno danas";
  if (r === "mjesec") {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return `Zvati opet ${fmtDatum(d).slice(0, 6)}`;
  }
  return { dolazi: "Dolazi na servis", netreba: "Ne treba mu", nije: "Nije se javio" }[r];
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
      na: "/servisi",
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
  const [otvoreno, setOtvoreno] = useState(false);
  const zatamni = p.nazvanDanas ? 0.45 : 1;

  async function upisi(r: RezultatPoziva | null) {
    await upisiPoziv(p.id, r);
    setOtvoreno(false);
    osvjezi();
  }

  return (
    <div className={s.poziv}>
      <div className={s.pozivRed}>
        <div className={s.kolona} style={{ opacity: zatamni }}>
          <button className={s.linkIme} onClick={() => navigate(`/klijent/${p.klijent_id}`)}>{p.ime}</button>
          <span className={s.telefon}>{p.telefon}</span>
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
                {labelaRezultata(p.rezultat)}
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
      {otvoreno && !p.nazvanDanas && (
        <div className={s.izbori}>
          <span className={s.izboriPitanje}>Šta je rekao?</span>
          {IZBORI_POZIVA.map(([kljuc, labela]) => (
            <button key={kljuc} className={s.pilula} onClick={() => upisi(kljuc)}>{labela}</button>
          ))}
        </div>
      )}
    </div>
  );
}
