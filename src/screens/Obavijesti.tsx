import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Tablica } from "../components/Tablica";
import { usePostavke } from "../data/postavke";
import { useToast } from "../app/Toast";
import {
  labelaPoziva, obrisiPodsjetnik, obrisiPodsjetnike, podsjetnici, upisiPoziv, vratiBrisanjePodsjetnika,
  zadnjeBrisanjePodsjetnika, type Poziv,
} from "../data/upiti";
import { isoDatum, mnozina } from "../lib/format";
import { osvjezi, useUpit } from "../data/useUpit";
import s from "./Lista.module.css";

const KOLONE = "170px minmax(0,1fr) minmax(0,1fr) 130px 210px";

/** „05.11.2026 · kasni 20 dana“ → ["05.11.2026", "kasni 20 dana"] */
function podijeliRok(opis: string): [string, string] {
  const i = opis.indexOf(" · ");
  return i < 0 ? [opis, ""] : [opis.slice(0, i), opis.slice(i + 3)];
}

export function Obavijesti() {
  const navigate = useNavigate();
  const { dana_prije } = usePostavke();
  const { podaci: svi = [] } = useUpit(() => podsjetnici(dana_prije, new Date(), true), [dana_prije]);
  const { podaci: zadnje } = useUpit(zadnjeBrisanjePodsjetnika);
  const toast = useToast();

  // Broj na zvonu u meniju = „treba nazvati sada“ (isto pravilo kao u Shell.tsx).
  const trebaNazvati = svi.filter((p) => p.grupa !== "kasnije" && !p.rezultat).length;
  const vecZvani = svi.filter((p) => p.rezultat).length;
  const rokDolazi = svi.filter((p) => p.grupa === "kasnije" && !p.rezultat).length;

  // Grupe kao na Pregledu: „Kasne“ i „Na red“ su samo oni koje tek treba zvati (isti brojevi kao
  // kartice na Pregledu i zvono); već zvani (Ne treba mu, Dolazi, Za mjesec…) su u svojoj grupi.
  const nezvani = svi.filter((p) => !p.rezultat);
  const grupe = [
    { naslov: "Kasne sa servisom", boja: "var(--crveno)", redovi: nezvani.filter((p) => p.grupa === "kasni") },
    {
      naslov: `Na red u narednih ${dana_prije} ${dana_prije === 1 ? "dan" : "dana"}`,
      boja: "var(--tekst)",
      redovi: nezvani.filter((p) => p.grupa === "uskoro"),
    },
    { naslov: "Već zvani ili urađeni danas", boja: "var(--zeleno)", redovi: svi.filter((p) => p.rezultat) },
    { naslov: "Kasnije (rok tek dolazi)", boja: "var(--tekst)", redovi: nezvani.filter((p) => p.grupa === "kasnije") },
  ];

  return (
    <div className={s.ekran} style={{ gap: 26 }}>
      <div className={s.naslovBlok}>
        <h1>Obavijesti</h1>
        <span className={s.podnaslov}>
          Podsjetnike knjiga pravi sama kad upišete servis. Pozive označavate na Pregledu. Podsjetnik koji više ne
          treba (npr. klijent ne dolazi) obrišite — ostaje zapisan u historiji vozila.
        </span>
      </div>

      {svi.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <div aria-label="Brojevi obavijesti" style={{ display: "flex", gap: 8, flexWrap: "wrap", flex: 1 }}>
            <Broj labela="Treba nazvati sada" n={trebaNazvati} jako pomoc="Ovaj broj je na zvonu u meniju: kasne ili su na red, a još nisu zvani." />
            <Broj labela="Već zvani ili urađeni" n={vecZvani} pomoc="Rekli su „Ne treba mu“, „Dolazi“, „Zvati za mjesec“, nisu se javili — ili je servis upisan danas." />
            <Broj labela="Rok tek dolazi" n={rokDolazi} pomoc={`Rok je za više od ${dana_prije} dana — još ih ne treba zvati.`} />
            <Broj labela="Ukupno" n={svi.length} />
          </div>
          <ObrisiSve svi={svi} />
        </div>
      )}

      {zadnje && zadnje.kada.slice(0, 10) === isoDatum() && (
        <div
          role="note"
          style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", border: "1px solid var(--ivica)", borderRadius: 10, background: "var(--razdjelnik)", fontSize: 15 }}
        >
          <span style={{ flex: 1 }}>
            Danas u {zadnje.kada.slice(11, 16)} obrisano: <b>{zadnje.n} {mnozina(zadnje.n, "podsjetnik", "podsjetnika", "podsjetnika")}</b>.
            Ostali su u historiji vozila.
          </span>
          <button
            className="dugme-sekundarno"
            style={{ height: 34, fontSize: 14, padding: "0 12px" }}
            onClick={async () => {
              try {
                await vratiBrisanjePodsjetnika(zadnje.kada);
              } catch (e) {
                return toast(String(e));
              }
              osvjezi();
              toast(`Vraćeno ${zadnje.n} ${mnozina(zadnje.n, "podsjetnik", "podsjetnika", "podsjetnika")}.`);
            }}
          >
            Vrati {zadnje.n > 1 ? "sve" : ""}
          </button>
        </div>
      )}

      {svi.length === 0 && (
        <div className={s.prazno} style={{ border: "1px solid var(--ivica)", borderRadius: 10 }}>
          Nema podsjetnika. Pojaviće se kad upišete servis sa stavkom koja ima rok (npr. zamjena ulja).
        </div>
      )}

      {grupe
        .filter((g) => g.redovi.length > 0)
        .map((g) => (
          <div key={g.naslov} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <span style={{ display: "flex", gap: 8, fontSize: 14.5, fontWeight: 600, color: g.boja }}>
              {g.naslov}
              <span style={{ color: "var(--labela)", fontWeight: 500 }}>{g.redovi.length}</span>
            </span>
            <div className={s.tabela}>
              {g.redovi.map((p) => (
                <Red key={p.id} p={p} onKlik={() => navigate(`/vozilo/${p.vozilo_id}`)} />
              ))}
            </div>
          </div>
        ))}
    </div>
  );
}

