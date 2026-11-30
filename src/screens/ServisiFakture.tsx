import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useToast } from "../app/Toast";
import { Ikona } from "../components/Ikona";
import { Tablica } from "../components/Tablica";
import { Tabovi } from "../components/Tabovi";
import { MJESECI, PrometPoMjesecima } from "./PrometPoMjesecima";
import { upisiUplate } from "../data/komande";
import { NACIN_NA_FAKTURI, STATUS_FAKTURE, sviServisi, type ServisURedu } from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { fmtBrojFakture, fmtDatum, fmtKM, fmtKm, isoDatum, mnozina, parseBroj } from "../lib/format";
import { kljucServisa, odgovaraServisu } from "../lib/search";
import s from "./Lista.module.css";

type Tab = "servisi" | "dug" | "sve" | "placene" | "stornirane" | "mjeseci";
const TABOVI: Tab[] = ["servisi", "dug", "sve", "placene", "stornirane", "mjeseci"];

const KOLONE_S = "108px 120px minmax(0,1fr) minmax(0,1.3fr) 110px 110px";
const KOLONE_F = "100px 110px minmax(0,1.2fr) 130px 120px 190px";

export function ServisiFakture() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABOVI.includes(params.get("tab") as Tab) ? (params.get("tab") as Tab) : "servisi";
  const { podaci: servisi = [] } = useUpit(sviServisi);
  /** Filter „Svi servisi“ na jedan mjesec (dolazi iz taba „Po mjesecima“): "2026-11". */
  const mjesec = params.get("mjesec");
  /**
   * Historija: izabrana godina (null = sve godine) i pretraga. Drže se u stanju ekrana (odmah se
   * vide), a prepisuju u adresu da ostanu i poslije „Nazad“ sa fakture.
   */
  const [godina, setGodina] = useState<number | null>(() => Number(params.get("godina")) || null);
  const [q, setQ] = useState(() => params.get("q") ?? "");
  /** Dugačke liste (godine rada) se prikazuju po KORAK redova — da se ekran otvara odmah. */
  const [koliko, setKoliko] = useState(KORAK);
  useEffect(() => {
    const p = adresa();
    godina ? p.set("godina", String(godina)) : p.delete("godina");
    q ? p.set("q", q) : p.delete("q");
    if (p.toString() !== adresa().toString()) setParams(p, { replace: true });
  }, [godina, q, params, setParams]);
  useEffect(() => setKoliko(KORAK), [godina, q]);
  const postavi = (izmjene: Record<string, string | null>) => {
    const p = adresa();
    for (const [k, v] of Object.entries(izmjene)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
    setKoliko(KORAK);
  };

  const kljucevi = useMemo(() => new Map(servisi.map((x) => [x.id, kljucServisa(x)])), [servisi]);
  const pogodak = (x: ServisURedu) => odgovaraServisu(x, kljucevi.get(x.id) ?? "", q);
  // Godine u knjizi (servisi po datumu, fakture po godini fakture) + tekuća, najnovija prva.
  const godine = [
    ...new Set([new Date().getFullYear(), ...servisi.map((x) => Number(x.datum.slice(0, 4))), ...servisi.map((x) => x.f_godina ?? 0)]),
  ]
    .filter(Boolean)
    .sort((a, b) => b - a);

  const prikazaniServisi = mjesec
    ? servisi.filter((x) => x.datum.startsWith(mjesec))
    : servisi.filter((x) => (!godina || x.datum.startsWith(String(godina))) && pogodak(x));
  const fakture = servisi.filter((x) => x.faktura_id && (!godina || x.f_godina === godina) && pogodak(x));
  const dugovi = servisi.filter((x) => x.ostatak > 0.005);
  const brojDuznika = new Set(dugovi.map((d) => d.klijent_id)).size;
  const filtrirane =
    tab === "placene" ? fakture.filter((f) => f.f_status === "placena")
    : tab === "stornirane" ? fakture.filter((f) => f.f_status === "stornirana")
    : fakture;
  const historija = tab === "servisi" || tab === "sve" || tab === "placene" || tab === "stornirane";

  return (
    <div className={s.ekran} style={{ gap: 20 }}>
      <div className={s.naslovBlok}>
        <h1>Servisi i fakture</h1>
        <span className={s.podnaslov}>
          Svaki upis u servisnu knjigu i svaka izdana faktura. Izdana faktura se ne briše — ako je pogrešna, stornirajte je.
        </span>
      </div>

      <Tabovi<Tab>
        tabovi={[
          { kljuc: "servisi", labela: "Svi servisi", broj: prikazaniServisi.length },
          { kljuc: "dug", labela: "Ko nije platio", broj: brojDuznika },
          { kljuc: "sve", labela: "Sve fakture", broj: fakture.length },
          { kljuc: "placene", labela: "Plaćene", broj: fakture.filter((f) => f.f_status === "placena").length },
          { kljuc: "stornirane", labela: "Stornirane", broj: fakture.filter((f) => f.f_status === "stornirana").length },
          { kljuc: "mjeseci", labela: "Po mjesecima" },
        ]}
        aktivan={tab}
        onIzbor={(t) => postavi({ tab: t === "servisi" ? null : t, mjesec: null })}
      />

      {historija && !mjesec && (
        <FilterHistorije
          godine={godine}
          godina={godina}
          q={q}
          onGodina={setGodina}
          onQ={setQ}
          sazetak={
            tab === "servisi"
              ? sazetak(prikazaniServisi, "servis", "servisa", "servisa")
              : sazetak(filtrirane, "faktura", "fakture", "faktura", tab === "stornirane")
          }
        />
      )}

      {tab === "servisi" && mjesec && (
        <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 15, color: "var(--tekst-2)" }}>
          <span>
            Prikazani su servisi za <b>{MJESECI[Number(mjesec.slice(5)) - 1].toLowerCase()} {mjesec.slice(0, 4)}.</b> ({prikazaniServisi.length})
          </span>
          <button className="dugme-sekundarno" style={{ height: 34, fontSize: 14, padding: "0 12px" }} onClick={() => setParams({}, { replace: true })}>
            Prikaži sve
          </button>
          <button className="dugme-sekundarno" style={{ height: 34, fontSize: 14, padding: "0 12px" }} onClick={() => setParams({ tab: "mjeseci" }, { replace: true })}>
            ← Po mjesecima
          </button>
        </div>
      )}

      {tab === "servisi" && (
        <div className={s.tabela}>
          <div className={s.th} style={{ gridTemplateColumns: KOLONE_S }}>
            <span>Datum</span>
            <span>Registracija</span>
            <span>Vozilo i vlasnik</span>
            <span>Šta je urađeno</span>
            <span className={s.desno}>Iznos KM</span>
            <span>Faktura</span>
          </div>
          {prikazaniServisi.slice(0, mjesec ? undefined : koliko).map((x) => (
            <button
              key={x.id}
              className={s.tr}
              style={{ gridTemplateColumns: KOLONE_S, minHeight: 56 }}
              onClick={() => navigate(`/vozilo/${x.vozilo_id}`)}
            >
              <span className={s.kolona}>
                <span className={s.datum}>{fmtDatum(x.datum)}</span>
                {x.km != null && <span className={s.sitno}>{fmtKm(x.km)} km</span>}
              </span>
              <span><Tablica reg={x.registracija} velicina="mala" /></span>
              <span className={s.kolona}>
                <span className={s.jako}>{x.model}</span>
                <span className={s.vlasnik}>{x.ime}</span>
              </span>
              <span className={s.sporedno}>{x.opis}</span>
              <span className={`${s.desno} ${s.jako}`}>{fmtKM(x.iznos)}</span>
              <StanjeFakture x={x} />
            </button>
          ))}
          {servisi.length === 0 && <div className={s.prazno}>Još nema upisanih servisa.</div>}
          {servisi.length > 0 && prikazaniServisi.length === 0 && <div className={s.prazno}>{nemaRezultata("servisa", godina, q)}</div>}
          {!mjesec && <JosRedova ukupno={prikazaniServisi.length} prikazano={koliko} onJos={() => setKoliko(koliko + KORAK)} />}
        </div>
      )}

      {tab === "dug" && <KoNijePlatio dugovi={dugovi} />}

      {tab === "mjeseci" && <PrometPoMjesecima />}

      {(tab === "sve" || tab === "placene" || tab === "stornirane") && (
        <div className={s.tabela}>
          <div className={s.th} style={{ gridTemplateColumns: KOLONE_F }}>
            <span>Broj</span>
            <span>Datum</span>
            <span>Kupac</span>
            <span>Vozilo</span>
            <span className={s.desno}>Iznos KM</span>
            <span>Status</span>
          </div>
          {filtrirane.slice(0, koliko).map((f) => {
            const st = STATUS_FAKTURE[f.f_status!];
            return (
              <button
                key={f.id}
                className={s.tr}
                style={{ gridTemplateColumns: KOLONE_F, minHeight: 54 }}
                onClick={() => navigate(`/faktura/${f.faktura_id}`)}
              >
                <span className={s.jako}>{fmtBrojFakture(f.f_broj!, f.f_godina!)}</span>
                <span className={s.sporedno}>{fmtDatum(f.f_datum ?? f.datum)}</span>
                <span style={{ fontWeight: 500 }}>{f.f_kupac ?? f.ime}</span>
                <span><Tablica reg={f.registracija} velicina="mala" /></span>
                <span className={`${s.desno} ${s.jako}`}>{fmtKM(f.iznos)}</span>
                <span className={s.status}>
                  <span className={s.statusLabela} style={{ color: st.boja }}>
                    <span className={s.tacka} />
                    {st.labela}
                  </span>
                  <span className={s.sitno} style={{ paddingLeft: 15 }}>
                    {f.f_status === "djelimicno" ? `ostalo ${fmtKM(f.ostatak)} KM` : NACIN_NA_FAKTURI[f.nacin_placanja]}
                  </span>
                </span>
              </button>
            );
          })}
          <JosRedova ukupno={filtrirane.length} prikazano={koliko} onJos={() => setKoliko(koliko + KORAK)} />
          {filtrirane.length === 0 && (
            <div className={s.prazno}>{godina || q.trim() ? nemaRezultata("faktura", godina, q) : "Ovdje nema nijedne fakture."}</div>
          )}
        </div>
      )}
    </div>
  );
}

