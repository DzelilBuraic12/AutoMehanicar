import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useToast } from "../app/Toast";
import { Ikona } from "../components/Ikona";
import { KnjigaUpisa } from "../components/KnjigaUpisa";
import { PoljaForme, type PoljeDef } from "../components/PoljaForme";
import { Tablica } from "../components/Tablica";
import { ZakazaniTermini } from "../components/ZakazaniTermini";
import { obrisiVozilo, promijeniVlasnika } from "../data/komande";
import { listaKlijenata, urediVozilo, voziloDetalj, vratiPodsjetnik, type ObrisanPodsjetnik, type VoziloDetalj } from "../data/upiti";
import { normalizuj, samoCifre } from "../lib/search";
import { osvjezi, useUpit } from "../data/useUpit";
import { fmtDatum, fmtKm, mnozina, parseBroj } from "../lib/format";
import s from "./Detalj.module.css";

type PoljeVozila = "registracija" | "model" | "godiste" | "sasija" | "km";
const POLJA: PoljeDef<PoljeVozila>[] = [
  ["registracija", "Registracija"],
  ["model", "Marka i model"],
  ["godiste", "Godište"],
  ["sasija", "Broj šasije (VIN)"],
  ["km", "Kilometraža"],
];

export function Vozilo() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const { podaci: v, greska } = useUpit(() => voziloDetalj(id), [id]);
  const [uredjuje, setUredjuje] = useState(false);

  if (greska) return <p>Vozilo se ne može učitati.</p>;
  if (v === undefined) return null;
  if (v === null) return <p>Vozilo nije pronađeno ili je obrisano.</p>;

  const zadnjiKm = v.upisi.find((u) => u.km != null)?.km ?? v.km;
  const meta = [v.godiste ? `${v.godiste}. godište` : "", v.motor].filter(Boolean).join(" · ") || "novo vozilo";
  const n = v.upisi.length;
  const obrisano = v.obrisan_at != null;
  const brojUpisa = `${n} ${mnozina(n, "upis", "upisa", "upisa")}${n ? ` · prvi ${fmtDatum(v.upisi[n - 1].datum)}` : ""}`;

  return (
    <div className={s.ekran}>
      <button className={s.nazad} onClick={() => navigate("/klijenti?tab=vozila")}>
        <Ikona ime="back" velicina={17} />
        Sva vozila
      </button>

      <div className={s.zaglavlje}>
        <div className={s.zaglavljeLijevo}>
          <Tablica reg={v.registracija || v.model} velicina="velika" />
          <div className={s.naslovBlok}>
            <h1 style={{ fontSize: 34 }}>{v.model}</h1>
            <span className={s.meta}>{meta}</span>
          </div>
        </div>
        {!obrisano && (
          <div className={s.akcije}>
            <button className={`dugme-sekundarno ${s.dugmeAkcija}`} onClick={() => setUredjuje(true)}>
              <Ikona ime="pencil" velicina={16} />
              Uredi vozilo
            </button>
            <button className={`dugme-primarno ${s.dugmeAkcija}`} onClick={() => navigate(`/novi-servis?vozilo=${v.id}`)}>
              <Ikona ime="plus" velicina={18} />
              Upiši servis
            </button>
          </div>
        )}
      </div>

      {obrisano && <ObrisanoHistorija sta="Vozilo je obrisano" kada={v.obrisan_at!} />}

      {uredjuje && <UrediVozilo v={v} onZatvori={() => setUredjuje(false)} />}

      <div className={s.raspored}>
        <div className={s.lijevo}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className={s.sekcijaNaslov}>
              <h2>Servisna knjiga</h2>
              <span className={s.brojUpisa}>{brojUpisa}</span>
            </div>
            <KnjigaUpisa
              upisi={v.upisi}
              nazad={{ labela: "Nazad na vozilo", put: `/vozilo/${v.id}` }}
              sadasnjiVlasnik={v.klijent_id}
              samoCitanje={obrisano}
            />
          </div>
        </div>

        <div className={s.desno}>
          <div className={s.podatak} style={{ gap: 3 }}>
            <span className={s.podatakLabela}>Vlasnik</span>
            <button className={s.linkVlasnik} onClick={() => navigate(`/klijent/${v.klijent_id}`)}>{v.ime}</button>
            <span style={{ fontSize: 16, color: "var(--tekst-2)", display: "flex", alignItems: "center", gap: 7 }}>
              <Ikona ime="phone" velicina={15} style={{ color: "var(--labela)" }} />
              {v.telefon || "nema broja telefona"}
            </span>
          </div>

          {zadnjiKm != null && (
            <div className={s.podatak}>
              <span className={s.podatakLabela}>Zadnja kilometraža</span>
              <span className={s.velikiBroj} style={{ fontSize: 30 }}>
                {fmtKm(zadnjiKm)} <span className={s.jedinica}>km</span>
              </span>
              {v.prosjek_km_god && <span className={s.sitno}>vozi oko {fmtKm(v.prosjek_km_god)} km godišnje</span>}
            </div>
          )}

          {v.sasija && (
            <div className={s.podatak}>
              <span className={s.podatakLabela}>Broj šasije</span>
              <span style={{ fontSize: 14.5, letterSpacing: ".04em", color: "var(--tekst-2)" }}>{v.sasija}</span>
            </div>
          )}

          {!obrisano && <ZakazaniTermini voziloId={v.id} zaVozilo={v.id} />}

          {!obrisano && <div className={s.podatak} style={{ gap: 8 }}>
            <span className={s.podatakLabela}>Sljedeće na redu</span>
            <div className={s.lista}>
              {v.podsjetnici.map((p) => (
                <div key={p.id} className={s.listaRed}>
                  <span style={{ fontSize: 15, fontWeight: 600 }}>{p.razlog}</span>
                  <span style={{ fontSize: 14, color: p.kasni ? "var(--crveno)" : "var(--prigusen)" }}>{p.opisRoka}</span>
                </div>
              ))}
              {v.podsjetnici.length === 0 && (
                <span style={{ padding: "10px 0", fontSize: 14, color: "var(--prigusen)" }}>Nema zakazanih podsjetnika.</span>
              )}
            </div>
          </div>}

          {v.obrisaniPodsjetnici.length > 0 && <ObrisaniPodsjetnici lista={v.obrisaniPodsjetnici} mozeVratiti={!obrisano} />}
        </div>
      </div>
    </div>
  );
}