function Broj({ labela, n, jako, pomoc }: { labela: string; n: number; jako?: boolean; pomoc?: string }) {
  return (
    <span
      title={pomoc}
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 7,
        padding: "7px 13px",
        border: `1px solid ${jako ? "var(--bakar-ivica)" : "var(--ivica)"}`,
        borderRadius: 9,
        background: jako ? "var(--bakar-bg)" : "var(--kartica)",
        fontSize: 14,
        color: "var(--prigusen)",
      }}
    >
      {labela}
      <b style={{ fontSize: 17, color: jako ? "var(--bakar-hover)" : "var(--tekst)" }}>{n}</b>
    </span>
  );
}

type Izbor = "netreba" | "kasne" | "sve";

/** „Obriši sve…“: izbor šta se briše, pa još jedna potvrda. Poslije se može „Vrati sve“. */
function ObrisiSve({ svi }: { svi: Poziv[] }) {
  const toast = useToast();
  const [korak, setKorak] = useState<null | "izbor" | "potvrda">(null);
  const [izbor, setIzbor] = useState<Izbor>("sve");
  const opcije: { kljuc: Izbor; labela: string; redovi: Poziv[] }[] = [
    { kljuc: "netreba", labela: "Samo one koji su rekli „Ne treba mu“", redovi: svi.filter((p) => p.rezultat === "netreba") },
    { kljuc: "kasne", labela: "Sve kojima je rok prošao (i već zvane)", redovi: svi.filter((p) => p.grupa === "kasni") },
    { kljuc: "sve", labela: "Sve obavijesti", redovi: svi },
  ];
  const izabrano = opcije.find((o) => o.kljuc === izbor)!;
  const n = izabrano.redovi.length;
  const podsjetnika = (x: number) => `${x} ${mnozina(x, "podsjetnik", "podsjetnika", "podsjetnika")}`;

  async function obrisi() {
    try {
      await obrisiPodsjetnike(izabrano.redovi.map((p) => p.id));
    } catch (e) {
      return toast(String(e));
    }
    setKorak(null);
    osvjezi();
    toast(`Obrisano ${podsjetnika(n)}. Ostali su u historiji vozila.`);
  }

  if (!korak)
    return (
      <button className="dugme-sekundarno" style={{ height: 38, fontSize: 14.5, color: "var(--crveno)" }} onClick={() => setKorak("izbor")}>
        Obriši sve…
      </button>
    );

  return (
    <div
      role="dialog"
      aria-label="Obriši obavijesti"
      style={{ flexBasis: "100%", display: "flex", flexDirection: "column", gap: 12, padding: "16px 18px", border: "1px solid var(--ivica-dugme)", borderRadius: 10, background: "var(--kartica)" }}
    >
      {korak === "izbor" ? (
        <>
          <span style={{ fontSize: 16, fontWeight: 600 }}>Koje obavijesti obrisati?</span>
          {opcije.map((o) => (
            <label key={o.kljuc} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 15, opacity: o.redovi.length ? 1 : 0.5 }}>
              <input type="radio" name="izbor-brisanja" checked={izbor === o.kljuc} disabled={!o.redovi.length} onChange={() => setIzbor(o.kljuc)} />
              {o.labela} <span style={{ color: "var(--labela)" }}>({o.redovi.length})</span>
            </label>
          ))}
          <div style={{ display: "flex", gap: 8 }}>
            <button className="dugme-primarno" style={{ background: "var(--crveno)" }} disabled={!n} onClick={() => setKorak("potvrda")}>
              Obriši {podsjetnika(n)}…
            </button>
            <button className="dugme-sekundarno" onClick={() => setKorak(null)}>Odustani</button>
          </div>
        </>
      ) : (
        <>
          <span style={{ fontSize: 16, fontWeight: 600, color: "var(--crveno)" }}>Sigurno obrisati {podsjetnika(n)}?</span>
          <span style={{ fontSize: 15, color: "var(--tekst-2)" }}>
            Nestaće iz Obavijesti, Pregleda i Termina. Ostaju u historiji svakog vozila („Obrisani podsjetnici“), a
            odmah poslije brisanja ih možete vratiti dugmetom „Vrati sve“.
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="dugme-primarno" style={{ background: "var(--crveno)" }} onClick={obrisi}>
              Da, obriši {podsjetnika(n)}
            </button>
            <button className="dugme-sekundarno" onClick={() => setKorak(null)}>Ne, odustani</button>
          </div>
        </>
      )}
    </div>
  );
}