/** „Ništa za „Hodžić“ u 2026.“ */
function nemaRezultata(sta: string, godina: number | null, q: string): string {
  const t = q.trim();
  return `Nema ${sta}${t ? ` za „${t}“` : ""}${godina ? ` u ${godina}.` : ""}${t ? " Probajte broj fakture (npr. 113/2026), ime ili samo brojeve registracije." : ""}`;
}

/** „214 servisa · 38.420,00 KM“ — stornirane se ne broje u iznos (osim na tabu Stornirane). */
function sazetak(redovi: ServisURedu[], jedan: string, dva: string, pet: string, saStorniranim = false): string {
  const iznos = redovi.filter((x) => saStorniranim || x.f_status !== "stornirana").reduce((a, x) => a + x.iznos, 0);
  return `${redovi.length} ${mnozina(redovi.length, jedan, dva, pet)} · ${fmtKM(iznos)} KM`;
}

/** Pretraga i izbor godine za historiju servisa i faktura (npr. u 2029. naći fakturu iz 2026.). */
function FilterHistorije({
  godine,
  godina,
  q,
  onGodina,
  onQ,
  sazetak,
}: {
  godine: number[];
  godina: number | null;
  q: string;
  onGodina: (g: number | null) => void;
  onQ: (q: string) => void;
  sazetak: string;
}) {
  const pilula = (aktivna: boolean) =>
    ({
      height: 36,
      padding: "0 14px",
      borderRadius: 18,
      border: `1px solid ${aktivna ? "var(--tekst)" : "var(--ivica-input)"}`,
      background: aktivna ? "var(--tekst)" : "var(--kartica)",
      color: aktivna ? "var(--sidebar)" : "var(--tekst)",
      fontSize: 14.5,
      fontWeight: 600,
      cursor: "pointer",
      flex: "none",
    }) as const;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
      <div className={s.pretraga} style={{ width: 340 }}>
        <Ikona ime="search" velicina={18} style={{ position: "absolute", left: 12, top: 12, color: "var(--labela)" }} />
        <input
          className="polje"
          value={q}
          onChange={(e) => onQ(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onQ("")}
          placeholder="Broj fakture, ime, registracija…"
          aria-label="Pretraga servisa i faktura"
        />
      </div>
      <div role="group" aria-label="Godina" style={{ display: "flex", gap: 6, overflowX: "auto", maxWidth: "100%" }}>
        <button style={pilula(godina === null)} aria-pressed={godina === null} onClick={() => onGodina(null)}>
          Sve godine
        </button>
        {godine.map((g) => (
          <button key={g} style={pilula(godina === g)} aria-pressed={godina === g} onClick={() => onGodina(g)}>
            {g}.
          </button>
        ))}
      </div>
      <span style={{ marginLeft: "auto", fontSize: 14.5, color: "var(--prigusen)" }} aria-label="Sažetak">{sazetak}</span>
    </div>
  );
}

