import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState, type ReactNode } from "react";
import { useToast } from "../app/Toast";
import { Ikona, type ImeIkone } from "../components/Ikona";
import {
  ciframaKoda,
  noviKodOporavka,
  sacuvajPostavke,
  usePostavke,
  type Firma,
  type VelicinaSlova,
} from "../data/postavke";
import {
  hashLozinke,
  listaKopija,
  listaStampaca,
  napraviKopiju,
  OPIS_KOPIJE,
  provjeriLozinku,
  stampajStranicu,
  zadaniFolderKopija,
  type Kopija,
  type Stampac,
} from "../data/sistem";
import { vratiPodatkeIzKopije } from "../data/kopije";
import { sljedeciBrojFakture } from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { isoDatum } from "../lib/format";

const NA_WINDOWSU = navigator.userAgent.includes("Windows");

export function Postavke() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 26, maxWidth: 940 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <h1>Postavke</h1>
        <span style={{ fontSize: 15, color: "var(--prigusen)" }}>Promjene se čuvaju odmah.</span>
      </div>
      <PodaciOServisu />
      <SekcijaFaktura />
      <SekcijaObavijesti />
      <SekcijaVelicinaSlova />
      <SekcijaStampac />
      <SekcijaLozinka />
      <SekcijaKopija />
    </div>
  );
}

// ───────────── Gradivni elementi ─────────────

function Sekcija({ naslov, opis, children }: { naslov: string; opis?: string; children: ReactNode }) {
  return (
    <section style={{ display: "grid", gridTemplateColumns: "230px minmax(0,1fr)", gap: 30, paddingTop: 22, borderTop: "1px solid var(--ivica)" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <h2 style={{ fontSize: 22 }}>{naslov}</h2>
        {opis && <span style={{ fontSize: 14, color: "var(--prigusen)" }}>{opis}</span>}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>{children}</div>
    </section>
  );
}

function Red({ naslov, opis, children }: { naslov: string; opis?: string; children?: ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 20 }}>
      <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
        <span style={{ fontSize: 15.5, fontWeight: 600 }}>{naslov}</span>
        {opis && <span style={{ fontSize: 14, color: "var(--prigusen)", overflowWrap: "anywhere" }}>{opis}</span>}
      </span>
      {children}
    </div>
  );
}

