import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useToast } from "../app/Toast";
import { FormaKlijent } from "../components/FormaKlijent";
import { Ikona } from "../components/Ikona";
import { Tablica } from "../components/Tablica";
import { Tabovi } from "../components/Tabovi";
import { listaKlijenata, vozilaZaIzbor } from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { fmtDatum, fmtKm, mnozina } from "../lib/format";
import { normalizuj, odgovaraVozilu, samoCifre } from "../lib/search";
import s from "./Lista.module.css";

type Tab = "klijenti" | "vozila";

const KOLONE_K = "minmax(0,1.2fr) 160px minmax(0,1.3fr) 130px 18px";
const KOLONE_V = "140px minmax(0,1.3fr) 80px minmax(0,1fr) 120px 120px 18px";

export function Klijenti() {
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("tab") === "vozila" ? "vozila" : "klijenti";
  const [q, setQ] = useState("");
  const [noviOtvoren, setNoviOtvoren] = useState(false);

  const { podaci: klijenti = [] } = useUpit(listaKlijenata);
  const { podaci: vozila = [] } = useUpit(vozilaZaIzbor);

  const ovaGodina = String(new Date().getFullYear());
  const servisiranoOveGodine = vozila.filter((v) => v.zadnji_datum?.startsWith(ovaGodina)).length;

  const qn = normalizuj(q.trim());
  const qCifre = samoCifre(q);
  const filtriraniK = klijenti.filter(
    (k) => !qn || normalizuj(k.ime).includes(qn) || (qCifre.length > 0 && samoCifre(k.telefon).includes(qCifre)),
  );
  const filtriranaV = vozila.filter((v) => odgovaraVozilu(v, q));

  const nk = klijenti.length, nv = vozila.length;
  const podnaslov =
    tab === "klijenti"
      ? `${nk} ${mnozina(nk, "klijent", "klijenta", "klijenata")}`
      : `${nv} ${mnozina(nv, "vozilo", "vozila", "vozila")} u knjizi, od toga ${servisiranoOveGodine} servisirano ove godine`;

  return (
    <div className={s.ekran}>
      <div className={s.zaglavlje}>
        <div className={s.naslovBlok}>
          <h1>{tab === "klijenti" ? "Klijenti" : "Vozila"}</h1>
          <span className={s.podnaslov}>{podnaslov}</span>
        </div>
        <div className={s.alati}>
          <div className={s.pretraga}>
            <Ikona ime="search" velicina={18} style={{ position: "absolute", left: 12, top: 12, color: "var(--labela)" }} />
            <input
              className="polje"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={tab === "klijenti" ? "Ime ili broj telefona" : "Registracija, marka ili vlasnik"}
            />
          </div>
          <button className={`dugme-primarno ${s.dugmeNovi}`} onClick={() => setNoviOtvoren(true)}>
            <Ikona ime="plus" velicina={18} />
            Novi klijent
          </button>
        </div>
      </div>

      {noviOtvoren && (
        <div className={s.okvirForme}>
          <FormaKlijent
            voziloObavezno={false}
            onOdustani={() => setNoviOtvoren(false)}
            onSacuvano={(r) => {
              osvjezi();
              navigate(`/klijent/${r.klijent_id}`);
              toast(`${r.ime} je dodan među klijente.`);
            }}
          />
        </div>
      )}

      <Tabovi<Tab>
        tabovi={[
          { kljuc: "klijenti", labela: "Klijenti", broj: nk },
          { kljuc: "vozila", labela: "Vozila", broj: nv },
        ]}
        aktivan={tab}
        onIzbor={(t) => setParams(t === "vozila" ? { tab: "vozila" } : {}, { replace: true })}
      />

      {tab === "klijenti" ? (
        <div className={s.tabela}>
          <div className={s.th} style={{ gridTemplateColumns: KOLONE_K }}>
            <span>Ime i prezime</span>
            <span>Telefon</span>
            <span>Vozila</span>
            <span>Zadnji servis</span>
            <span />
          </div>
          {filtriraniK.map((k) => (
            <button key={k.id} className={s.tr} style={{ gridTemplateColumns: KOLONE_K }} onClick={() => navigate(`/klijent/${k.id}`)}>
              <span className={s.jako} style={{ fontSize: 15.5 }}>{k.ime}</span>
              <span className={s.sporedno}>{k.telefon}</span>
              <span className={s.tablice}>
                {k.registracije?.split("|").map((r, i) => <Tablica key={i} reg={r} velicina="mala" />)}
              </span>
              <span className={s.sporedno}>{k.zadnji_datum ? fmtDatum(k.zadnji_datum) : "—"}</span>
              <Ikona ime="chevron" velicina={16} style={{ color: "var(--chevron)" }} />
            </button>
          ))}
          {filtriraniK.length === 0 && (
            <div className={s.prazno}>{q ? `Nema klijenta „${q}“.` : "Još nema upisanih klijenata."}</div>
          )}
        </div>
      ) : (
        <div className={s.tabela}>
          <div className={s.th} style={{ gridTemplateColumns: KOLONE_V }}>
            <span>Registracija</span>
            <span>Vozilo</span>
            <span>Godište</span>
            <span>Vlasnik</span>
            <span className={s.desno}>Kilometraža</span>
            <span>Zadnji servis</span>
            <span />
          </div>
          {filtriranaV.map((v) => (
            <button key={v.id} className={s.tr} style={{ gridTemplateColumns: KOLONE_V }} onClick={() => navigate(`/vozilo/${v.id}`)}>
              <span><Tablica reg={v.registracija} velicina="mala" /></span>
              <span className={s.jako}>{v.model}</span>
              <span className={s.sporedno}>{v.godiste ? `${v.godiste}.` : "—"}</span>
              <span className={s.sporedno}>{v.ime}</span>
              <span className={`${s.desno} ${s.sporedno}`}>{v.km ? fmtKm(v.km) : "—"}</span>
              <span className={s.sporedno}>{v.zadnji_datum ? fmtDatum(v.zadnji_datum) : "—"}</span>
              <Ikona ime="chevron" velicina={16} style={{ color: "var(--chevron)" }} />
            </button>
          ))}
          {filtriranaV.length === 0 && (
            <div className={s.prazno}>{q ? `Nema vozila za „${q}“.` : "Još nema upisanih vozila."}</div>
          )}
        </div>
      )}
    </div>
  );
}