/** Kolona „Faktura“: broj u boji statusa, „nije platio“ (crveno) ili „bez fakture“. */
function StanjeFakture({ x }: { x: ServisURedu }) {
  if (x.faktura_id && x.f_status) {
    return (
      <span style={{ fontSize: 14, fontWeight: 600, color: STATUS_FAKTURE[x.f_status].boja }}>
        {fmtBrojFakture(x.f_broj!, x.f_godina!)}
      </span>
    );
  }
  return x.ostatak > 0.005 ? (
    <span style={{ fontSize: 14, fontWeight: 600, color: "var(--crveno)" }}>nije platio</span>
  ) : (
    <span style={{ fontSize: 14, fontWeight: 600, color: "var(--labela)" }}>bez fakture</span>
  );
}

// ───────────── Ko nije platio ─────────────

function KoNijePlatio({ dugovi }: { dugovi: ServisURedu[] }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [otvorenaUplata, setOtvorenaUplata] = useState<number | null>(null);
  const [iznos, setIznos] = useState("");
  /** Datum uplate (u formi „Uplata…“); zadano danas, može i ranije (npr. platio jučer). */
  const [datumUplate, setDatumUplate] = useState(isoDatum());

  // Grupisano po klijentu; najveći dug prvi.
  const poKlijentu = [...new Set(dugovi.map((d) => d.klijent_id))]
    .map((kid) => {
      const redovi = dugovi.filter((d) => d.klijent_id === kid);
      return { kid, redovi, ukupno: redovi.reduce((a, d) => a + d.ostatak, 0) };
    })
    .sort((a, b) => b.ukupno - a.ukupno);

  async function plati(redovi: ServisURedu[], iznosUplate: number | null, poruka: string, datum = isoDatum()) {
    if (datum > isoDatum()) return toast("Datum uplate ne može biti u budućnosti.");
    try {
      await upisiUplate(redovi.map((r) => ({ servis_id: r.id, iznos: iznosUplate })), datum);
      setOtvorenaUplata(null);
      setIznos("");
      setDatumUplate(isoDatum());
      osvjezi();
      toast(poruka);
    } catch (e) {
      toast(String(e));
    }
  }

  function upisiDjelimicnu(r: ServisURedu) {
    const x = parseBroj(iznos);
    if (x <= 0) return toast("Upišite iznos uplate.");
    if (x >= r.ostatak - 0.005) return plati([r], null, `${r.ime} je platio sve za ovaj servis.`, datumUplate);
    plati([r], x, `${r.ime} je platio ${fmtKM(x)} KM. Ostaje ${fmtKM(r.ostatak - x)} KM.`, datumUplate);
  }

  if (poKlijentu.length === 0) {
    return (
      <div className={s.prazno} style={{ border: "1px solid var(--ivica)", borderRadius: 10 }}>
        Svi su platili.
      </div>
    );
  }

  return (
    <div className={s.dugovi}>
      {poKlijentu.map(({ kid, redovi, ukupno }) => {
        const prvi = redovi[0];
        const najstariji = redovi[redovi.length - 1].datum;
        return (
          <div key={kid} className={s.dugKartica}>
            <div className={s.dugZaglavlje}>
              <div className={s.kolona} style={{ flex: 1, gap: 2 }}>
                <button className={s.dugIme} onClick={() => navigate(`/klijent/${kid}`)}>{prvi.ime}</button>
                <span className={s.vlasnik}>{prvi.telefon ? `${prvi.telefon} · ` : ""}duguje od {fmtDatum(najstariji)}</span>
              </div>
              <span className={s.dugSuma}>
                {fmtKM(ukupno)} <span style={{ fontSize: 16, color: "var(--prigusen)" }}>KM</span>
              </span>
              <button className={s.dugmeZeleno} onClick={() => plati(redovi, null, `${prvi.ime} je sve platio.`)}>
                <Ikona ime="check" velicina={16} />
                Platio sve
              </button>
            </div>
            {redovi.map((r) => (
              <div key={r.id} style={{ display: "flex", flexDirection: "column" }}>
                <div className={s.dugRed}>
                  <span className={s.datum}>{fmtDatum(r.datum)}</span>
                  <span><Tablica reg={r.registracija} velicina="mala" /></span>
                  <span className={s.sporedno}>{r.opis}</span>
                  <span className={s.kolona} style={{ alignItems: "flex-start" }}>
                    <button
                      className={s.linkDok}
                      onClick={() =>
                        r.faktura_id
                          ? navigate(`/faktura/${r.faktura_id}`, { state: { nazad: { labela: "Ko nije platio", put: "/servisi?tab=dug" } } })
                          : navigate(`/vozilo/${r.vozilo_id}`)
                      }
                    >
                      {r.faktura_id ? `Faktura ${fmtBrojFakture(r.f_broj!, r.f_godina!)}` : "bez fakture"}
                    </button>
                    <span className={s.sitno}>{opisPlacanja(r)}</span>
                  </span>
                  <span className={s.kolona} style={{ alignItems: "flex-end" }}>
                    <span className={s.jako}>{fmtKM(r.ostatak)}</span>
                    {r.uplaceno > 0.005 && (
                      <span style={{ fontSize: 12.5, color: "var(--labela)" }}>
                        platio {fmtKM(r.uplaceno)} od {fmtKM(r.iznos)}
                      </span>
                    )}
                  </span>
                  <button
                    className={s.dugmeUplata}
                    onClick={() => {
                      setOtvorenaUplata(otvorenaUplata === r.id ? null : r.id);
                      setIznos("");
                    }}
                  >
                    Uplata…
                  </button>
                </div>
                {otvorenaUplata === r.id && (
                  <div className={s.uplataTraka}>
                    <span style={{ fontSize: 14.5, color: "var(--prigusen)" }}>Koliko je platio?</span>
                    <span className="saSufiksom" style={{ width: 150 }}>
                      <input
                        className="polje"
                        autoFocus
                        style={{ height: 40, textAlign: "right", paddingRight: 38 }}
                        value={iznos}
                        onChange={(e) => setIznos(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && upisiDjelimicnu(r)}
                        placeholder="0,00"
                      />
                      <span className="sufiks">KM</span>
                    </span>
                    <input
                      type="date"
                      className="polje"
                      style={{ width: 160, height: 40 }}
                      value={datumUplate}
                      max={isoDatum()}
                      aria-label="Datum uplate"
                      onChange={(e) => e.target.value && setDatumUplate(e.target.value)}
                    />
                    <button className="dugme-primarno" style={{ height: 40, fontSize: 14.5, padding: "0 15px" }} onClick={() => upisiDjelimicnu(r)}>
                      Upiši uplatu
                    </button>
                    <button
                      className={s.dugmeZeleno}
                      style={{ fontSize: 14.5, padding: "0 14px" }}
                      onClick={() => plati([r], null, `${r.ime}: upisano da je platio ${fmtKM(r.ostatak)} KM.`, datumUplate)}
                    >
                      Platio sve ({fmtKM(r.ostatak)} KM)
                    </button>
                    <button className={s.odustani} onClick={() => setOtvorenaUplata(null)}>Odustani</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function opisPlacanja(r: ServisURedu): string {
  if (r.faktura_id) {
    const nacin = NACIN_NA_FAKTURI[r.nacin_placanja] ?? r.nacin_placanja;
    if (r.f_status !== "djelimicno" || r.nacin_placanja === "djelimicno") return r.f_status === "djelimicno" ? "djelimično" : nacin;
    return `djelimično, ${nacin.toLowerCase()}`;
  }
  return r.uplaceno > 0.005 ? "djelimično plaćeno" : "plaća kasnije";
}

const KORAK = 200;

/**
 * Trenutni parametri adrese. React Router ih ekranu javlja tek u sljedećem prikazu (transition),
 * pa bi brzi klik pa kucanje pregazili jedno drugo — zato se čitaju direktno iz adrese.
 */
const adresa = () => new URLSearchParams(window.location.hash.split("?")[1] ?? "");

function JosRedova({ ukupno, prikazano, onJos }: { ukupno: number; prikazano: number; onJos: () => void }) {
  if (ukupno <= prikazano) return null;
  return (
    <div className={s.prazno} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14, padding: "14px 20px" }}>
      <span>Prikazano {prikazano} od {ukupno}.</span>
      <button className="dugme-sekundarno" style={{ height: 36, fontSize: 14.5 }} onClick={onJos}>
        Prikaži još {Math.min(KORAK, ukupno - prikazano)}
      </button>
    </div>
  );
}
