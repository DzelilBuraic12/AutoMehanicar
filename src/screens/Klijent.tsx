import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useToast } from "../app/Toast";
import { Ikona } from "../components/Ikona";
import { KnjigaUpisa } from "../components/KnjigaUpisa";
import { PoljaForme, type PoljeDef } from "../components/PoljaForme";
import { Tablica } from "../components/Tablica";
import { ZakazaniTermini } from "../components/ZakazaniTermini";
import { obrisiKlijenta } from "../data/komande";
import { dodajVozilo, klijentDetalj, urediKlijenta, type KlijentDetalj } from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { fmtKM, fmtKm, mnozina } from "../lib/format";
import { ObrisaniPodsjetnici, ObrisanoHistorija } from "./Vozilo";
import s from "./Detalj.module.css";

export function Klijent() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const { podaci: k, greska } = useUpit(() => klijentDetalj(id), [id]);
  const [uredjuje, setUredjuje] = useState(false);
  const [dodajeVozilo, setDodajeVozilo] = useState(false);

  if (greska) return <p>Klijent se ne može učitati.</p>;
  if (k === undefined) return null;
  if (k === null) return <p>Klijent nije pronađen ili je obrisan.</p>;

  const nv = k.vozila.length, ns = k.upisi.length;
  const obrisan = k.obrisan_at != null;
  const meta = `Klijent od ${k.klijent_od.slice(0, 4)}. · ${nv} ${mnozina(nv, "vozilo", "vozila", "vozila")} · ${ns} ${mnozina(ns, "servis", "servisa", "servisa")}`;

  // Jedno vozilo → odmah izabrano; više → pretraga popunjena imenom.
  const upisiServis = () =>
    navigate(nv === 1 ? `/novi-servis?vozilo=${k.vozila[0].id}` : `/novi-servis?q=${encodeURIComponent(k.ime)}`);

  return (
    <div className={s.ekran}>
      <button className={s.nazad} onClick={() => navigate("/klijenti")}>
        <Ikona ime="back" velicina={17} />
        Svi klijenti
      </button>

      <div className={s.zaglavlje} style={{ alignItems: "flex-end" }}>
        <div className={s.naslovBlok}>
          <h1 style={{ fontSize: 38 }}>{k.ime}</h1>
          <span className={s.meta}>{meta}</span>
        </div>
        {!obrisan && (
          <div className={s.akcije}>
            <button className={`dugme-sekundarno ${s.dugmeAkcija}`} onClick={() => setUredjuje(true)}>
              <Ikona ime="pencil" velicina={16} />
              Uredi
            </button>
            <button className={`dugme-primarno ${s.dugmeAkcija}`} onClick={upisiServis}>
              <Ikona ime="plus" velicina={18} />
              Upiši servis
            </button>
          </div>
        )}
      </div>

      {obrisan && <ObrisanoHistorija sta="Klijent je obrisan" kada={k.obrisan_at!} />}

      {uredjuje && <UrediKlijenta k={k} onZatvori={() => setUredjuje(false)} />}

      <div className={s.raspored}>
        <div className={s.lijevo}>
          <div className={s.kartice}>
            {k.vozila.map((v) => (
              <button key={v.id} className={s.karticaVozila} onClick={() => navigate(`/vozilo/${v.id}`)}>
                <Tablica reg={v.registracija} velicina="kartica" />
                <span style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                  <span style={{ fontSize: 15.5, fontWeight: 600 }}>{v.model}</span>
                  <span style={{ fontSize: 14, color: "var(--prigusen)" }}>
                    {[v.godiste ? `${v.godiste}.` : "", v.km ? `${fmtKm(v.km)} km` : ""].filter(Boolean).join(" · ") || "novo vozilo"}
                  </span>
                </span>
              </button>
            ))}
            {!dodajeVozilo && !obrisan && (
              <button className={s.dodajVozilo} onClick={() => setDodajeVozilo(true)}>
                <Ikona ime="plus" velicina={18} />
                Dodaj vozilo
              </button>
            )}
          </div>

          {dodajeVozilo && <DodajVozilo k={k} onZatvori={() => setDodajeVozilo(false)} />}

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <h2 style={{ fontSize: 23 }}>Servisi</h2>
            <KnjigaUpisa upisi={k.upisi} saTablicom samoCitanje={obrisan} nazad={{ labela: "Nazad na klijenta", put: `/klijent/${k.id}` }} />
          </div>
        </div>

        <div className={s.desno} style={{ gap: 24 }}>
          {k.dug > 0.005 && (
            <div className={s.dug}>
              <span style={{ fontSize: 13.5, fontWeight: 600, color: "var(--crveno)" }}>Nije platio</span>
              <span className={s.velikiBroj} style={{ fontSize: 26, color: "var(--crveno)" }}>
                {fmtKM(k.dug)} <span style={{ fontSize: 15 }}>KM</span>
              </span>
              <button className={s.dugLink} onClick={() => navigate("/servisi?tab=dug")}>
                {k.dugServisa} {mnozina(k.dugServisa, "servis nije plaćen", "servisa nisu plaćena", "servisa nije plaćeno")} →
              </button>
            </div>
          )}
          <div className={s.podatak}>
            <span className={s.podatakLabela}>Telefon</span>
            <span className={s.velikiBroj} style={{ fontSize: 27, lineHeight: 1.2 }}>{k.telefon}</span>
          </div>
          {!obrisan && <ZakazaniTermini klijentId={k.id} zaVozilo={k.vozila.length === 1 ? k.vozila[0].id : undefined} />}
          {k.adresa && (
            <div className={s.podatak}>
              <span className={s.podatakLabela}>Adresa</span>
              <span style={{ fontSize: 15, color: "var(--tekst-2)" }}>{k.adresa}</span>
            </div>
          )}
          {k.obrisaniPodsjetnici.length > 0 && <ObrisaniPodsjetnici lista={k.obrisaniPodsjetnici} mozeVratiti={!obrisan} />}
          {k.napomena && (
            <div className={s.napomena}>
              <span style={{ fontSize: 13.5, fontWeight: 600, color: "var(--bakar-hover)" }}>Napomena</span>
              <span className={s.napomenaTekst}>{k.napomena}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

type PoljeKlijenta = "ime" | "telefon" | "adresa" | "napomena";

function UrediKlijenta({ k, onZatvori }: { k: KlijentDetalj; onZatvori: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [f, setF] = useState<Record<PoljeKlijenta, string>>({
    ime: k.ime, telefon: k.telefon, adresa: k.adresa, napomena: k.napomena,
  });
  const [greska, setGreska] = useState("");
  const [pitaBrisanje, setPitaBrisanje] = useState(false);
  const promijeni = (p: PoljeKlijenta, val: string) => setF({ ...f, [p]: val });

  async function sacuvaj() {
    if (!f.ime.trim() || !f.telefon.trim()) {
      setGreska("Ime i telefon moraju biti upisani.");
      return;
    }
    await urediKlijenta(k.id, f);
    osvjezi();
    onZatvori();
    toast("Podaci klijenta su sačuvani.");
  }

  async function obrisi() {
    try {
      await obrisiKlijenta(k.id);
      osvjezi();
      navigate("/klijenti");
      toast(`${k.ime} je obrisan iz knjige.`);
    } catch (e) {
      toast(String(e));
    }
  }

  return (
    <div className={s.panel}>
      <span className={s.panelNaslov}>Uredi podatke klijenta</span>
      <PoljaForme
        polja={[["ime", "Ime i prezime ili firma"], ["telefon", "Telefon"], ["adresa", "Adresa"]]}
        vrijednosti={f}
        onChange={promijeni}
        kolone="minmax(0,1.2fr) 170px minmax(0,1.4fr)"
      />
      <PoljaForme
        polja={[["napomena", "Napomena", "npr. najbolje zvati poslije 16 h"]]}
        vrijednosti={f}
        onChange={promijeni}
        kolone="minmax(0,1fr)"
      />
      {greska && <span className="greska-tekst">{greska}</span>}
      <div className={s.panelDugmad}>
        <button className="dugme-primarno" onClick={sacuvaj}>Sačuvaj</button>
        <button className="dugme-sekundarno" onClick={onZatvori}>Odustani</button>
        <div className={s.razmak} />
        {!pitaBrisanje && (
          <button className={s.linkObrisi} onClick={() => setPitaBrisanje(true)}>
            <Ikona ime="trash" velicina={16} />
            Obriši klijenta…
          </button>
        )}
      </div>
      {pitaBrisanje && k.dug > 0.005 && (
        <div className={s.potvrda}>
          <span className={s.potvrdaTekst}>
            {k.ime} duguje {fmtKM(k.dug)} KM. Prije brisanja upišite uplatu (Servisi i fakture → Ko nije platio) ili
            stornirajte fakturu.
          </span>
          <button className={`dugme-sekundarno ${s.dugmeNe}`} onClick={() => setPitaBrisanje(false)}>U redu</button>
        </div>
      )}
      {pitaBrisanje && k.dug <= 0.005 && (
        <div className={s.potvrda}>
          <span className={s.potvrdaTekst}>
            Obrisati klijenta {k.ime} i sva njegova vozila? Servisi i fakture ostaju u historiji, a zakazani termini
            se otkazuju.
          </span>
          <button className={`dugme-primarno ${s.dugmeObrisi}`} onClick={obrisi}>Da, obriši</button>
          <button className={`dugme-sekundarno ${s.dugmeNe}`} onClick={() => setPitaBrisanje(false)}>Ne</button>
        </div>
      )}
    </div>
  );
}

type PoljeNovogVozila = "registracija" | "model" | "godiste" | "sasija";
const POLJA_VOZILA: PoljeDef<PoljeNovogVozila>[] = [
  ["registracija", "Registracija", "A12-B-345"],
  ["model", "Marka i model", "npr. VW Golf 6 1.9 TDI"],
  ["godiste", "Godište", "2012"],
  ["sasija", "Broj šasije (VIN)", "17 znakova"],
];

function DodajVozilo({ k, onZatvori }: { k: KlijentDetalj; onZatvori: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<Record<PoljeNovogVozila, string>>({ registracija: "", model: "", godiste: "", sasija: "" });
  const [greska, setGreska] = useState("");

  async function sacuvaj() {
    const fali = ([["registracija", "registraciju"], ["model", "marku i model"]] as const)
      .filter(([p]) => !f[p].trim())
      .map(([, l]) => l);
    if (fali.length) {
      setGreska(`Upišite još ${fali.join(" i ")}.`);
      return;
    }
    const god = parseInt(f.godiste, 10);
    try {
      await dodajVozilo(k.id, { ...f, godiste: Number.isFinite(god) ? god : null });
    } catch (e) {
      setGreska(String(e));
      return;
    }
    osvjezi();
    onZatvori();
    toast(`${f.registracija.trim().toUpperCase()} je dodano kod ${k.ime}.`);
  }

  return (
    <div className={s.panel} style={{ padding: "16px 18px 18px" }}>
      <span className={s.panelNaslov}>Novo vozilo za {k.ime}</span>
      <PoljaForme
        polja={POLJA_VOZILA}
        vrijednosti={f}
        onChange={(p, val) => setF({ ...f, [p]: val })}
        kolone="150px minmax(0,1fr) 90px minmax(0,1fr)"
      />
      {greska && <span className="greska-tekst">{greska}</span>}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="dugme-primarno" onClick={sacuvaj}>Dodaj vozilo</button>
        <button className="dugme-sekundarno" onClick={onZatvori}>Odustani</button>
      </div>
    </div>
  );
}