function Red({ p, onKlik }: { p: Poziv; onKlik: () => void }) {
  const toast = useToast();
  const [pitaBrisanje, setPitaBrisanje] = useState(false);
  const [rok, pod] = podijeliRok(p.opisRoka);

  async function obrisi(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await obrisiPodsjetnik(p.id);
    } catch (err) {
      return toast(String(err));
    }
    osvjezi();
    toast(`Podsjetnik „${p.razlog}“ za ${p.ime} (${p.registracija || "bez tablica"}) je obrisan. Ostaje u historiji vozila.`);
  }
  const link = { border: "none", background: "transparent", padding: 0, fontSize: 13, cursor: "pointer", textDecoration: "underline" } as const;
  const malo = { height: 30, padding: "0 10px", fontSize: 13.5 } as const;
  // Upisan rezultat poziva (npr. „Ne treba mu“ greškom) može se poništiti i kasnije.
  const mozeVratiti = !!p.rezultat && p.rezultat !== "uradjeno";

  async function vratiNaZvanje(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await upisiPoziv(p.id, null);
    } catch (err) {
      return toast(String(err));
    }
    osvjezi();
    toast(`${p.ime} je vraćen na listu za zvanje.`);
  }
  const [stanje, boja] = p.rezultat
    ? [labelaPoziva(p.rezultat, p.datumPoziva, p.terminDatum), "var(--zeleno)"]
    : p.grupa === "kasnije"
      ? ["Čeka rok", "var(--labela)"]
      : ["Treba nazvati", "var(--bakar-hover)"];

  return (
    <div
      role="button"
      tabIndex={0}
      className={s.tr}
      style={{ gridTemplateColumns: KOLONE, minHeight: 58, padding: "9px 20px" }}
      onClick={onKlik}
      onKeyDown={(e) => e.key === "Enter" && onKlik()}
    >
      <span className={s.kolona}>
        <span className={s.jako}>{rok}</span>
        <span style={{ fontSize: 13.5, color: p.grupa === "kasni" ? "var(--crveno)" : "var(--labela)" }}>{pod}</span>
      </span>
      <span className={s.kolona}>
        <span className={s.jako}>{p.razlog}</span>
        <span className={s.vlasnik}>{p.model}</span>
      </span>
      <span className={s.kolona}>
        <span>{p.ime}</span>
        <span className={s.vlasnik}>{p.telefon || "nema broja telefona"}</span>
      </span>
      <span><Tablica reg={p.registracija} velicina="mala" /></span>
      {pitaBrisanje ? (
        <span
          style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 5 }}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <span style={{ fontSize: 13.5, color: "var(--tekst-2)", textAlign: "right" }}>Obrisati podsjetnik?</span>
          <span style={{ display: "flex", gap: 6 }}>
            <button className="dugme-primarno" style={{ ...malo, background: "var(--crveno)" }} onClick={obrisi}>
              Da, obriši
            </button>
            <button className="dugme-sekundarno" style={malo} onClick={() => setPitaBrisanje(false)}>Ne</button>
          </span>
        </span>
      ) : (
        <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
          <span style={{ textAlign: "right", fontSize: 14.5, fontWeight: 600, color: boja }}>{stanje}</span>
          <span style={{ display: "flex", gap: 12 }}>
            {mozeVratiti && (
              <button onClick={vratiNaZvanje} style={{ ...link, color: "var(--bakar)" }}>
                Vrati na zvanje
              </button>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                setPitaBrisanje(true);
              }}
              style={{ ...link, color: "var(--crveno)" }}
              aria-label={`Obriši podsjetnik ${p.razlog} za ${p.ime}`}
            >
              Obriši
            </button>
          </span>
        </span>
      )}
    </div>
  );
}
