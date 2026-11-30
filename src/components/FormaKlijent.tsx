import { useState } from "react";
import { dodajKlijenta } from "../data/komande";
import { klijentSaTelefonom } from "../data/upiti";

// Forma „Novi klijent i vozilo“ — README ekran 2 (Novi servis) i 5 (Klijenti).
// U Novom servisu je vozilo obavezno; u Klijentima je opcionalno.

export type PocetneVrijednosti = Partial<Record<Polje, string>>;
type Polje = "ime" | "telefon" | "adresa" | "registracija" | "model" | "godiste" | "sasija";

type Props = {
  voziloObavezno: boolean;
  pocetno?: PocetneVrijednosti;
  onSacuvano: (r: { klijent_id: number; vozilo_id: number | null; ime: string; registracija: string }) => void;
  onOdustani: () => void;
};

const RED_A: [Polje, string, string][] = [
  ["ime", "Ime i prezime ili firma", "npr. Amir Kovačević"],
  ["telefon", "Telefon", "06x xxx xxx"],
  ["adresa", "Adresa", "ulica i mjesto"],
];
const RED_B: [Polje, string, string][] = [
  ["registracija", "Registracija (ako ima)", "A12-B-345"],
  ["model", "Marka i model", "npr. VW Golf 6 1.9 TDI"],
  ["godiste", "Godište", "2012"],
  ["sasija", "Broj šasije (VIN)", "17 znakova"],
];

/** Prefill iz pretrage: ako upis sadrži cifru → registracija, inače ime (velika početna slova). */
export function prefillIzPretrage(q: string): PocetneVrijednosti {
  const t = q.trim();
  if (!t) return {};
  if (/\d/.test(t)) return { registracija: t.toUpperCase() };
  return { ime: t.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ") };
}

export function FormaKlijent({ voziloObavezno, pocetno = {}, onSacuvano, onOdustani }: Props) {
  const [v, setV] = useState<Record<Polje, string>>({
    ime: "", telefon: "", adresa: "", registracija: "", model: "", godiste: "", sasija: "",
    ...pocetno,
  });
  const [greska, setGreska] = useState("");
  const [snima, setSnima] = useState(false);
  /** Postojeći klijent sa istim telefonom (upozorenje na duplikat). */
  const [isti, setIsti] = useState<{ ime: string; telefon: string } | null>(null);
  /** Telefon za koji je korisnik potvrdio „Ipak dodaj novog klijenta“. */
  const [potvrdjenTelefon, setPotvrdjenTelefon] = useState<string | null>(null);

  const postavi = (p: Polje) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [p]: e.target.value });

  async function sacuvaj(potvrdjen = potvrdjenTelefon) {
    const saVozilom = voziloObavezno || !!v.registracija.trim() || !!v.model.trim();
    const potrebno: [Polje, string][] = [["ime", "ime"], ["telefon", "telefon"]];
    if (saVozilom) potrebno.push(["model", "marku i model"]);
    const fali = potrebno.filter(([p]) => !v[p].trim()).map(([, l]) => l);
    if (fali.length) {
      setGreska(`Upišite još ${fali.join(", ")}.`);
      return;
    }
    setSnima(true);
    try {
      if (potvrdjen !== v.telefon.trim()) {
        const k = await klijentSaTelefonom(v.telefon);
        if (k) {
          setIsti({ ime: k.ime, telefon: v.telefon.trim() });
          setGreska("");
          return;
        }
      }
      const god = parseInt(v.godiste, 10);
      const r = await dodajKlijenta({
        ime: v.ime,
        telefon: v.telefon,
        adresa: v.adresa,
        vozilo: saVozilom
          ? { registracija: v.registracija, model: v.model, godiste: Number.isFinite(god) ? god : null, sasija: v.sasija }
          : null,
      });
      onSacuvano({ ...r, ime: v.ime.trim(), registracija: v.registracija.trim().toUpperCase() });
    } catch (e) {
      setGreska(String(e));
    } finally {
      setSnima(false);
    }
  }

  const polje = ([p, labela, ph]: [Polje, string, string]) => (
    <label key={p} className="labelaPolja">
      <span>{labela}</span>
      <input className="polje" value={v[p]} onChange={postavi(p)} placeholder={ph} autoFocus={p === "ime" && !v.ime} />
    </label>
  );

  return (
    <div style={{ background: "var(--red-hover)", padding: "16px 18px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
        <span style={{ fontSize: 15.5, fontWeight: 600 }}>Novi klijent i vozilo</span>
        <span style={{ fontSize: 13.5, color: "var(--labela)" }}>
          {voziloObavezno ? "Registracija, godište i šasija nisu obavezni" : "Vozilo možete dodati i kasnije"}
        </span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.2fr) 160px minmax(0,1.3fr)", gap: 14 }}>
        {RED_A.map(polje)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "150px minmax(0,1fr) 90px minmax(0,1fr)", gap: 14 }}>
        {RED_B.map(polje)}
      </div>
      {greska && <span className="greska-tekst">{greska}</span>}
      {isti && isti.telefon === v.telefon.trim() && potvrdjenTelefon !== isti.telefon && (
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "10px 14px", borderRadius: 8, background: "var(--bakar-bg)", border: "1px solid var(--bakar-ivica)" }}>
          <span style={{ flex: 1, minWidth: 260, fontSize: 14.5, color: "var(--tekst-2)" }}>
            Telefon {isti.telefon} već ima <b>{isti.ime}</b>. Ako je to isti klijent, potražite ga u pretrazi i dodajte
            vozilo kod njega.
          </span>
          <button
            className="dugme-sekundarno"
            onClick={() => {
              setPotvrdjenTelefon(isti.telefon);
              sacuvaj(isti.telefon);
            }}
          >
            Ipak dodaj novog klijenta
          </button>
        </div>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="dugme-primarno" onClick={() => sacuvaj()} disabled={snima}>Dodaj i nastavi</button>
        <button className="dugme-sekundarno" onClick={onOdustani}>Odustani</button>
      </div>
    </div>
  );
}