/** Historija: podsjetnici obrisani iz Obavijesti (kad su obrisani), sa „Vrati“ na listu za zvanje. */
export function ObrisaniPodsjetnici({ lista, mozeVratiti }: { lista: ObrisanPodsjetnik[]; mozeVratiti: boolean }) {
  const toast = useToast();
  async function vrati(p: ObrisanPodsjetnik) {
    try {
      await vratiPodsjetnik(p.id);
    } catch (e) {
      return toast(String(e));
    }
    osvjezi();
    toast(`Podsjetnik „${p.razlog}“ je vraćen u Obavijesti.`);
  }
  return (
    <div className={s.podatak} style={{ gap: 8 }} aria-label="Obrisani podsjetnici">
      <span className={s.podatakLabela}>Obrisani podsjetnici</span>
      <div className={s.lista}>
        {lista.map((p) => (
          <div key={p.id} className={s.listaRed} style={{ opacity: 0.85 }}>
            <span style={{ fontSize: 15, fontWeight: 600, color: "var(--tekst-2)" }}>
              <span style={{ textDecoration: "line-through" }}>{p.razlog}</span>
              {p.registracija && <span style={{ fontSize: 13, fontWeight: 500, color: "var(--labela)" }}> · {p.registracija}</span>}
            </span>
            <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, fontSize: 13.5, color: "var(--labela)" }}>
              <span>
                rok {p.rok_datum ? fmtDatum(p.rok_datum) : p.rok_km ? `${fmtKm(p.rok_km)} km` : "—"} · obrisan {fmtDatum(p.obrisan_at.slice(0, 10))}
              </span>
              {mozeVratiti && (
                <button
                  onClick={() => vrati(p)}
                  style={{ border: "none", background: "transparent", padding: 0, fontSize: 13.5, color: "var(--bakar-hover)", cursor: "pointer", textDecoration: "underline" }}
                >
                  Vrati
                </button>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Traka na obrisanom klijentu/vozilu: podaci ostaju samo kao historija. */
export function ObrisanoHistorija({ sta, kada }: { sta: string; kada: string }) {
  return (
    <div
      role="note"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "12px 16px",
        border: "1px solid var(--ivica)",
        borderRadius: 10,
        background: "var(--razdjelnik)",
        fontSize: 15,
        color: "var(--tekst-2)",
      }}
    >
      <Ikona ime="trash" velicina={17} style={{ color: "var(--labela)" }} />
      <span>
        <b>{sta} {fmtDatum(kada.slice(0, 10))}.</b> Servisi i fakture ostaju u historiji — ovdje se samo pregledaju.
      </span>
    </div>
  );
}

function UrediVozilo({ v, onZatvori }: { v: VoziloDetalj; onZatvori: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [f, setF] = useState<Record<PoljeVozila, string>>({
    registracija: v.registracija,
    model: v.model,
    godiste: v.godiste ? String(v.godiste) : "",
    sasija: v.sasija,
    km: v.km ? fmtKm(v.km) : "",
  });
  const [greska, setGreska] = useState("");
  const [pitaBrisanje, setPitaBrisanje] = useState(false);

  async function sacuvaj() {
    if (!f.model.trim()) {
      setGreska("Marka i model moraju biti upisani.");
      return;
    }
    const god = parseInt(f.godiste, 10);
    try {
      await urediVozilo(v.id, {
        registracija: f.registracija,
        model: f.model,
        godiste: Number.isFinite(god) ? god : null,
        sasija: f.sasija,
        km: parseBroj(f.km) || null,
      });
      osvjezi();
      onZatvori();
      toast("Podaci vozila su sačuvani.");
    } catch (e) {
      setGreska(String(e));
    }
  }

  const [mijenjaVlasnika, setMijenjaVlasnika] = useState(false);

  async function obrisi() {
    try {
      await obrisiVozilo(v.id);
    } catch (e) {
      setPitaBrisanje(false);
      return setGreska(String(e));
    }
    osvjezi();
    navigate(`/klijent/${v.klijent_id}`);
    toast(`${v.registracija || v.model} je obrisano. Servisi ostaju u historiji.`);
  }

  return (
    <div className={s.panel}>
      <span className={s.panelNaslov}>Uredi vozilo</span>
      <PoljaForme
        polja={POLJA}
        vrijednosti={f}
        onChange={(k, val) => setF({ ...f, [k]: val })}
        kolone="150px minmax(0,1fr) 90px minmax(0,1fr) 130px"
      />
      {greska && <span className="greska-tekst">{greska}</span>}
      <div className={s.panelDugmad}>
        <button className="dugme-primarno" onClick={sacuvaj}>Sačuvaj</button>
        <button className="dugme-sekundarno" onClick={onZatvori}>Odustani</button>
        <div className={s.razmak} />
        {!mijenjaVlasnika && (
          <button className="dugme-sekundarno" onClick={() => setMijenjaVlasnika(true)}>
            Promijeni vlasnika…
          </button>
        )}
        {!pitaBrisanje && (
          <button className={s.linkObrisi} onClick={() => setPitaBrisanje(true)}>
            <Ikona ime="trash" velicina={16} />
            Obriši vozilo…
          </button>
        )}
      </div>
      {mijenjaVlasnika && <NoviVlasnik v={v} onZatvori={() => setMijenjaVlasnika(false)} />}
      {pitaBrisanje && (
        <div className={s.potvrda}>
          <span className={s.potvrdaTekst}>
            Obrisati vozilo {v.registracija || v.model} iz knjige? Servisi koje je imalo ostaju u historiji, a zakazani
            termini ovog vozila se otkazuju.
          </span>
          <button className={`dugme-primarno ${s.dugmeObrisi}`} onClick={obrisi}>Da, obriši</button>
          <button className={`dugme-sekundarno ${s.dugmeNe}`} onClick={() => setPitaBrisanje(false)}>Ne</button>
        </div>
      )}
    </div>
  );
}

/** Prodaja vozila: izbor novog vlasnika među klijentima. Servisna knjiga ide sa vozilom. */
function NoviVlasnik({ v, onZatvori }: { v: VoziloDetalj; onZatvori: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { podaci: klijenti = [] } = useUpit(listaKlijenata);
  const [q, setQ] = useState("");
  const [izabran, setIzabran] = useState<{ id: number; ime: string } | null>(null);
  const [greska, setGreska] = useState("");

  const qn = normalizuj(q.trim());
  const qc = samoCifre(q);
  const pronadjeni = qn
    ? klijenti
        .filter((k) => k.id !== v.klijent_id)
        .filter((k) => normalizuj(k.ime).includes(qn) || (qc.length >= 3 && samoCifre(k.telefon).includes(qc)))
        .slice(0, 6)
    : [];

  async function prebaci() {
    if (!izabran) return;
    try {
      await promijeniVlasnika(v.id, izabran.id);
    } catch (e) {
      setIzabran(null);
      return setGreska(String(e));
    }
    osvjezi();
    onZatvori();
    toast(`${v.registracija || v.model} je sada kod ${izabran.ime}. Servisna knjiga je prešla sa vozilom.`);
    navigate(`/vozilo/${v.id}`);
  }

  return (
    <div className={s.potvrda} style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
      <span className={s.potvrdaTekst}>
        Novi vlasnik vozila {v.registracija || v.model} (sada: {v.ime}). Ako novog vlasnika još nema u knjizi, prvo ga dodajte u
        Klijenti → Novi klijent.
      </span>
      {izabran ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className={s.potvrdaTekst}>
            Prebaciti {v.registracija || v.model} na <b>{izabran.ime}</b>? Servisna knjiga ide sa vozilom, a stare fakture ostaju
            na ime {v.ime}.
          </span>
          <button className="dugme-primarno" onClick={prebaci}>Da, prebaci</button>
          <button className="dugme-sekundarno" onClick={() => setIzabran(null)}>Ne</button>
        </div>
      ) : (
        <>
          <input
            className="polje"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Ime ili telefon novog vlasnika"
            aria-label="Novi vlasnik"
          />
          {pronadjeni.map((k) => (
            <button
              key={k.id}
              className="dugme-sekundarno"
              style={{ justifyContent: "flex-start", textAlign: "left" }}
              onClick={() => setIzabran({ id: k.id, ime: k.ime })}
            >
              {[k.ime, k.telefon].filter(Boolean).join(" · ")}
            </button>
          ))}
          {qn && pronadjeni.length === 0 && <span className={s.potvrdaTekst}>Nema klijenta „{q.trim()}“.</span>}
        </>
      )}
      {greska && <span className="greska-tekst">{greska}</span>}
      <div>
        <button className="dugme-sekundarno" onClick={onZatvori}>Odustani</button>
      </div>
    </div>
  );
}