function RadioKartica({ izabrana, naslov, opis, onClick }: { izabrana: boolean; naslov: string; opis: string; onClick: () => void }) {
  return (
    <button
      role="radio"
      aria-checked={izabrana}
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        minHeight: 50,
        padding: "8px 14px",
        border: `1px solid ${izabrana ? "var(--bakar-ivica)" : "var(--ivica-input)"}`,
        borderRadius: 8,
        background: izabrana ? "var(--bakar-bg-2)" : "var(--kartica)",
        textAlign: "left",
        cursor: "pointer",
        color: "var(--tekst)",
      }}
    >
      <span
        style={{
          width: 20,
          height: 20,
          flex: "none",
          borderRadius: 10,
          border: `1.5px solid ${izabrana ? "var(--bakar)" : "#BFB4A2"}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <span style={{ width: 10, height: 10, borderRadius: 5, background: "var(--bakar)", opacity: izabrana ? 1 : 0 }} />
      </span>
      <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
        <span style={{ fontSize: 15, fontWeight: 600 }}>{naslov}</span>
        <span style={{ fontSize: 13.5, color: "var(--prigusen)", overflowWrap: "anywhere" }}>{opis}</span>
      </span>
    </button>
  );
}

function Prekidac({ ukljucen, onClick, labela }: { ukljucen: boolean; onClick: () => void; labela: string }) {
  return (
    <button
      role="switch"
      aria-checked={ukljucen}
      aria-label={labela}
      onClick={onClick}
      style={{
        width: 46,
        height: 26,
        flex: "none",
        border: "none",
        borderRadius: 13,
        background: ukljucen ? "var(--bakar)" : "var(--prekidac-off)",
        position: "relative",
        cursor: "pointer",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 3,
          left: ukljucen ? 23 : 3,
          width: 20,
          height: 20,
          borderRadius: 10,
          background: "#fff",
          boxShadow: "0 1px 2px rgba(0,0,0,.2)",
          transition: "left .15s",
        }}
      />
    </button>
  );
}

function DugmeIkona({ ikona, children, onClick, primarno, disabled }: { ikona: ImeIkone; children: ReactNode; onClick: () => void; primarno?: boolean; disabled?: boolean }) {
  return (
    <button
      className={primarno ? "dugme-primarno" : "dugme-sekundarno"}
      onClick={onClick}
      disabled={disabled}
      style={{ display: "inline-flex", alignItems: "center", gap: 8, flex: "none", fontSize: primarno ? 15 : 14.5, height: primarno ? 42 : 40 }}
    >
      <Ikona ime={ikona} velicina={16} />
      {children}
    </button>
  );
}

const panel = {
  display: "flex",
  flexDirection: "column",
  gap: 12,
  padding: "16px 18px",
  border: "1px solid var(--ivica-dugme)",
  borderRadius: 10,
  background: "var(--red-hover)",
} as const;

// ───────────── 1. Podaci o servisu ─────────────

const POLJA_FIRME: [keyof Firma, string, boolean][] = [
  ["naziv", "Naziv servisa", true],
  ["adresa", "Adresa", true],
  ["telefon", "Telefon", false],
  ["mjesto", "Mjesto izdavanja faktura", false],
  ["id_broj", "ID broj", false],
  ["ziro", "Žiro račun", false],
];

function PodaciOServisu() {
  const p = usePostavke();
  const toast = useToast();
  const [f, setF] = useState<Firma>(p.firma);
  // Samo kad se podaci firme stvarno promijene (ne pri svakom ponovnom učitavanju postavki,
  // inače bi se izgubilo ono što korisnik upravo kuca).
  const sacuvana = JSON.stringify(p.firma);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setF(p.firma), [sacuvana]);

  // Čuva se kad korisnik izađe iz polja (ne na svaki pritisak tipke).
  async function sacuvaj() {
    if (JSON.stringify(f) === JSON.stringify(p.firma)) return;
    await sacuvajPostavke({ firma: f });
    toast("Podaci o servisu su sačuvani.");
  }

  return (
    <Sekcija naslov="Podaci o servisu" opis="Ispisuju se u zaglavlju svake fakture.">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 14 }}>
        {POLJA_FIRME.map(([k, labela, siroko]) => (
          <label key={k} className="labelaPolja" style={{ gridColumn: siroko ? "span 2" : "auto" }}>
            <span>{labela}</span>
            <input className="polje" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} onBlur={sacuvaj} />
          </label>
        ))}
      </div>
    </Sekcija>
  );
}

// ───────────── 2. Faktura ─────────────

function SekcijaFaktura() {
  const { podaci: broj } = useUpit(() => sljedeciBrojFakture());
  return (
    <Sekcija naslov="Faktura">
      <Red naslov="Sljedeći broj fakture" opis="Brojevi idu redom i počinju od 001 svake godine.">
        <span className="broj" style={{ fontFamily: "var(--font-naslov)", fontSize: 22, fontWeight: 500 }}>{broj ?? ""}</span>
      </Red>
    </Sekcija>
  );
}

// ───────────── 3. Obavijesti ─────────────

function SekcijaObavijesti() {
  const p = usePostavke();
  const toast = useToast();
  const [dana, setDana] = useState(String(p.dana_prije));
  useEffect(() => setDana(String(p.dana_prije)), [p.dana_prije]);

  async function sacuvaj() {
    const n = parseInt(dana, 10);
    if (!Number.isFinite(n) || n < 0 || n > 90) {
      toast("Upišite broj dana od 0 do 90.");
      setDana(String(p.dana_prije));
      return;
    }
    if (n !== p.dana_prije) await sacuvajPostavke({ dana_prije: n });
  }

  return (
    <Sekcija naslov="Obavijesti">
      <Red naslov="Kada klijent dolazi na red" opis="Toliko dana prije roka pojavi se na Pregledu za poziv.">
        <span style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 15, color: "var(--tekst-2)", flex: "none" }}>
          <input
            className="polje"
            style={{ width: 70, textAlign: "right" }}
            inputMode="numeric"
            value={dana}
            onChange={(e) => setDana(e.target.value)}
            onBlur={sacuvaj}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          dana prije
        </span>
      </Red>
    </Sekcija>
  );
}

// ───────────── 4. Veličina slova ─────────────

const VELICINE: [VelicinaSlova, string, number][] = [
  ["normalna", "Normalna", 14],
  ["veca", "Veća", 16],
  ["najveca", "Najveća", 18],
];

function SekcijaVelicinaSlova() {
  const p = usePostavke();
  return (
    <Sekcija naslov="Veličina slova">
      <Red naslov="Koliko krupno da bude sve na ekranu" opis="Mijenja se odmah, u cijeloj aplikaciji.">
        <div style={{ display: "flex", gap: 3, padding: 3, height: 46, width: 340, flex: "none", border: "1px solid var(--ivica-input)", borderRadius: 8, background: "#fff" }}>
          {VELICINE.map(([k, l, fs]) => {
            const a = p.velicina_slova === k;
            return (
              <button
                key={k}
                onClick={() => sacuvajPostavke({ velicina_slova: k })}
                aria-pressed={a}
                style={{
                  flex: 1,
                  border: "none",
                  borderRadius: 6,
                  background: a ? "var(--tekst)" : "transparent",
                  color: a ? "var(--sidebar)" : "var(--tekst-2)",
                  fontSize: fs,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {l}
              </button>
            );
          })}
        </div>
      </Red>
    </Sekcija>
  );
}

// ───────────── 5. Štampač ─────────────

const STANJE_STAMPACA: Record<Stampac["stanje"], string> = {
  spreman: "povezan",
  stampa: "povezan, trenutno štampa",
  pauziran: "pauziran",
  offline: "nije povezan",
  nepoznato: "povezan",
};

function SekcijaStampac() {
  const p = usePostavke();
  const toast = useToast();
  const [stampaci, setStampaci] = useState<Stampac[] | null>(null);
  const [trazi, setTrazi] = useState(false);
  const [probna, setProbna] = useState(false);

  async function potrazi() {
    setTrazi(true);
    try {
      setStampaci(await listaStampaca());
    } catch (e) {
      toast(String(e));
      setStampaci([]);
    } finally {
      setTrazi(false);
    }
  }
  useEffect(() => void potrazi(), []);

  const povezani = (stampaci ?? []).filter((s) => s.stanje !== "offline");
  const nepovezani = (stampaci ?? []).filter((s) => s.stanje === "offline");
  // Pri prvom pokretanju izabran je zadani štampač sistema.
  const izabran = p.stampac && povezani.some((s) => s.sistemski_naziv === p.stampac)
    ? p.stampac
    : povezani.find((s) => s.zadani)?.sistemski_naziv ?? null;

  function probnaStranica() {
    setProbna(true);
    // Pričekaj da se probna stranica iscrta, pa otvori prozor za štampu.
    setTimeout(async () => {
      const r = await stampajStranicu(izabran);
      setProbna(false);
      if ("greska" in r) toast(r.greska);
      else if (r.nacin === "direktno") toast(`Probna stranica je poslana na štampač${izabran ? ` ${izabran}` : ""}.`);
    }, 50);
  }

  return (
    <Sekcija naslov="Štampač">
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <span style={{ fontSize: 14, color: "var(--prigusen)" }}>
            {stampaci === null ? "Tražim štampače…" : povezani.length ? "Na koji štampač idu fakture:" : "Nije pronađen nijedan povezan štampač."}
          </span>
          <button className="dugme-sekundarno" style={{ height: 36, padding: "0 13px", fontSize: 14, flex: "none" }} onClick={potrazi} disabled={trazi}>
            {trazi ? "Tražim štampače…" : "Potraži ponovo"}
          </button>
        </div>
        {povezani.map((s) => (
          <RadioKartica
            key={s.sistemski_naziv}
            izabrana={s.sistemski_naziv === izabran}
            naslov={s.naziv}
            opis={[
              `● ${STANJE_STAMPACA[s.stanje]}`,
              s.zadani ? `zadani u ${NA_WINDOWSU ? "Windowsu" : "sistemu"}` : "",
              s.sistemski_naziv === izabran ? "izabran" : "",
            ].filter(Boolean).join(" · ")}
            onClick={() => sacuvajPostavke({ stampac: s.sistemski_naziv })}
          />
        ))}
        {nepovezani.length > 0 && (
          <span style={{ fontSize: 13.5, color: "var(--labela)" }}>
            Nije povezan: {nepovezani.map((s) => s.naziv).join(", ")}. Uključite ga pa kliknite „Potraži ponovo“.
          </span>
        )}
        <div style={{ marginTop: 4 }}>
          <DugmeIkona ikona="printer" onClick={probnaStranica}>Odštampaj probnu stranicu</DugmeIkona>
        </div>
      </div>
      {probna && (
        <div className="faktura-a4 samo-stampa" style={{ width: 620, minHeight: 877, padding: 46, flexDirection: "column", gap: 16, background: "#fff" }}>
          <img src="/assets/logo-svijetli.png" alt="" style={{ width: 150 }} />
          <span style={{ fontFamily: "var(--font-naslov)", fontSize: 28 }}>Probna stranica</span>
          <span style={{ fontSize: 12 }}>Ako vidite ovu stranicu, štampač radi i fakture će se štampati ispravno.</span>
          <span style={{ fontSize: 12 }}>{p.firma.naziv} · {isoDatum().split("-").reverse().join(".")}</span>
        </div>
      )}
    </Sekcija>
  );
}

// ───────────── 6. Lozinka ─────────────

function SekcijaLozinka() {
  const p = usePostavke();
  const toast = useToast();
  const [forma, setForma] = useState<{ sadasnja: string; nova: string; ponovo: string } | null>(null);
  const [greska, setGreska] = useState("");
  /** Novi kod za oporavak — prikazuje se samo jednom, dok ga korisnik ne zapiše. */
  const [noviKod, setNoviKod] = useState<string | null>(null);
  const imaLozinku = !!p.lozinka_hash;

  async function napraviKod() {
    const kod = noviKodOporavka();
    await sacuvajPostavke({ kod_oporavka_hash: await hashLozinke(ciframaKoda(kod)) });
    setNoviKod(kod);
  }

  async function sacuvaj() {
    if (!forma) return;
    if (imaLozinku && !(await provjeriLozinku(forma.sadasnja, p.lozinka_hash!))) return setGreska("Sadašnja lozinka nije tačna.");
    if (forma.nova.length < 4) return setGreska("Nova lozinka mora imati najmanje 4 znaka.");
    if (forma.nova !== forma.ponovo) return setGreska("Nove lozinke se ne slažu.");
    const hash = await hashLozinke(forma.nova);
    await sacuvajPostavke({ lozinka_hash: hash, trazi_lozinku: true });
    setForma(null);
    setGreska("");
    toast(imaLozinku ? "Lozinka je promijenjena." : "Lozinka je postavljena.");
    if (!imaLozinku || !p.kod_oporavka_hash) await napraviKod();
  }

  type PoljeLozinke = keyof NonNullable<typeof forma>;
  const polja: [PoljeLozinke, string][] = [
    ...(imaLozinku ? [["sadasnja", "Sadašnja lozinka"] as [PoljeLozinke, string]] : []),
    ["nova", "Nova lozinka"],
    ["ponovo", "Ponovite novu"],
  ];

  return (
    <Sekcija naslov="Lozinka">
      <Red
        naslov="Traži lozinku pri pokretanju"
        opis={imaLozinku ? "Kad je uključeno, aplikacija se otvara tek nakon lozinke." : "Važi kad postavite lozinku (ispod)."}
      >
        <Prekidac
          labela="Traži lozinku pri pokretanju"
          ukljucen={p.trazi_lozinku}
          onClick={() => sacuvajPostavke({ trazi_lozinku: !p.trazi_lozinku })}
        />
      </Red>
      <Red
        naslov={imaLozinku ? "Promijeni lozinku" : "Lozinka nije postavljena"}
        opis="Najmanje 4 znaka. Zapišite je negdje na sigurno."
      >
        {!forma && (
          <DugmeIkona ikona="lock" onClick={() => setForma({ sadasnja: "", nova: "", ponovo: "" })}>
            {imaLozinku ? "Promijeni lozinku…" : "Postavi lozinku…"}
          </DugmeIkona>
        )}
      </Red>
      {forma && (
        <div style={panel}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 12 }}>
            {polja.map(([k, l], i) => (
              <label key={k} className="labelaPolja">
                <span>{l}</span>
                <input
                  type="password"
                  className="polje"
                  autoFocus={i === 0}
                  value={forma[k]}
                  onChange={(e) => setForma({ ...forma, [k]: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && sacuvaj()}
                />
              </label>
            ))}
          </div>
          {greska && <span className="greska-tekst">{greska}</span>}
          <div style={{ display: "flex", gap: 8 }}>
            <button className="dugme-primarno" onClick={sacuvaj}>Sačuvaj lozinku</button>
            <button className="dugme-sekundarno" onClick={() => { setForma(null); setGreska(""); }}>Odustani</button>
          </div>
        </div>
      )}
      {noviKod && (
        <div style={{ ...panel, background: "var(--bakar-bg)", borderColor: "var(--bakar-ivica)" }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>Kod za oporavak</span>
          <span style={{ fontFamily: "var(--font-tablica)", fontSize: 30, letterSpacing: ".08em" }} aria-label="Kod za oporavak">
            {noviKod}
          </span>
          <span style={{ fontSize: 14, color: "var(--tekst-2)" }}>
            Zapišite ovaj kod i čuvajte ga odvojeno od računara. Ako zaboravite lozinku, na ekranu za prijavu kliknite
            „Zaboravili ste lozinku?“ i upišite ovaj kod. Kod se više neće prikazati.
          </span>
          <div>
            <button className="dugme-primarno" onClick={() => setNoviKod(null)}>Zapisao sam</button>
          </div>
        </div>
      )}
      {imaLozinku && !noviKod && (
        <Red
          naslov="Kod za oporavak"
          opis={p.kod_oporavka_hash ? "Napravljen. Ako ste ga izgubili, napravite novi (stari prestaje važiti)." : "Nije napravljen — bez njega se zaboravljena lozinka teško uklanja."}
        >
          <DugmeIkona ikona="lock" onClick={napraviKod}>
            {p.kod_oporavka_hash ? "Napravi novi kod…" : "Napravi kod…"}
          </DugmeIkona>
        </Red>
      )}
      <Red
        naslov={p.zapamcen_racunar ? "Ovaj računar je zapamćen" : "Ovaj računar nije zapamćen"}
        opis={p.zapamcen_racunar ? "Na ovom računaru se ne traži lozinka." : "Lozinka se traži pri svakom pokretanju."}
      >
        {p.zapamcen_racunar && (
          <button
            className="dugme-sekundarno"
            style={{ height: 40, fontSize: 14.5, flex: "none" }}
            onClick={async () => {
              await sacuvajPostavke({ zapamcen_racunar: false });
              toast("Sljedeći put će se tražiti lozinka.");
            }}
          >
            Zaboravi ovaj računar
          </button>
        )}
      </Red>
    </Sekcija>
  );
}

// ───────────── 7. Rezervna kopija ─────────────

/** "2026-11-28 08:12" → "danas u 08:12" / "jučer u 18:40" / "23.11.2026. u 18:35" */
function kadaJe(vrijeme: string): string {
  const [datum, sat] = vrijeme.split(" ");
  const danas = new Date();
  const jucer = new Date(danas.getTime() - 86_400_000);
  if (datum === isoDatum(danas)) return `danas u ${sat}`;
  if (datum === isoDatum(jucer)) return `jučer u ${sat}`;
  return `${datum.split("-").reverse().join(".")}. u ${sat}`;
}

function SekcijaKopija() {
  const p = usePostavke();
  const toast = useToast();
  const { podaci: lista } = useUpit(listaKopija);
  const kopije = lista?.glavne ?? [];
  const { podaci: zadaniFolder = "" } = useUpit(zadaniFolderKopija);
  const [radi, setRadi] = useState(false);
  const [vracanje, setVracanje] = useState<string | null>(null);
  const [mjesto, setMjesto] = useState<{ vrsta: "zadano" | "drugo"; putanja: string } | null>(null);
  const zadnjaUsb = lista?.usb?.[0];

  const folder = p.folder_kopija || zadaniFolder;
  const zadnja = kopije[0];

  async function napraviSada() {
    setRadi(true);
    try {
      const k = await napraviKopiju("rucna");
      osvjezi();
      toast(
        k.usb === true
          ? "Kopija je napravljena na računaru i na USB stiku."
          : k.usb === false
            ? "Kopija je napravljena na računaru. USB stik nije priključen."
            : "Kopija je napravljena.",
      );
    } catch (e) {
      toast(String(e));
    } finally {
      setRadi(false);
    }
  }

  async function vrati() {
    if (!vracanje) return;
    setRadi(true);
    try {
      const iPostavke = await vratiPodatkeIzKopije(vracanje);
      setVracanje(null);
      toast(iPostavke ? "Podaci i postavke su vraćeni iz kopije." : "Podaci su vraćeni iz kopije.");
    } catch (e) {
      toast(String(e));
    } finally {
      setRadi(false);
    }
  }

  async function odaberiFajl() {
    const izbor = await open({
      title: "Odaberite kopiju (npr. sa USB stika)",
      directory: false,
      multiple: false,
      defaultPath: p.folder_kopija_usb ?? undefined,
      filters: [{ name: "Kopija servisne knjige", extensions: ["db"] }],
    });
    if (typeof izbor === "string") setVracanje(izbor);
  }

  async function odaberiUsb() {
    const izbor = await open({ directory: true, title: "Odaberite folder na USB stiku" });
    if (typeof izbor !== "string") return;
    await sacuvajPostavke({ folder_kopija_usb: izbor });
    try {
      const k = await napraviKopiju("rucna");
      osvjezi();
      toast(k.usb ? "USB stik je podešen i kopija je napravljena na njemu." : "USB folder je sačuvan, ali kopija na njega nije uspjela.");
    } catch (e) {
      toast(String(e));
    }
  }

  async function odaberiFolder() {
    const izbor = await open({ directory: true, title: "Odaberite folder za kopije" });
    if (typeof izbor === "string") setMjesto({ vrsta: "drugo", putanja: izbor });
  }

  async function sacuvajMjesto() {
    if (!mjesto) return;
    if (mjesto.vrsta === "drugo" && !mjesto.putanja) return toast("Odaberite folder.");
    await sacuvajPostavke({ folder_kopija: mjesto.vrsta === "zadano" ? null : mjesto.putanja });
    setMjesto(null);
    toast("Mjesto za kopije je sačuvano.");
  }

  return (
    <Sekcija naslov="Rezervna kopija">
      <Red naslov={`Zadnja kopija: ${zadnja ? kadaJe(zadnja.vrijeme) : "još nema"}`} opis={folder}>
        <div style={{ display: "flex", gap: 8, flex: "none" }}>
          <DugmeIkona ikona="upload" onClick={() => (kopije.length ? setVracanje(kopije[0].putanja) : odaberiFajl())}>
            Vrati iz kopije
          </DugmeIkona>
          <DugmeIkona ikona="download" primarno onClick={napraviSada} disabled={radi}>
            Napravi kopiju sada
          </DugmeIkona>
        </div>
      </Red>

      {vracanje && (
        <div style={{ ...panel, gap: 10 }}>
          <span style={{ fontSize: 15.5, fontWeight: 600 }}>Iz koje kopije da vratim podatke?</span>
          {!kopije.some((k) => k.putanja === vracanje) && (
            <RadioKartica izabrana naslov="Kopija iz drugog foldera" opis={vracanje} onClick={() => undefined} />
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 330, overflow: "auto" }}>
            {kopije.map((k: Kopija) => (
              <RadioKartica
                key={k.putanja}
                izabrana={k.putanja === vracanje}
                naslov={kadaJe(k.vrijeme).replace(/^./, (c) => c.toUpperCase())}
                opis={OPIS_KOPIJE[k.vrsta] ?? k.vrsta}
                onClick={() => setVracanje(k.putanja)}
              />
            ))}
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "12px 14px",
              border: "1px solid var(--crveno-ivica)",
              borderRadius: 8,
              background: "var(--crveno-bg)",
              fontSize: 14.5,
              color: "var(--tekst-2)",
            }}
          >
            <Ikona ime="alert" velicina={17} style={{ color: "var(--crveno)" }} />
            Sve što je upisano poslije te kopije biće izgubljeno. Prije vraćanja automatski se pravi kopija trenutnog stanja.
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="dugme-primarno" style={{ background: "var(--crveno)" }} onClick={vrati} disabled={radi}>
              Vrati ovu kopiju
            </button>
            <button className="dugme-sekundarno" onClick={odaberiFajl}>Druga kopija (npr. sa USB stika)…</button>
            <button className="dugme-sekundarno" onClick={() => setVracanje(null)}>Odustani</button>
          </div>
        </div>
      )}

      <Red
        naslov="Kopija i na USB stiku"
        opis={
          p.folder_kopija_usb
            ? `${p.folder_kopija_usb} · ${lista?.usb_dostupan ? "priključen" : "nije priključen — kopija se napravi sama čim ga priključite (provjera svake minute)"}${zadnjaUsb ? ` · zadnja ${kadaJe(zadnjaUsb.vrijeme)}` : ""}`
            : "Nije podešeno. Ako se računar pokvari, podaci se vraćaju sa USB stika na novom računaru."
        }
      >
        <div style={{ display: "flex", gap: 8, flex: "none" }}>
          {p.folder_kopija_usb && (
            <button
              className="dugme-sekundarno"
              style={{ height: 40, fontSize: 14.5 }}
              onClick={async () => {
                await sacuvajPostavke({ folder_kopija_usb: null });
                toast("Kopije se više ne prave na USB stik.");
              }}
            >
              Ukloni
            </button>
          )}
          <DugmeIkona ikona="folder" onClick={odaberiUsb}>
            {p.folder_kopija_usb ? "Promijeni…" : "Odaberi folder na USB-u…"}
          </DugmeIkona>
        </div>
      </Red>
      <span style={{ fontSize: 14, color: "var(--labela)", marginTop: -4 }}>
        Svaka izmjena (servis, uplata…) je u bazi čim je sačuvate. Rezervna kopija se pravi sama: odmah nakon svake
        izmjene, pri pokretanju i pri zatvaranju, a na USB stik i čim ga priključite. Čuva se zadnjih 20 kopija, po jedna za svaki dan unazad 60 dana i po jedna za svaki
        mjesec zauvijek. U kopiji su i podaci firme i lozinka, pa se na novom računaru vrati sve odjednom.
      </span>

      <Red naslov="Gdje čuvati kopije" opis="Glavni folder za kopije na ovom računaru.">
        {!mjesto && (
          <DugmeIkona
            ikona="folder"
            onClick={() => setMjesto(p.folder_kopija ? { vrsta: "drugo", putanja: p.folder_kopija } : { vrsta: "zadano", putanja: "" })}
          >
            Promijeni…
          </DugmeIkona>
        )}
      </Red>
      {mjesto && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <RadioKartica
            izabrana={mjesto.vrsta === "zadano"}
            naslov={zadaniFolder || (NA_WINDOWSU ? "C:\\Servisna knjiga\\Kopije" : "Dokumenti/Servisna knjiga/Kopije")}
            opis="na ovom računaru"
            onClick={() => setMjesto({ vrsta: "zadano", putanja: "" })}
          />
          <RadioKartica
            izabrana={mjesto.vrsta === "drugo"}
            naslov="Drugi folder…"
            opis="USB disk, Google Drive ili bilo koji folder na računaru"
            onClick={() => (mjesto.vrsta === "drugo" ? undefined : odaberiFolder())}
          />
          {mjesto.vrsta === "drugo" && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "10px 12px 10px 14px",
                border: "1px dashed var(--ivica-isprekidana)",
                borderRadius: 8,
                background: "var(--kartica)",
              }}
            >
              <Ikona ime="folder" velicina={18} style={{ color: "var(--bakar-hover)" }} />
              <span style={{ flex: 1, minWidth: 0, fontSize: 15, color: mjesto.putanja ? "var(--tekst)" : "var(--labela)", overflowWrap: "anywhere" }}>
                {mjesto.putanja || "Folder još nije odabran"}
              </span>
              <button className="dugme-sekundarno" style={{ height: 40, fontSize: 14.5, flex: "none" }} onClick={odaberiFolder}>
                Odaberi folder…
              </button>
            </div>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
            <button className="dugme-primarno" onClick={sacuvajMjesto}>Sačuvaj mjesto</button>
            <button className="dugme-sekundarno" onClick={() => setMjesto(null)}>Odustani</button>
          </div>
        </div>
      )}
    </Sekcija>
  );
}
