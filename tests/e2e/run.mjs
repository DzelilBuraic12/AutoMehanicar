// Automatski test cijele aplikacije: pravi React UI u Chromiumu (isti engine kao WebView2 na
// Windowsu) + pravi Rust kod i SQLite preko „mosta“ (src-tauri/examples/most.rs).
// Pokretanje:  npm run test:e2e      (snimci ekrana → tests/e2e/rezultati/)
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import readline from "node:readline";
import { chromium } from "playwright";

const KORIJEN = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const IZLAZ = join(KORIJEN, "tests", "e2e", "rezultati");
const PORT = 1430;
rmSync(IZLAZ, { recursive: true, force: true });
mkdirSync(join(IZLAZ, "kopije"), { recursive: true });

// ── 1. Most (Rust) nad novom bazom ──
const most = spawn(join(KORIJEN, "src-tauri/target/debug/examples/most"), [join(IZLAZ, "knjiga.db"), join(IZLAZ, "kopije")]);
most.stderr.on("data", (d) => process.stderr.write("[most] " + d));
const cekaju = new Map();
let sljedeciId = 1;
const spremanMost = new Promise((res) => {
  readline.createInterface({ input: most.stdout }).on("line", (l) => {
    const m = JSON.parse(l);
    if (m.spreman) return res();
    const c = cekaju.get(m.id);
    cekaju.delete(m.id);
    if ("err" in m) c.reject(new Error(m.err));
    else c.resolve(m.ok);
  });
});
const pozoviMost = (cmd, args) =>
  new Promise((resolve, reject) => {
    const id = sljedeciId++;
    cekaju.set(id, { resolve, reject });
    most.stdin.write(JSON.stringify({ id, cmd, args: args ?? {} }) + "\n");
  });

// ── 2. Vite (razvojni server, DEV → primjer-podaci se ubace u praznu bazu) ──
const vite = spawn("npx", ["vite", "--port", String(PORT), "--strictPort", "--bypass-lock"], { cwd: KORIJEN });
await new Promise((res, rej) => {
  vite.stdout.on("data", (d) => String(d).includes("Local:") && res());
  vite.on("exit", (k) => rej(new Error("vite je izašao " + k)));
});
await spremanMost;

// ── 3. Lažni Tauri sloj u browseru: store u memoriji, ostalo ide u most ──
const store = new Map();
const zoomPozivi = [];
/** Šta vraća prozor za izbor foldera/fajla (null = folder za kopije). */
let dijalog = null;
/** Postavke koje Rust stavlja u kopiju (iz postavke.json) — bez onih vezanih za računar. */
const postavkeZaKopiju = () =>
  Object.fromEntries([...store].filter(([k]) => !["folder_kopija", "folder_kopija_usb", "stampac", "zapamcen_racunar"].includes(k)));
async function tauriPoziv(cmd, args) {
  if (cmd === "plugin:store|load") return 1;
  if (cmd === "plugin:store|get") return [store.get(args.key) ?? null, store.has(args.key)];
  if (cmd === "plugin:store|set") return void store.set(args.key, args.value);
  if (cmd === "plugin:store|save") return null;
  if (cmd === "plugin:webview|set_webview_zoom") return void zoomPozivi.push(args.value);
  if (cmd === "plugin:dialog|open") return dijalog ?? join(IZLAZ, "kopije");
  if (cmd === "plugin:dialog|save") return join(IZLAZ, "Knjigovođa test");
  // U aplikaciji Rust sam čita USB folder i postavke iz postavke.json.
  if (cmd === "napravi_kopiju" || cmd === "vrati_kopiju")
    return pozoviMost(cmd, { ...args, usb: store.get("folder_kopija_usb") ?? null, postavke: postavkeZaKopiju() });
  if (cmd === "lista_kopija") return pozoviMost(cmd, { usb: store.get("folder_kopija_usb") ?? null });
  if (cmd.startsWith("plugin:resources|")) return null;
  return pozoviMost(cmd, args);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 738 }, locale: "bs-BA" });
const sada = () => new Date();
const greske = [];
page.on("pageerror", (e) => greske.push("pageerror: " + e.message));
page.on("console", (m) => m.type() === "error" && greske.push("console: " + m.text()));
await page.exposeFunction("__most", async (cmd, args) => {
  try {
    return { ok: await tauriPoziv(cmd, args) };
  } catch (e) {
    return { err: String(e.message ?? e) };
  }
});
await page.addInitScript(() => {
  window.__stampano = 0;
  window.print = () => void window.__stampano++;
  window.__TAURI_INTERNALS__ = {
    invoke: async (cmd, args) => {
      const r = await window.__most(cmd, args ?? {});
      if ("err" in r) throw r.err;
      return r.ok;
    },
    transformCallback: (cb) => {
      const id = Math.floor(Math.random() * 1e9);
      window["_" + id] = cb;
      return id;
    },
    unregisterCallback: () => {},
    convertFileSrc: (p) => p,
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
  };
});

// ── 4. Pomoćne funkcije ──
let br = 0, palo = 0;
const rezultati = [];
async function korak(naziv, fn) {
  br++;
  try {
    await fn();
    rezultati.push(`✓ ${br}. ${naziv}`);
  } catch (e) {
    palo++;
    rezultati.push(`✗ ${br}. ${naziv}\n     ${String(e.message ?? e).split("\n")[0]}`);
    await page.screenshot({ path: join(IZLAZ, `GRESKA-${String(br).padStart(2, "0")}.png`) }).catch(() => {});
  }
  console.log(rezultati[rezultati.length - 1]);
}
const snimi = (ime) => page.screenshot({ path: join(IZLAZ, `${ime}.png`), fullPage: true });
const glavni = () => page.locator("main");
const tekst = (t) => page.getByText(t, { exact: false });
const dugme = (t) => page.getByRole("button", { name: t, exact: false });
async function ocekuj(lok, opis) {
  await lok.first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {
    throw new Error(`nije pronađeno: ${opis}`);
  });
}
async function toast(t) {
  await ocekuj(page.getByRole("status").filter({ hasText: t }), `poruka „${t}“`);
}
const idi = async (hash) => {
  await page.goto(`http://localhost:${PORT}/#${hash}`);
  await page.waitForLoadState("networkidle");
};

/** Lokalni ISO datum (kao isoDatum u aplikaciji), npr. za 3 mjeseca ili za 45 dana od danas. */
const isoLokalno = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const zaMjeseci = (n) => { const d = sada(); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() + n); return isoLokalno(d); };
const zaDana = (n) => { const d = sada(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return isoLokalno(d); };
const fmtDat = (iso) => iso.split("-").reverse().join(".");
const MJESECI_TEST = ["Januar", "Februar", "Mart", "April", "Maj", "Juni", "Juli", "August", "Septembar", "Oktobar", "Novembar", "Decembar"];

// ── 5. Scenarij ──
await idi("/");

await korak("Pregled: kartice sa brojevima iz primjer-podataka", async () => {
  await ocekuj(page.getByRole("heading", { name: "Pregled" }), "naslov Pregled");
  // primjer-podaci su iz novembra 2026: promet tog mjeseca se vidi samo kad je test pokrenut u novembru
  if (isoLokalno(sada()).startsWith("2026-11")) await ocekuj(glavni().getByText("2.260,00"), "promet 2.260,00");
  else await ocekuj(glavni().getByRole("button", { name: /Promet ovaj mjesec/ }), "kartica prometa");
  await ocekuj(glavni().getByText("duguju ukupno 726,00 KM"), "dug 726,00");
  await ocekuj(tekst("Danas treba nazvati"), "rečenica koga treba nazvati");
  await snimi("01-pregled");
});

await korak("Pregled: Nazvao sam → Dolazi → Poništi; bedž se mijenja", async () => {
  const bedz = page.locator("aside nav a", { hasText: "Obavijesti" });
  const prije = Number((await bedz.innerText()).replace(/\D/g, ""));
  await glavni().getByRole("button", { name: "Nazvao sam" }).first().click();
  await ocekuj(tekst("Šta je rekao?"), "izbor odgovora");
  await dugme("Dolazi").first().click();
  await ocekuj(tekst("Kada dolazi?"), "pitanje kada dolazi");
  await dugme("Bez datuma").click();
  await ocekuj(tekst("Dolazi na servis"), "rezultat poziva");
  const poslije = Number((await bedz.innerText()).replace(/\D/g, ""));
  if (poslije !== prije - 1) throw new Error(`bedž ${prije} → ${poslije}`);
  await dugme("Poništi").first().click();
  await ocekuj(glavni().getByRole("button", { name: "Nazvao sam" }), "dugme ponovo");
});

await korak("Pretraga u meniju: „a12b“ → vozilo A12-B-345", async () => {
  await page.getByLabel("Pretraga").fill("a12b");
  await page.locator("aside button", { hasText: "VW Golf 7" }).first().dispatchEvent("mousedown");
  await ocekuj(page.getByRole("heading", { name: "VW Golf 7 1.6 TDI" }), "stranica vozila");
  await ocekuj(tekst("Servisna knjiga"), "servisna knjiga");
  await ocekuj(tekst("Faktura 112/2026"), "link na fakturu 112");
  await snimi("02-vozilo");
});

await korak("Novi servis: pilule, km, djelimično plaćanje, napomena o dugu", async () => {
  await dugme("Upiši servis").click();
  await ocekuj(page.getByRole("heading", { name: "Novi servis" }), "Novi servis");
  await ocekuj(glavni().getByText("Emir Hodžić · 061 234 567"), "izabrano vozilo");
  await dugme("+ Zamjena ulja").click();
  await dugme("+ Ulje 5W-30").click();
  await dugme("+ Filter ulja").click();
  await dugme("+ Filter ulja").click(); // drugi klik = količina 2, cijena se NE množi
  const cijenaFiltera = glavni().getByLabel("Cijena").nth(2);
  if ((await cijenaFiltera.inputValue()) !== "18,00") throw new Error("cijena se pomnožila: " + (await cijenaFiltera.inputValue()));
  await cijenaFiltera.fill("36"); // 2 filtera — cijenu upiše sam
  await page.getByPlaceholder("Kilometraža").fill("190.500");
  await dugme("Djelimično").click();
  await page.getByPlaceholder("0,00").fill("50");
  // 25 + 63 (4,5 l ulja iz cjenovnika) + 36 = 124,00
  await ocekuj(tekst("od 124,00 KM"), "ukupno 124,00");
  await ocekuj(tekst("Emir Hodžić · 74,00 KM"), "dug 74,00");
  const rokUlja = await glavni().getByLabel("Datum podsjetnika Ulje + filteri").inputValue();
  if (rokUlja !== zaMjeseci(12)) throw new Error("podsjetnik za ulje: " + rokUlja);
  await snimi("03-novi-servis");
});

await korak("Novi servis: Sačuvaj → faktura 113/2026, djelimično plaćena", async () => {
  await dugme("Sačuvaj servis").click();
  await toast("Faktura 113/2026 je spremna za štampu");
  await ocekuj(page.getByRole("heading", { name: "113/2026" }), "broj fakture");
  await ocekuj(tekst("Djelimično plaćena"), "status");
  await ocekuj(tekst("Uplaćeno 50,00 KM, ostalo 74,00 KM."), "uplaćeno/ostalo");
  if (await tekst("Firma nije u sistemu PDV-a.").count()) throw new Error("napomena o PDV-u ne smije biti na fakturi");
  if (await glavni().getByText(/^broj \d{3}\/\d{4}$/).count()) throw new Error("broj fakture ne smije biti na papiru");
  await ocekuj(tekst("Reg. A12-B-345 · 190.500 km"), "vozilo i km na fakturi");
  await snimi("04-faktura");
});

await korak("Faktura: Štampaj otvara štampu", async () => {
  await dugme("Štampaj").click();
  const n = await page.evaluate(() => window.__stampano);
  if (n !== 1) throw new Error("window.print pozvan " + n + " puta");
});

await korak("Pregled: podsjetnik za ulje (Caddy) nije zatvoren servisom na Golfu", async () => {
  await idi("/obavijesti");
  await ocekuj(page.getByRole("heading", { name: "Obavijesti" }), "Obavijesti");
  await ocekuj(tekst("Kasne sa servisom"), "grupa kasne");
  await snimi("05-obavijesti");
});

await korak("Ko nije platio: uplata 20 KM, pa Platio sve", async () => {
  await idi("/servisi?tab=dug");
  const kartica = glavni().locator("div", { has: page.getByRole("button", { name: "Emir Hodžić" }) }).last();
  await ocekuj(glavni().getByRole("button", { name: "Emir Hodžić" }), "Emir u dugovima");
  await snimi("06-ko-nije-platio");
  const red = glavni().locator("div", { hasText: "Faktura 113/2026" }).last();
  await red.getByRole("button", { name: "Uplata…" }).click();
  await page.getByPlaceholder("0,00").fill("20");
  await dugme("Upiši uplatu").click();
  await toast("Ostaje 54,00 KM");
  await glavni().getByRole("button", { name: "Platio sve" }).first().waitFor();
  void kartica;
  // „Platio sve“ za Emira (jedini njegov dug)
  const emir = glavni().locator("div").filter({ has: page.getByRole("button", { name: "Emir Hodžić" }) }).filter({ has: page.getByRole("button", { name: "Platio sve" }) }).last();
  await emir.getByRole("button", { name: "Platio sve" }).first().click();
  await toast("Emir Hodžić je sve platio");
  if (await glavni().getByRole("button", { name: "Emir Hodžić" }).count()) throw new Error("Emir je još na listi");
});

await korak("Faktura 113 je sada plaćena; storno uz potvrdu", async () => {
  await idi("/servisi?tab=sve");
  await glavni().getByRole("button", { name: /113\/2026/ }).click();
  await ocekuj(tekst("Plaćena"), "status plaćena");
  await dugme("Storniraj fakturu…").click();
  await ocekuj(tekst("Faktura ostaje u knjizi"), "upozorenje");
  await ocekuj(tekst("Klijent je za ovu fakturu već platio 124,00 KM"), "upozorenje: novac treba vratiti");
  await dugme("Da, storniraj").click();
  await toast("je stornirana");
  await ocekuj(tekst("STORNIRANO — FAKTURA NE VAŽI"), "traka storno");
  await ocekuj(tekst("Prije storna je uplaćeno 124,00 KM."), "uplaćeno prije storna");
  await snimi("07-stornirana");
});

await korak("Novi klijent iz Novog servisa + slobodna stavka + bez fakture", async () => {
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("haris testić");
  await ocekuj(tekst("u knjizi. Ako je novi klijent"), "nema rezultata");
  await glavni().getByRole("button", { name: /Novi klijent/ }).click();
  const ime = page.getByPlaceholder("npr. Amir Kovačević");
  if ((await ime.inputValue()) !== "Haris Testić") throw new Error("ime nije popunjeno: " + (await ime.inputValue()));
  await dugme("Dodaj i nastavi").click();
  await ocekuj(tekst("Upišite još marku i model."), "validacija");
  await page.getByPlaceholder("06x xxx xxx").fill("061 999 888");
  await page.getByPlaceholder("A12-B-345").fill("t99-x-111");
  await page.getByPlaceholder("npr. VW Golf 6 1.9 TDI").fill("Fiat Panda 1.2");
  await dugme("Dodaj i nastavi").click();
  await toast("Haris Testić i T99-X-111 su upisani");
  await ocekuj(glavni().getByText("prvi put kod nas"), "izabrano novo vozilo");
  const sif = page.getByPlaceholder("Nešto drugo? Kucajte naziv ili šifru");
  await sif.fill("pranje motora");
  await sif.press("Enter");
  await ocekuj(tekst("Pranje motora"), "slobodna stavka");
  await glavni().getByLabel("Jedinica za Pranje motora").selectOption("usl.");
  await glavni().getByLabel("Cijena").last().fill("15");
  await dugme("Plaća kasnije").click();
  await dugme("Napravi i fakturu").click();
  await dugme("Sačuvaj servis").click();
  await toast("Dug je upisan kod klijenta");
  await ocekuj(page.getByRole("heading", { name: "Fiat Panda 1.2" }), "stranica novog vozila");
  await ocekuj(tekst("bez fakture"), "upis bez fakture");
});

await korak("Vozilo: Obriši upis (bez fakture) uz potvrdu", async () => {
  await dugme("Obriši upis").click();
  await glavni().getByRole("button", { name: "Obriši", exact: true }).click();
  await toast("je obrisan");
  await ocekuj(tekst("Još nema upisanih servisa."), "prazna knjiga");
});

await korak("Klijent: uredi napomenu, dodaj vozilo, obriši klijenta", async () => {
  await glavni().getByRole("button", { name: "Haris Testić" }).click();
  await ocekuj(page.getByRole("heading", { name: "Haris Testić" }), "stranica klijenta");
  await dugme("Uredi").first().click();
  await page.getByPlaceholder("npr. najbolje zvati poslije 16 h").fill("Test napomena");
  await dugme("Sačuvaj").first().click();
  await toast("Podaci klijenta su sačuvani");
  await ocekuj(tekst("Test napomena"), "napomena");
  await dugme("Dodaj vozilo").click();
  await page.getByPlaceholder("A12-B-345").fill("k11-a-222");
  await page.getByPlaceholder("npr. VW Golf 6 1.9 TDI").fill("Renault Kangoo");
  await glavni().getByRole("button", { name: "Dodaj vozilo" }).last().click();
  await toast("K11-A-222 je dodano kod Haris Testić");
  // vozilo bez tablica (novo / uvoz): registracija nije obavezna, i dva takva se mogu upisati
  for (const model of ["Škoda Octavia (nova)", "Dacia Duster (uvoz)"]) {
    await dugme("Dodaj vozilo").click();
    await page.getByPlaceholder("npr. VW Golf 6 1.9 TDI").fill(model);
    await glavni().getByRole("button", { name: "Dodaj vozilo" }).last().click();
    await toast(`${model} je dodano kod Haris Testić`);
  }
  await ocekuj(glavni().getByText("bez tablica").first(), "vozilo bez tablica");
  await snimi("08-klijent");
  await dugme("Uredi").first().click();
  await dugme("Obriši klijenta…").click();
  await dugme("Da, obriši").click();
  await toast("Haris Testić je obrisan iz knjige");
  await ocekuj(page.getByRole("heading", { name: "Klijenti" }), "lista klijenata");
  if (await glavni().getByText("Haris Testić").count()) throw new Error("obrisani klijent je još na listi");
});

await korak("Klijenti: pretraga po telefonu i tab Vozila", async () => {
  await page.getByPlaceholder("Ime ili broj telefona").fill("062557");
  await ocekuj(glavni().getByText("Nermina Avdić"), "pronađena po telefonu");
  await snimi("09-klijenti");
  await page.getByRole("tab", { name: /Vozila/ }).click();
  await ocekuj(page.getByRole("heading", { name: "Vozila" }), "naslov Vozila");
  await ocekuj(tekst("servisirano ove godine"), "podnaslov vozila");
});

await korak("Stavke: promjena cijene (nacrt → sačuvaj), nova stavka, brisanje", async () => {
  await idi("/stavke");
  const cijena = page.getByLabel("Cijena za Zamjena motornog ulja i filtera");
  await cijena.fill("27,00");
  await ocekuj(tekst("Promijenili ste 1 cijenu"), "traka nacrta");
  await dugme("Sačuvaj cijene").click();
  await toast("Cijena je sačuvana");
  await dugme("Nova stavka").click();
  await page.getByPlaceholder("npr. Zamjena svjećica").fill("Svjećica");
  await glavni().getByRole("button", { name: "Dio", exact: true }).click();
  await page.getByPlaceholder("0,00").fill("9");
  await glavni().getByRole("button", { name: "Sačuvaj", exact: true }).click();
  await toast("Stavka „Svjećica“ je dodana");
  await ocekuj(glavni().getByText("113", { exact: true }), "šifra 113");
  await snimi("10-stavke");
  const red = glavni().locator("div", { has: page.getByText("Svjećica", { exact: true }) }).last();
  await red.getByTitle("Obriši stavku").click();
  await red.getByRole("button", { name: "Obriši", exact: true }).click();
  await toast("je obrisana");
});

await korak("Novi servis koristi novu cijenu 27,00", async () => {
  await idi("/novi-servis");
  await dugme("+ Zamjena ulja").click();
  const c = await glavni().getByLabel("Cijena").first().inputValue();
  if (c !== "27,00") throw new Error("cijena u servisu: " + c);
});

await korak("Postavke: podaci firme, dana prije, veličina slova", async () => {
  await idi("/postavke");
  await ocekuj(tekst("114/2026"), "sljedeći broj fakture");
  const naziv = glavni().getByLabel("Naziv servisa");
  await naziv.fill("Autoservis Arnel Test");
  await naziv.blur();
  await toast("Podaci o servisu su sačuvani");
  if (store.get("firma")?.naziv !== "Autoservis Arnel Test") throw new Error("firma nije u store-u");
  await glavni().getByRole("button", { name: "Veća", exact: true }).click();
  await page.waitForTimeout(300);
  if (zoomPozivi.at(-1) !== 1.12) throw new Error("zoom: " + zoomPozivi.join(","));
  await glavni().getByRole("button", { name: "Normalna", exact: true }).click();
  await snimi("11-postavke");
});

await korak("Postavke: lozinka, Zaključaj, Prijava (pogrešna pa tačna)", async () => {
  await dugme("Postavi lozinku…").click();
  await page.getByLabel("Nova lozinka").fill("12");
  await page.getByLabel("Ponovite novu").fill("12");
  await dugme("Sačuvaj lozinku").click();
  await ocekuj(tekst("najmanje 4 znaka"), "greška kratka lozinka");
  await page.getByLabel("Nova lozinka").fill("4321");
  await page.getByLabel("Ponovite novu").fill("4321");
  await dugme("Sačuvaj lozinku").click();
  await toast("Lozinka je postavljena");
  if (!String(store.get("lozinka_hash")).startsWith("$argon2")) throw new Error("hash nije argon2");
  await dugme("Zaključaj").click();
  await ocekuj(page.getByRole("heading", { name: "Dobro došli" }), "ekran Prijava");
  await page.getByLabel("Lozinka").fill("0000");
  await dugme("Uđi").click();
  await ocekuj(tekst("Lozinka nije tačna"), "greška lozinke");
  await snimi("12-prijava");
  await page.getByLabel("Lozinka").fill("4321");
  await dugme("Uđi").click();
  await ocekuj(page.getByRole("heading", { name: "Postavke" }), "nazad u aplikaciji");
});

await korak("Rezervna kopija: napravi, promijeni podatke, vrati iz kopije", async () => {
  await dugme("Napravi kopiju sada").click();
  await toast("Kopija je napravljena");
  await ocekuj(tekst("Zadnja kopija: danas u"), "zadnja kopija");
  // promjena poslije kopije: obriši stavku 002 u bazi direktno
  await pozoviMost("plugin:sql|execute", { db: "sqlite:knjiga.db", query: "UPDATE stavka SET naziv = 'POSLIJE KOPIJE' WHERE sifra = '002'", values: [] });
  await dugme("Vrati iz kopije").click();
  await ocekuj(tekst("Iz koje kopije da vratim podatke?"), "lista kopija");
  await dugme("Vrati ovu kopiju").click();
  await toast("vraćeni iz kopije");
  const [r] = await pozoviMost("plugin:sql|select", { db: "sqlite:knjiga.db", query: "SELECT naziv FROM stavka WHERE sifra = '002'", values: [] });
  if (r.naziv === "POSLIJE KOPIJE") throw new Error("podaci nisu vraćeni");
  const kopije = await pozoviMost("lista_kopija", {});
  if (!kopije.glavne.some((k) => k.vrsta === "prije-vracanja")) throw new Error("nema kopije prije vraćanja");
});

await korak("Po mjesecima: tabela, ukupno za godinu, klik na mjesec filtrira servise", async () => {
  await idi("/");
  await glavni().getByRole("button", { name: /Promet ovaj mjesec/ }).click();
  await ocekuj(page.getByRole("tab", { name: "Po mjesecima", selected: true }), "tab Po mjesecima");
  await ocekuj(tekst("Ukupno 2026."), "red Ukupno");
  await snimi("13-po-mjesecima");
  // novembar 2026 u tabeli = servisi iz novembra u bazi
  const pregled = await pozoviMost("plugin:sql|select", { db: "sqlite:knjiga.db", values: [],
    query: "SELECT COUNT(*) AS n FROM servis WHERE substr(datum,1,7) = '2026-11' AND obrisan_at IS NULL" });
  const red = glavni().getByRole("button", { name: /^Novembar/ });
  await red.click();
  await ocekuj(tekst("Prikazani su servisi za novembar 2026."), "filter mjeseca");
  const redoviNov = glavni().locator("button", { hasText: /\d{2}\.11\.2026/ });
  await redoviNov.first().waitFor({ timeout: 5000 });
  const redovaServisa = await redoviNov.count();
  if (redovaServisa !== pregled[0].n) throw new Error(`u filteru ${redovaServisa}, u bazi ${pregled[0].n}`);
  await dugme("Prikaži sve").click();
  await ocekuj(tekst("24.11.2024").or(tekst("11.11.2024")), "servisi iz drugih mjeseci");
});

await korak("Faktura: Sačuvaj kao PDF (na Macu otvara prozor za štampu)", async () => {
  await idi("/servisi?tab=sve");
  await glavni().getByRole("button", { name: /112\/2026/ }).click();
  const prije = await page.evaluate(() => window.__stampano);
  await dugme("Sačuvaj kao PDF").click();
  await toast("odaberite „Sačuvaj kao PDF“");
  if ((await page.evaluate(() => window.__stampano)) !== prije + 1) throw new Error("prozor za štampu nije otvoren");
});

await korak("Termini: primjer-termini, bedž, Danas dolaze na Pregledu", async () => {
  await idi("/");
  await ocekuj(page.getByRole("heading", { name: "Danas dolaze" }), "sekcija Danas dolaze");
  await ocekuj(glavni().getByText("Dijagnostika — pali lampica motora"), "današnji termin");
  const bedz = await page.locator("aside nav a", { hasText: "Termini" }).innerText();
  if (!bedz.includes("1")) throw new Error("bedž termina: " + bedz);
  await page.locator("aside nav a", { hasText: "Termini" }).click();
  await ocekuj(page.getByRole("heading", { name: "Termini" }), "ekran Termini");
  await ocekuj(tekst("Veliki servis"), "termin za 3 dana");
  await snimi("14-termini");
});

await korak("Termini: Novi termin (vozilo, datum, vrijeme, opis), pa Pomjeri i Otkaži", async () => {
  await dugme("Novi termin").click();
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).first().click(); // izbor u formi (iznad liste termina)
  await ocekuj(tekst("Emir Hodžić · 061 234 567"), "izabrano vozilo");
  const za5 = sada(); za5.setDate(za5.getDate() + 5);
  const iso = za5.toISOString().slice(0, 10);
  await glavni().getByLabel("Datum").fill(iso);
  await glavni().getByLabel("Vrijeme").fill("09:30");
  await page.getByPlaceholder("npr. zamjena ulja, kočnice, gume").fill("Zamjena ulja");
  await snimi("15-novi-termin");
  await dugme("Zakaži termin").first().click(); // forma je iznad liste (podsjetnici imaju isto dugme)
  await toast("Zakazano: Emir Hodžić dolazi");
  const red = glavni().locator("div", { hasText: "Zamjena ulja" }).filter({ has: page.getByRole("button", { name: "Pomjeri" }) }).last();
  await ocekuj(red.getByText("09:30"), "vrijeme termina");
  await red.getByRole("button", { name: "Pomjeri" }).click();
  await glavni().getByLabel("Vrijeme").last().fill("11:00");
  await glavni().getByRole("button", { name: "Sačuvaj", exact: true }).click();
  await toast("je pomjeren");
  await ocekuj(glavni().getByText("11:00"), "novo vrijeme");
  const red2 = glavni().locator("div", { hasText: "Zamjena ulja" }).filter({ has: page.getByRole("button", { name: "Otkaži" }) }).last();
  await red2.getByRole("button", { name: "Otkaži" }).click();
  await dugme("Da, otkaži").click();
  await toast("je otkazan");
  if (await glavni().getByText("Zamjena ulja").count()) throw new Error("otkazani termin je još na listi");
});

await korak("Pregled: Nazvao sam → Dolazi → datum → termin zakazan", async () => {
  await idi("/");
  const red = glavni().locator("div", { hasText: "Jasmin Čolić" }).filter({ has: page.getByRole("button", { name: "Nazvao sam" }) }).last();
  await red.getByRole("button", { name: "Nazvao sam" }).click();
  await red.getByRole("button", { name: "Dolazi", exact: true }).click();
  const za2 = sada(); za2.setDate(za2.getDate() + 2);
  await page.getByLabel("Datum dolaska").fill(za2.toISOString().slice(0, 10));
  await page.getByLabel("Vrijeme dolaska").fill("08:00");
  await dugme("Zakaži termin").click();
  await toast("Zakazano: Jasmin Čolić dolazi");
  const dd = String(za2.getDate()).padStart(2, "0") + "." + String(za2.getMonth() + 1).padStart(2, "0") + ".";
  await ocekuj(tekst("Dolazi " + dd), "oznaka Dolazi + datum");
  await idi("/termini");
  await ocekuj(glavni().getByText("Jasmin Čolić"), "termin u listi");
  await ocekuj(glavni().getByText("Ulje + filteri"), "opis iz podsjetnika");
});

await korak("Termin danas → Upiši servis → termin je „Došao“", async () => {
  await idi("/termini");
  const red = glavni().locator("div", { hasText: "Dijagnostika — pali lampica" }).filter({ has: page.getByRole("button", { name: "Upiši servis" }) }).last();
  await red.getByRole("button", { name: "Upiši servis" }).click();
  await ocekuj(glavni().getByText("Kenan Mujić · 061 447 093"), "vozilo iz termina");
  await dugme("+ Dijagnostika").click();
  await dugme("Napravi i fakturu").click();
  await dugme("Sačuvaj servis").click();
  await toast("Servis je upisan");
  await idi("/termini");
  const red2 = glavni().locator("div", { hasText: "Dijagnostika — pali lampica" }).last();
  await ocekuj(red2.getByText("Došao"), "termin označen kao Došao");
  const bedz = await page.locator("aside nav a", { hasText: "Termini" }).innerText();
  if (/\d/.test(bedz)) throw new Error("bedž nije nestao: " + bedz);
});

await korak("Vozilo i Klijent prikazuju zakazani termin", async () => {
  await idi("/");
  await page.getByLabel("Pretraga").fill("k21j406");
  await page.locator("aside button", { hasText: "VW Passat" }).first().dispatchEvent("mousedown");
  await ocekuj(tekst("Zakazani termin"), "sekcija termina");
  await ocekuj(glavni().getByText("Veliki servis"), "termin na vozilu");
  await ocekuj(dugme("Zakaži termin"), "dugme Zakaži termin");
});

// ── Rubni slučajevi (greške u kucanju) ──
const sql = (query, values = []) => pozoviMost("plugin:sql|select", { db: "sqlite:knjiga.db", query, values });
const brojServisa = async () => (await sql("SELECT COUNT(*) AS n FROM servis"))[0].n;
const fmtKmTest = (n) => n.toLocaleString("de-DE");

await korak("Novi servis: količina -2 i stavka bez cijene se ne mogu sačuvati", async () => {
  const prije = await brojServisa();
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).click();
  await dugme("+ Filter ulja").click();
  await glavni().getByLabel("Količina").first().fill("-2");
  await dugme("Sačuvaj servis").click();
  await toast("Količina za „Filter ulja“ mora biti veća od nule");
  await glavni().getByLabel("Količina").first().fill("1");
  const sif = page.getByPlaceholder("Nešto drugo? Kucajte naziv ili šifru");
  await sif.fill("provjera svjetala");
  await sif.press("Enter");
  const fokus = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
  if (fokus !== "Jedinica za Provjera svjetala") throw new Error("poslije ručne stavke fokus nije na izboru jedinice nego: " + fokus);
  // ručna stavka mora dobiti jedinicu (rad ili dio) — ne podrazumijeva se rad
  await dugme("Sačuvaj servis").click();
  await toast("Za „Provjera svjetala“ odaberite da li je rad");
  if ((await brojServisa()) !== prije) throw new Error("servis je upisan bez jedinice");
  await glavni().getByLabel("Jedinica za Provjera svjetala").selectOption("usl.");
  await dugme("Sačuvaj servis").click();
  await toast("Upišite cijenu za „Provjera svjetala“");
  if ((await brojServisa()) !== prije) throw new Error("servis je upisan uprkos grešci");
  await page.keyboard.type("10");
  await ocekuj(page.getByText("28,00"), "ukupno 28,00 (18 + 10)");
});

await korak("Novi servis: km manja od zadnje i skok > 100.000 traže potvrdu „Tačno je“", async () => {
  const prije = await brojServisa();
  const [{ km: zadnji }] = await sql("SELECT km FROM vozilo WHERE registracija = 'A12-K-778'");
  const kmPolje = page.getByPlaceholder("Kilometraža");
  await kmPolje.fill("1.000");
  await ocekuj(tekst(`je manja od zadnje upisane (${fmtKmTest(zadnji)} km)`), "upozorenje km manja");
  await snimi("16-km-upozorenje");
  await dugme("Sačuvaj servis").click();
  await toast("Provjerite kilometražu");
  if ((await brojServisa()) !== prije) throw new Error("servis je upisan bez potvrde km");
  const fokus = await page.evaluate(() => document.activeElement?.id);
  if (fokus !== "km-polje") throw new Error("Sačuvaj nije doveo do polja za km: " + fokus);
  await dugme("Tačno je").click();
  if (await dugme("Tačno je").count()) throw new Error("upozorenje ostalo poslije potvrde");
  await kmPolje.fill(String(zadnji * 10)); // cifra viška
  await ocekuj(tekst("km veća od zadnje upisane"), "upozorenje skok");
  await ocekuj(dugme("Tačno je"), "ponovo traži potvrdu");
  await kmPolje.fill(String(zadnji + 1500));
  if (await dugme("Tačno je").count()) throw new Error("upozorenje za normalnu km");
  await dugme("Napravi i fakturu").click();
  await dugme("Sačuvaj servis").click();
  await toast("Servis je upisan");
  const [{ km }] = await sql("SELECT km FROM vozilo WHERE registracija = 'A12-K-778'");
  if (km !== zadnji + 1500) throw new Error("km vozila: " + km);
});

await korak("Ista registracija: novi klijent i Dodaj vozilo se odbiju", async () => {
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("Novi Duplikat");
  await glavni().getByRole("button", { name: /Novi klijent/ }).click();
  await page.getByPlaceholder("06x xxx xxx").fill("061 111 222");
  await page.getByPlaceholder("A12-B-345").fill("a12 b 345");
  await page.getByPlaceholder("npr. VW Golf 6 1.9 TDI").fill("Golf duplikat");
  await dugme("Dodaj i nastavi").click();
  await ocekuj(tekst("je već u knjizi (vlasnik Emir Hodžić)"), "greška duplikat (novi klijent)");
  if ((await sql("SELECT COUNT(*) AS n FROM klijent WHERE ime = 'Novi Duplikat'"))[0].n) throw new Error("klijent upisan bez vozila");
  const [{ id }] = await sql("SELECT id FROM klijent WHERE ime = 'Nermina Avdić'");
  await idi(`/klijent/${id}`);
  await dugme("Dodaj vozilo").click();
  await page.getByPlaceholder("A12-B-345").fill("A12-K-778");
  await page.getByPlaceholder("npr. VW Golf 6 1.9 TDI").fill("Caddy duplikat");
  await glavni().getByRole("button", { name: "Dodaj vozilo" }).last().click();
  await ocekuj(tekst("Vozilo A12-K-778 je već u knjizi (vlasnik Emir Hodžić)"), "greška duplikat (dodaj vozilo)");
  const [{ n }] = await sql("SELECT COUNT(*) AS n FROM vozilo WHERE registracija = 'A12-K-778' AND obrisan_at IS NULL");
  if (n !== 1) throw new Error(`A12-K-778 je na ${n} vozila`);
});

await korak("Uredi vozilo: vlastita tablica prolazi, tuđa se odbije", async () => {
  const [{ id }] = await sql("SELECT id FROM vozilo WHERE registracija = 'A12-K-778'");
  await idi(`/vozilo/${id}`);
  await dugme("Uredi vozilo").click();
  await dugme("Sačuvaj").first().click();
  await toast("Podaci vozila su sačuvani");
  await dugme("Uredi vozilo").click();
  await glavni().getByLabel("Registracija").fill("A12-B-345");
  await dugme("Sačuvaj").first().click();
  await ocekuj(tekst("Vozilo A12-B-345 je već u knjizi"), "greška duplikat (uredi)");
});

await korak("Nepostojeći ekran vodi na Pregled; termin se ne pomjera u prošlost", async () => {
  await idi("/nesto-sto-ne-postoji");
  await ocekuj(page.getByRole("heading", { name: "Pregled" }), "Pregled umjesto prazne stranice");
  await idi("/termini");
  const red = glavni().locator("div", { hasText: "Veliki servis" }).filter({ has: page.getByRole("button", { name: "Pomjeri" }) }).last();
  await red.getByRole("button", { name: "Pomjeri" }).click();
  const juce = sada(); juce.setDate(juce.getDate() - 1);
  await glavni().locator('input[type="date"]').last().fill(juce.toISOString().slice(0, 10));
  await glavni().getByRole("button", { name: "Sačuvaj", exact: true }).click();
  await toast("Taj datum je prošao");
  const [{ n }] = await sql("SELECT COUNT(*) AS n FROM termin WHERE opis LIKE 'Veliki servis%' AND datum < date('now','localtime')");
  if (n) throw new Error("termin je pomjeren u prošlost");
});

await korak("Cijena promijenjena u servisu ide na fakturu, cjenovnik ostaje isti", async () => {
  const cjenovnik = async () =>
    (await sql("SELECT cijena FROM stavka WHERE naziv = 'Zamjena motornog ulja i filtera'"))[0].cijena;
  const prije = await cjenovnik(); // 27 (promijenjeno u koraku „Stavke“)
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).click();
  await dugme("+ Zamjena ulja").click();
  await dugme("+ Filter ulja").click();
  const cijena = glavni().getByLabel("Cijena").first();
  await cijena.fill("40,00");
  await ocekuj(tekst(`samo za ovaj servis (cjenovnik ${prije.toFixed(2).replace(".", ",")})`), "napomena o cijeni");
  await snimi("17-cijena-samo-za-servis");
  await dugme("+ Zamjena ulja").click(); // drugi klik = količina 2, cijena ostaje 40
  if ((await cijena.inputValue()) !== "40,00") throw new Error("drugi klik je vratio cijenu: " + (await cijena.inputValue()));
  await glavni().getByLabel("Količina").first().fill("1");
  await dugme("Sačuvaj servis").click();
  await toast("je spremna za štampu");
  // 40 + 18 = 58
  await ocekuj(page.getByText("58,00 KM").first(), "ukupno 58,00 na fakturi");
  const fakturaUrl = page.url();
  await ocekuj(page.locator("tr, div").filter({ hasText: "Zamjena motornog ulja i filtera" }).getByText("40,00").first(), "40,00 u redu fakture");
  if ((await cjenovnik()) !== prije) throw new Error(`cjenovnik se promijenio: ${prije} → ${await cjenovnik()}`);
  await idi("/stavke");
  const polje = page.getByLabel("Cijena za Zamjena motornog ulja i filtera");
  if ((await polje.inputValue()) !== prije.toFixed(2).replace(".", ",")) throw new Error("Stavke: " + (await polje.inputValue()));
  await idi("/novi-servis");
  await dugme("+ Zamjena ulja").click();
  const nova = await glavni().getByLabel("Cijena").first().inputValue();
  if (nova !== prije.toFixed(2).replace(".", ",")) throw new Error("novi servis dobio cijenu " + nova);
  if (await tekst("samo za ovaj servis (cjenovnik").count()) throw new Error("napomena bez promjene cijene");
  // promjena cjenovnika ne dira izdanu fakturu
  await idi("/stavke");
  await polje.fill("33,00");
  await dugme("Sačuvaj cijene").click();
  await toast("Cijena je sačuvana");
  await page.goto(fakturaUrl);
  await ocekuj(page.getByText("58,00 KM").first(), "faktura i dalje 58,00");
});

await korak("Stavke: podsjetnik za uslugu (dodaj, provjera, nova stavka sa podsjetnikom)", async () => {
  await idi("/stavke");
  const dugmePodsj = page.getByLabel("Podsjetnik za Kompjuterska dijagnostika");
  if ((await dugmePodsj.innerText()) !== "+ Dodaj podsjetnik") throw new Error("dijagnostika već ima podsjetnik");
  await dugmePodsj.click();
  await glavni().getByLabel("Naziv podsjetnika (vidi se u Obavijestima)").fill("Provjera grešaka");
  await dugme("Sačuvaj podsjetnik").click();
  await ocekuj(tekst("Upišite za koliko mjeseci ili kilometara"), "greška bez roka");
  await glavni().getByLabel("Za koliko mjeseci").fill("6");
  await dugme("Sačuvaj podsjetnik").click();
  await toast("Podsjetnik za „Kompjuterska dijagnostika“ je sačuvan");
  if ((await dugmePodsj.innerText()) !== "za 6 mjeseci") throw new Error("kolona podsjetnika: " + (await dugmePodsj.innerText()));
  const [st] = await sql("SELECT razlog, interval_mj, interval_km FROM stavka WHERE naziv = 'Kompjuterska dijagnostika'");
  if (st.razlog !== "Provjera grešaka" || st.interval_mj !== 6 || st.interval_km !== null) throw new Error(JSON.stringify(st));
  // nova stavka odmah sa podsjetnikom
  await dugme("Nova stavka").click();
  await page.getByPlaceholder("npr. Zamjena svjećica").fill("Zamjena antifriza");
  await page.getByPlaceholder("0,00").fill("40");
  await glavni().getByLabel("Podsjeti za (mj.)").fill("24");
  await glavni().getByRole("button", { name: "Sačuvaj", exact: true }).click();
  await toast("Stavka „Zamjena antifriza“ je dodana");
  if ((await page.getByLabel("Podsjetnik za Zamjena antifriza").innerText()) !== "za 2 godine") throw new Error("antifriz bez podsjetnika");
  await snimi("18-stavke-podsjetnik");
  // ukloni podsjetnik antifriza
  await page.getByLabel("Podsjetnik za Zamjena antifriza").click();
  await dugme("Ukloni").click();
  await toast("je uklonjen");
  if ((await page.getByLabel("Podsjetnik za Zamjena antifriza").innerText()) !== "+ Dodaj podsjetnik") throw new Error("podsjetnik nije uklonjen");
});

await korak("Novi servis: datum podsjetnika po izboru + vlastiti podsjetnik", async () => {
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).click();
  await dugme("+ Dijagnostika").click();
  const rokDijag = glavni().getByLabel("Datum podsjetnika Provjera grešaka");
  if ((await rokDijag.inputValue()) !== zaMjeseci(6)) throw new Error("ponuđeni rok: " + (await rokDijag.inputValue()));
  const redDijag = glavni().locator("div", { has: page.getByLabel("Datum podsjetnika Provjera grešaka") }).last();
  await redDijag.getByRole("button", { name: "3 mj", exact: true }).click();
  if ((await rokDijag.inputValue()) !== zaMjeseci(3)) throw new Error("brzi izbor 3 mj: " + (await rokDijag.inputValue()));
  await rokDijag.fill(zaDana(45)); // bilo koji dan
  // vlastiti podsjetnik
  await dugme("Dodaj podsjetnik").click();
  const razlog = glavni().getByLabel("Zbog čega je podsjetnik");
  if ((await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))) !== "Zbog čega je podsjetnik")
    throw new Error("fokus nije na „Zbog čega?“");
  await page.keyboard.type("Zamjena kočionih diskova");
  await dugme("Napravi i fakturu").click();
  await dugme("Sačuvaj servis").click();
  await toast("Odaberite datum za podsjetnik „Zamjena kočionih diskova“");
  const redVlastiti = glavni().locator("div", { has: page.getByLabel("Zbog čega je podsjetnik") }).last();
  await redVlastiti.locator('input[type="date"]').fill(isoLokalno(sada()));
  await dugme("Sačuvaj servis").click();
  await toast("mora biti poslije datuma servisa");
  await redVlastiti.getByRole("button", { name: "1 mj", exact: true }).click();
  // prazan dodatni red se ne snima; red sa tekstom bez datuma se ne smije izgubiti
  await dugme("Dodaj podsjetnik").click();
  await snimi("19-novi-servis-podsjetnici");
  await dugme("Sačuvaj servis").click();
  await toast("Servis je upisan");
  const [{ id }] = await sql("SELECT id FROM vozilo WHERE registracija = 'A12-K-778'");
  const p = await sql("SELECT razlog, rok_datum FROM podsjetnik WHERE vozilo_id = ? AND uradjen_servis_id IS NULL AND razlog IN ('Provjera grešaka', 'Zamjena kočionih diskova') ORDER BY razlog", [id]);
  const ocekivano = [
    { razlog: "Provjera grešaka", rok_datum: zaDana(45) },
    { razlog: "Zamjena kočionih diskova", rok_datum: zaMjeseci(1) },
  ];
  if (JSON.stringify(p) !== JSON.stringify(ocekivano)) throw new Error("u bazi: " + JSON.stringify(p));
  await ocekuj(page.getByRole("heading", { name: "VW Caddy 2.0 TDI" }), "stranica vozila");
  await ocekuj(glavni().getByText("Zamjena kočionih diskova"), "vlastiti podsjetnik na vozilu");
  await ocekuj(glavni().getByText(fmtDat(zaMjeseci(1))).first(), "datum vlastitog podsjetnika");
});

// ── Termini po mjesecima (podsjetnici iz servisa su i u Terminima) ──
await korak("Termini: podsjetnik iz servisa je u Terminima, raspored po mjesecima, „Zakaži termin“", async () => {
  await idi("/termini");
  const mjesec = zaMjeseci(1).slice(0, 7);
  const godine = page.getByRole("group", { name: "Godina" });
  await godine.getByRole("button", { name: mjesec.slice(0, 4), exact: true }).click();
  const kartica = page.getByRole("button", { name: new RegExp(`^${MJESECI_TEST[Number(mjesec.slice(5)) - 1]} ${mjesec.slice(0, 4)}:`) });
  const brojevi = async () => (await kartica.getAttribute("aria-label")).match(/(\d+) zakazano, (\d+) podsjetnika/).slice(1).map(Number);
  // podsjetnici se učitaju malo poslije termina — sačekaj
  for (let i = 0; i < 50 && (await brojevi())[1] < 1; i++) await page.waitForTimeout(100);
  const [z0, p0] = await brojevi();
  if (p0 < 1) throw new Error("vlastiti podsjetnik (korak 33) nije u Terminima za " + mjesec);
  await ocekuj(page.getByLabel("Popunjenost po mjesecima"), "pregled 12 mjeseci");
  await snimi("23-termini-po-mjesecima");
  // klik na mjesec → samo taj mjesec
  await kartica.click();
  await ocekuj(tekst("Prikazan je samo"), "filter mjeseca");
  const red = glavni().locator("[data-podsjetnik]", { hasText: "Zamjena kočionih diskova" });
  await ocekuj(red, "red podsjetnika u mjesecu");
  await ocekuj(red.getByText("podsjetnik"), "oznaka podsjetnik");
  await red.getByRole("button", { name: "Zakaži termin" }).click();
  await red.getByLabel("Vrijeme termina").fill("10:00");
  await red.getByRole("button", { name: "Zakaži", exact: true }).click();
  await toast("Zakazano: Emir Hodžić dolazi");
  const [z1, p1] = await brojevi();
  if (z1 !== z0 + 1 || p1 !== p0 - 1) throw new Error(`mjesec: prije ${z0}+${p0}, poslije ${z1}+${p1}`);
  const termin = glavni().locator("div", { hasText: "Zamjena kočionih diskova" }).filter({ has: page.getByRole("button", { name: "Pomjeri" }) }).last();
  await ocekuj(termin.getByText("10:00"), "zakazani termin u mjesecu");
  if (await glavni().locator("[data-podsjetnik]", { hasText: "Zamjena kočionih diskova" }).count()) throw new Error("podsjetnik ostao pored termina");
  await dugme(`Prikaži cijelu ${mjesec.slice(0, 4)}.`).click();
  // izbor godine: sljedeća godina ima svih 12 mjeseci, i novembar i decembar
  const sljedeca = String(sada().getFullYear() + 1);
  await godine.getByRole("button", { name: sljedeca, exact: true }).click();
  for (const m of ["Januar", "Novembar", "Decembar"])
    await ocekuj(page.getByRole("button", { name: new RegExp(`^${m} ${sljedeca}:`) }), `${m} ${sljedeca}`);
  const kartice = page.getByLabel("Popunjenost po mjesecima").getByRole("button");
  if ((await kartice.count()) !== 12) throw new Error("mjeseci u godini: " + (await kartice.count()));
  await snimi("24-termini-sljedeca-godina");
  await godine.getByRole("button", { name: String(sada().getFullYear()), exact: true }).click();
});

// ── QA nalazi (izvještaj 29.11.2026) ──
const exec = (query, values = []) => pozoviMost("plugin:sql|execute", { db: "sqlite:knjiga.db", query, values });
/** Kao idi, ali sa ponovnim učitavanjem (kad je baza mijenjana mimo aplikacije); prijava lozinkom iz koraka 17. */
const idiSvjeze = async (hash) => {
  await idi(hash);
  await page.reload();
  await page.waitForLoadState("networkidle");
  const prijava = page.getByRole("heading", { name: "Dobro došli" });
  await prijava.or(glavni()).first().waitFor();
  if (await prijava.isVisible()) {
    await page.getByLabel("Lozinka").fill("4321");
    await dugme("Uđi").click();
    await glavni().waitFor();
  }
};
const redPoziva = (ime) =>
  glavni().locator("div", { hasText: ime }).filter({ has: page.getByRole("button", { name: "Nazvao sam" }) }).last();

await korak("QA #1/#15: „Dolazi“ ne gasi podsjetnik zauvijek; otkazan termin i Obavijesti vraćaju na zvanje", async () => {
  await idiSvjeze("/");
  await redPoziva("Haris Delić").getByRole("button", { name: "Nazvao sam" }).click();
  await redPoziva("Haris Delić").getByRole("button", { name: "Dolazi", exact: true }).click();
  await dugme("Bez datuma").click();
  await ocekuj(tekst("Dolazi na servis"), "Haris: dolazi");
  // 15 dana kasnije, a nije došao → opet za zvanje
  await exec("UPDATE podsjetnik SET datum_poziva = ? WHERE rezultat_poziva = 'dolazi' AND id NOT IN (SELECT podsjetnik_id FROM termin WHERE podsjetnik_id IS NOT NULL)", [zaDana(-15)]);
  await idiSvjeze("/");
  await ocekuj(redPoziva("Haris Delić"), "Haris ponovo za zvanje poslije 14 dana");
  // Jasmin ima termin iz poziva (korak 23) → otkaži ga → opet za zvanje
  await idiSvjeze("/termini");
  const t = glavni().locator("div", { hasText: "Jasmin Čolić" }).filter({ has: page.getByRole("button", { name: "Otkaži" }) }).last();
  await t.getByRole("button", { name: "Otkaži" }).click();
  await dugme("Da, otkaži").click();
  await toast("je otkazan");
  await idiSvjeze("/");
  await ocekuj(redPoziva("Jasmin Čolić"), "Jasmin ponovo za zvanje poslije otkazanog termina");
  // „Ne treba mu“ od juče → Obavijesti → Vrati na zvanje
  await redPoziva("Haris Delić").getByRole("button", { name: "Nazvao sam" }).click();
  await redPoziva("Haris Delić").getByRole("button", { name: "Ne treba mu" }).click();
  await exec("UPDATE podsjetnik SET datum_poziva = ? WHERE rezultat_poziva = 'netreba'", [zaDana(-1)]);
  await idiSvjeze("/obavijesti");
  const red = glavni().locator('[role="button"]', { hasText: "Haris Delić" }).filter({ hasText: "Ne treba mu" });
  await red.getByRole("button", { name: "Vrati na zvanje" }).click();
  await toast("Haris Delić je vraćen na listu za zvanje");
  const [{ n }] = await sql("SELECT COUNT(*) AS n FROM podsjetnik WHERE rezultat_poziva = 'netreba'");
  if (n) throw new Error("rezultat poziva nije poništen");
});

await korak("QA #2: izdana faktura pamti kupca i firmu", async () => {
  const [f] = await sql("SELECT f.id, k.id AS kid FROM faktura f JOIN servis s ON s.id = f.servis_id JOIN vozilo v ON v.id = s.vozilo_id JOIN klijent k ON k.id = v.klijent_id WHERE f.broj = 112 AND f.godina = 2026");
  await exec("UPDATE klijent SET ime = 'Promijenjeno Ime', adresa = 'Nova adresa 1' WHERE id = ?", [f.kid]);
  await idiSvjeze(`/faktura/${f.id}`);
  const t = await glavni().innerText();
  await exec("UPDATE klijent SET ime = 'Emir Hodžić', adresa = 'Viteška 14, 74250 Maglaj' WHERE id = ?", [f.kid]);
  if (t.includes("Promijenjeno Ime") || !t.includes("Emir Hodžić")) throw new Error("faktura je preuzela novo ime klijenta");
  // naziv firme je u koraku „Postavke“ promijenjen u „… Test“; faktura izdana prije toga ga ne smije imati
  if (t.includes("Autoservis Arnel Test")) throw new Error("stara faktura prikazuje nove podatke firme");
});

await korak("QA #3: servis u budućnosti se odbija; naknadni servis → faktura sa današnjim datumom", async () => {
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).click();
  await dugme("+ Dijagnostika").click();
  await glavni().locator('input[type="date"]').first().fill(zaDana(1));
  await dugme("Sačuvaj servis").click();
  await toast("Datum servisa ne može biti u budućnosti");
  await glavni().locator('input[type="date"]').first().fill(zaDana(-10));
  await ocekuj(tekst("faktura dobija današnji datum"), "napomena o datumu fakture");
  await dugme("Sačuvaj servis").click();
  await toast("spremna za štampu");
  await ocekuj(tekst("Datum usluge"), "red Datum usluge na fakturi");
  await ocekuj(glavni().getByText(fmtDat(zaDana(-10))), "datum usluge");
  const [f] = await sql("SELECT f.datum FROM faktura f ORDER BY f.id DESC LIMIT 1");
  if (f.datum !== zaDana(0)) throw new Error("datum izdavanja: " + f.datum);
});

await korak("QA #4/#8/#6: žiralno traži fakturu; djelimično sa svim → gotovina; km se ne izmišlja", async () => {
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).click();
  await dugme("+ Dijagnostika").click();
  await dugme("Napravi i fakturu").click(); // isključi
  await dugme("Žiralno").click();
  const kv = dugme("Napravi i fakturu");
  if ((await kv.getAttribute("aria-pressed")) !== "true" || !(await kv.isDisabled())) throw new Error("faktura nije obavezna za žiralno");
  await ocekuj(tekst("obavezna za žiralno"), "objašnjenje");
  await dugme("Djelimično").click();
  if ((await kv.getAttribute("aria-pressed")) !== "false") throw new Error("kvačica nije vraćena na izbor korisnika");
  await kv.click(); // uključi ponovo
  await page.getByPlaceholder("0,00").fill("30");
  await dugme("Sačuvaj servis").click();
  await toast("spremna za štampu");
  await ocekuj(page.getByRole("heading", { name: /^\d{3}\/2026$/ }), "otvorena faktura");
  const tf = (await glavni().innerText()).replace(/\s+/g, " ");
  if (!tf.includes("Način plaćanja Gotovina") || !tf.includes("Plaćena")) throw new Error("faktura nije plaćena gotovinom");
  if (await glavni().getByText("Djelimično", { exact: true }).count()) throw new Error("na fakturi i dalje piše Djelimično");
  const reg = await glavni().getByText(/^Reg\. A12-K-778/).first().innerText();
  if (reg.includes("km")) throw new Error("km na fakturi bez očitanja: " + reg);
  const [s] = await sql("SELECT km FROM servis ORDER BY id DESC LIMIT 1");
  if (s.km !== null) throw new Error("servis km: " + s.km);
});

await korak("QA #7: storno poništava servis (podsjetnici kao prije)", async () => {
  const [{ id: vid }] = await sql("SELECT id FROM vozilo WHERE registracija = 'A12-K-778'");
  const prije = await sql("SELECT id FROM podsjetnik WHERE vozilo_id = ? AND uradjen_servis_id IS NULL ORDER BY id", [vid]);
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).click();
  await dugme("+ Zamjena ulja").click();
  await dugme("Sačuvaj servis").click();
  await toast("spremna za štampu");
  await dugme("Storniraj fakturu…").click();
  await ocekuj(tekst("Servis se poništava"), "objašnjenje storna");
  await dugme("Da, storniraj").click();
  await toast("je stornirana");
  const poslije = await sql("SELECT id FROM podsjetnik WHERE vozilo_id = ? AND uradjen_servis_id IS NULL ORDER BY id", [vid]);
  if (JSON.stringify(poslije) !== JSON.stringify(prije)) throw new Error(`podsjetnici prije ${JSON.stringify(prije)}, poslije ${JSON.stringify(poslije)}`);
});

await korak("QA #9: „Servisa ovaj mjesec“ ne broji stornirane", async () => {
  const [a] = await sql(`SELECT COUNT(*) AS n FROM servis s LEFT JOIN faktura f ON f.id = s.faktura_id
     WHERE s.obrisan_at IS NULL AND COALESCE(f.status, '') <> 'stornirana' AND substr(s.datum, 1, 7) = strftime('%Y-%m', 'now', 'localtime')`);
  await idiSvjeze("/");
  const broj = (await glavni().innerText()).replace(/\s+/g, " ").match(/Servisa ovaj mjesec (\d+)/)?.[1];
  if (Number(broj) !== a.n) throw new Error(`kartica ${broj}, bez storniranih ${a.n}`);
});

await korak("QA #5: klijent koji duguje se ne može obrisati", async () => {
  const [{ id }] = await sql("SELECT id FROM klijent WHERE ime = 'Drvo-Prom d.o.o.'");
  await idiSvjeze(`/klijent/${id}`);
  await dugme("Uredi").first().click();
  await dugme("Obriši klijenta…").click();
  await ocekuj(tekst("Prije brisanja upišite uplatu"), "upozorenje o dugu");
  if (await dugme("Da, obriši").count()) throw new Error("ponuđeno brisanje klijenta sa dugom");
  await dugme("U redu").click();
});

await korak("QA #10: isti telefon → upozorenje, pa „Ipak dodaj“", async () => {
  await idi("/klijenti");
  await dugme("Novi klijent").first().click();
  await page.getByPlaceholder("npr. Amir Kovačević").fill("Prodavac Test");
  await page.getByPlaceholder("06x xxx xxx").fill("061-234-567");
  await page.getByPlaceholder("A12-B-345").fill("P11-T-001");
  await page.getByPlaceholder("npr. VW Golf 6 1.9 TDI").fill("Škoda Fabia");
  await dugme("Dodaj i nastavi").click();
  await ocekuj(tekst("već ima Emir Hodžić"), "upozorenje o istom telefonu");
  if ((await sql("SELECT COUNT(*) AS n FROM klijent WHERE ime = 'Prodavac Test'"))[0].n) throw new Error("upisan bez potvrde");
  await dugme("Ipak dodaj novog klijenta").click();
  await toast("Prodavac Test je dodan među klijente");
});

await korak("QA #13/#11: promjena vlasnika, pa brisanje vozila otkazuje termin (a vozilo sa dugom ne)", async () => {
  const [{ id: vid }] = await sql("SELECT id FROM vozilo WHERE registracija = 'P11-T-001'");
  await idiSvjeze(`/vozilo/${vid}`);
  await dugme("Uredi vozilo").click();
  await dugme("Promijeni vlasnika…").click();
  await glavni().getByLabel("Novi vlasnik").fill("nermina");
  await glavni().getByRole("button", { name: /Nermina Avdić/ }).click();
  await dugme("Da, prebaci").click();
  await toast("P11-T-001 je sada kod Nermina Avdić");
  const [v] = await sql("SELECT k.ime FROM vozilo v JOIN klijent k ON k.id = v.klijent_id WHERE v.id = ?", [vid]);
  if (v.ime !== "Nermina Avdić") throw new Error("vlasnik: " + v.ime);
  // termin za ovo vozilo, pa brisanje vozila
  await exec("INSERT INTO termin (vozilo_id, datum, opis) VALUES (?, ?, 'Test termin')", [vid, zaDana(3)]);
  await idiSvjeze(`/vozilo/${vid}`);
  await dugme("Uredi vozilo").click();
  await dugme("Obriši vozilo…").click();
  await ocekuj(tekst("zakazani termini ovog vozila se otkazuju"), "potvrda spominje termine");
  await dugme("Da, obriši").click();
  await toast("je obrisano");
  const [t] = await sql("SELECT status FROM termin WHERE opis = 'Test termin'");
  if (t.status !== "otkazan") throw new Error("termin: " + t.status);
  // Caddy ima neplaćenu žiralno fakturu → ne može se obrisati
  const [{ id: caddy }] = await sql("SELECT id FROM vozilo WHERE registracija = 'A12-K-778'");
  await exec("INSERT INTO servis (vozilo_id, datum, opis, nacin_placanja) VALUES (?, ?, 'dug', 'kasnije')", [caddy, zaDana(0)]);
  const [{ sid }] = await sql("SELECT MAX(id) AS sid FROM servis");
  await exec("INSERT INTO servis_stavka (servis_id, opis, vrsta, kolicina, jm, cijena) VALUES (?, 'Rad', 'rad', 1, 'usl.', 10)", [sid]);
  await idiSvjeze(`/vozilo/${caddy}`);
  await dugme("Uredi vozilo").click();
  await dugme("Obriši vozilo…").click();
  await dugme("Da, obriši").click();
  await ocekuj(tekst("Prije brisanja upišite uplatu"), "greška: vozilo sa dugom");
});

await korak("QA #12: uplata sa datumom (platio juče)", async () => {
  await idiSvjeze("/servisi?tab=dug");
  await glavni().getByRole("button", { name: "Uplata…" }).first().click();
  await glavni().getByLabel("Datum uplate").fill(zaDana(-1));
  await page.getByPlaceholder("0,00").fill("5");
  await dugme("Upiši uplatu").click();
  await toast("je platio 5,00 KM");
  const [u] = await sql("SELECT datum, iznos FROM uplata ORDER BY id DESC LIMIT 1");
  if (u.datum !== zaDana(-1) || u.iznos !== 5) throw new Error(JSON.stringify(u));
});

await korak("QA #14: kod za oporavak uklanja zaboravljenu lozinku", async () => {
  await idi("/postavke");
  await dugme("Napravi novi kod…").click();
  const kod = (await glavni().getByLabel("Kod za oporavak").innerText()).trim();
  if (!/^\d{4}-\d{4}$/.test(kod)) throw new Error("kod: " + kod);
  await snimi("20-kod-za-oporavak");
  await dugme("Zapisao sam").click();
  await dugme("Zaključaj").click();
  await ocekuj(page.getByRole("heading", { name: "Dobro došli" }), "ekran Prijava");
  await dugme("Zaboravili ste lozinku?").click();
  await page.getByLabel("Kod za oporavak").fill("0000-0000");
  await dugme("Ukloni lozinku").click();
  await ocekuj(tekst("Kod nije tačan"), "pogrešan kod");
  await page.getByLabel("Kod za oporavak").fill(kod.replace("-", " "));
  await dugme("Ukloni lozinku").click();
  await ocekuj(page.getByRole("heading", { name: "Postavke" }), "ušao bez lozinke");
  if (store.get("lozinka_hash") !== null) throw new Error("lozinka nije uklonjena");
});

// ── Kopije na HDD i USB, vraćanje na novom računaru ──
const USB = join(IZLAZ, "usb", "Servisna knjiga");
const fajlovi = async (f) => (await import("node:fs")).readdirSync(f).filter((x) => x.endsWith(".db"));

await korak("Kopije: USB folder → svaka kopija na računaru i na USB stiku", async () => {
  await idi("/postavke");
  dijalog = USB;
  await dugme("Odaberi folder na USB-u…").click();
  await toast("USB stik je podešen i kopija je napravljena na njemu");
  dijalog = null;
  await ocekuj(tekst("priključen · zadnja danas u"), "status USB-a");
  const prije = (await fajlovi(USB)).length;
  await dugme("Napravi kopiju sada").click();
  await toast("Kopija je napravljena na računaru i na USB stiku");
  if ((await fajlovi(USB)).length !== prije + 1) throw new Error("kopija nije na USB-u");
  const naUsb = (await fajlovi(USB)).sort().at(-1);
  if (!(await fajlovi(join(IZLAZ, "kopije"))).includes(naUsb)) throw new Error("ista kopija nije i na računaru");
  await snimi("21-kopije-usb");
});

await korak("Kopije: USB nije priključen → kopija samo na računaru, bez greške", async () => {
  dijalog = "/nepostojeci-usb-disk/Servisna knjiga";
  await dugme("Promijeni…").first().click();
  await toast("kopija na njega nije uspjela");
  await ocekuj(tekst("nije priključen — kopija se napravi sama čim ga priključite"), "status: nije priključen");
  await dugme("Napravi kopiju sada").click();
  await toast("USB stik nije priključen");
  dijalog = USB;
  await dugme("Promijeni…").first().click();
  await toast("USB stik je podešen");
  dijalog = null;
});

await korak("Kopije: kopija odmah nakon sačuvanog servisa (i nakon izmjene u Postavkama)", async () => {
  const zadnja = async () => (await pozoviMost("lista_kopija", { usb: USB })).glavne[0].putanja;
  const prije = await zadnja();
  await glavni().getByLabel("Naziv servisa").fill("Autoservis Arnel");
  await glavni().getByLabel("Naziv servisa").blur();
  await toast("Podaci o servisu su sačuvani");
  await page.waitForTimeout(4000);
  const l = await pozoviMost("lista_kopija", { usb: USB });
  if (l.glavne[0].putanja === prije || l.glavne[0].vrsta !== "promjena") throw new Error("nema kopije nakon izmjene: " + JSON.stringify(l.glavne[0]));
  if (l.usb[0].putanja.split("/").at(-1) !== l.glavne[0].putanja.split("/").at(-1)) throw new Error("kopija nije na USB-u");
  // sačuvan servis → kopija za par sekundi, bez čekanja 5 minuta
  const poslijePostavki = await zadnja();
  await page.waitForTimeout(1100); // kopije se razlikuju po sekundi u nazivu
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).click();
  await dugme("+ Dijagnostika").click();
  await dugme("Sačuvaj servis").click();
  await toast("Upisano u knjigu");
  const [{ id: servisId }] = await sql("SELECT MAX(id) AS id FROM servis");
  await page.waitForTimeout(4000);
  const k = await zadnja();
  if (k === poslijePostavki) throw new Error("nema kopije nakon sačuvanog servisa");
  const uKopiji = execFileSync("sqlite3", [k, `SELECT COUNT(*) FROM servis WHERE id = ${servisId}`]).toString().trim();
  if (uKopiji !== "1") throw new Error("sačuvani servis nije u kopiji");
  if ((await pozoviMost("lista_kopija", { usb: USB })).glavne.length > 20) throw new Error("čuva se više od 20 kopija istog dana");
});

await korak("Kopije: USB utaknut poslije → kopija se sama napravi; upozorenje na Pregledu dok ga nema", async () => {
  // „Izvučen“ stik: folder se ne može napraviti (kao kad disk E: ne postoji) — ispod običnog fajla.
  const STIK = join(IZLAZ, "usb2");
  writeFileSync(STIK, "");
  const USB2 = join(STIK, "Servisna knjiga");
  store.set("folder_kopija_usb", USB2);
  try {
  await page.addInitScript(() => (window.__USB_PROVJERA_MS = 400));
  await idiSvjeze("/");
  const upozorenje = page.getByRole("alert").filter({ hasText: "Na USB stiku još nema nijedne kopije" });
  await ocekuj(upozorenje, "upozorenje na Pregledu");
  await snimi("30-usb-upozorenje");
  await page.waitForTimeout(6000); // straža radi, ali stika nema → ništa
  if ((await pozoviMost("lista_kopija", { usb: USB2 })).usb.length) throw new Error("kopija na USB koji nije utaknut");
  rmSync(STIK);
  mkdirSync(USB2, { recursive: true }); // „utaknut“
  await toast("USB stik je priključen");
  const l = await pozoviMost("lista_kopija", { usb: USB2 });
  if (l.usb[0]?.vrsta !== "usb" || l.usb[0].vrijeme !== l.glavne[0].vrijeme) throw new Error("USB nema najnoviju kopiju: " + JSON.stringify(l.usb[0]));
  await upozorenje.waitFor({ state: "hidden", timeout: 5000 }).catch(() => { throw new Error("upozorenje ostalo"); });
  const prije = l.glavne.length;
  await page.waitForTimeout(2000); // stik ima najnovije → nema novih kopija
  if ((await pozoviMost("lista_kopija", { usb: USB2 })).glavne.length !== prije) throw new Error("pravi kopije u krug");
  } finally {
    store.set("folder_kopija_usb", USB);
  }
});

await korak("Novi računar: prazna knjiga → „Vrati podatke iz kopije…“ sa USB-a (podaci i postavke)", async () => {
  const usbKopija = join(USB, (await fajlovi(USB)).sort().at(-1));
  const [{ n: klijenata }] = await sql("SELECT COUNT(*) AS n FROM klijent WHERE obrisan_at IS NULL");
  // „novi računar“: bez klijenata i sa drugim podacima firme
  await exec("UPDATE klijent SET obrisan_at = datetime('now')");
  store.set("firma", { ...store.get("firma"), naziv: "Prazno" });
  await idiSvjeze("/");
  await ocekuj(tekst("Prelazite na novi računar?"), "ponuda za vraćanje na praznoj knjizi");
  await snimi("22-prazna-knjiga-vrati");
  dijalog = usbKopija;
  await dugme("Vrati podatke iz kopije…").click();
  await toast("Podaci i postavke su vraćeni iz kopije");
  dijalog = null;
  const [{ n }] = await sql("SELECT COUNT(*) AS n FROM klijent WHERE obrisan_at IS NULL");
  if (n !== klijenata) throw new Error(`klijenata ${n}, a bilo ih je ${klijenata}`);
  if (store.get("firma")?.naziv !== "Autoservis Arnel") throw new Error("postavke nisu vraćene: " + store.get("firma")?.naziv);
  if (store.get("folder_kopija_usb") !== USB) throw new Error("USB folder ovog računara je pregažen");
  if (await tekst("Prelazite na novi računar?").count()) throw new Error("ponuda ostala poslije vraćanja");
});

await korak("Obavijesti: obriši podsjetnik → nestane i sa vozila, ostane u historiji vozila, pa Vrati", async () => {
  const bedz = async () => Number((await page.getByRole("link", { name: /Obavijesti/ }).innerText()).match(/\d+/)?.[0] ?? 0);
  await idiSvjeze("/obavijesti");
  const prije = await bedz();
  const oznaka = await glavni().locator('[role="button"]', { hasText: "Treba nazvati" }).first()
    .getByRole("button", { name: /^Obriši podsjetnik/ }).getAttribute("aria-label");
  const [, razlog, ime] = oznaka.match(/^Obriši podsjetnik (.+) za (.+)$/);
  const red = glavni().locator('[role="button"]', { hasText: razlog }).filter({ hasText: ime }).first();
  await red.getByRole("button", { name: oznaka, exact: true }).click();
  await red.getByRole("button", { name: "Ne", exact: true }).click(); // predomislio se
  await red.getByRole("button", { name: oznaka, exact: true }).click();
  await red.getByRole("button", { name: "Da, obriši" }).click();
  await toast("Ostaje u historiji vozila");
  if (await glavni().getByRole("button", { name: oznaka, exact: true }).count()) throw new Error("obrisan podsjetnik i dalje u Obavijestima");
  if ((await bedz()) !== prije - 1) throw new Error(`bedž ${await bedz()}, a bio je ${prije}`);
  const [p] = await sql("SELECT id, vozilo_id, razlog FROM podsjetnik WHERE obrisan_at IS NOT NULL");
  // vozilo: nije u „Sljedeće na redu“, jeste u „Obrisani podsjetnici“
  await idiSvjeze(`/vozilo/${p.vozilo_id}`);
  const historija = glavni().getByLabel("Obrisani podsjetnici");
  await ocekuj(historija.getByText(p.razlog), "obrisan podsjetnik u historiji vozila");
  const aktivni = await sql("SELECT COUNT(*) AS n FROM podsjetnik WHERE vozilo_id = ? AND razlog = ? AND obrisan_at IS NULL AND uradjen_servis_id IS NULL", [p.vozilo_id, p.razlog]);
  const naRedu = await glavni().getByText(p.razlog, { exact: true }).count();
  if (naRedu !== 1 + aktivni[0].n) throw new Error(`„${p.razlog}“ se na vozilu vidi ${naRedu} puta`);
  await snimi("24b-obrisan-podsjetnik-na-vozilu");
  const [{ klijent_id }] = await sql("SELECT klijent_id FROM vozilo WHERE id = ?", [p.vozilo_id]);
  await idiSvjeze(`/klijent/${klijent_id}`);
  await ocekuj(glavni().getByLabel("Obrisani podsjetnici").getByText(p.razlog), "obrisan podsjetnik i na profilu klijenta");
  await idiSvjeze(`/vozilo/${p.vozilo_id}`);
  await historija.getByRole("button", { name: "Vrati" }).click();
  await toast("je vraćen u Obavijesti");
  await idiSvjeze("/obavijesti");
  await ocekuj(glavni().getByRole("button", { name: oznaka, exact: true }), "vraćen podsjetnik opet u Obavijestima");
  if ((await bedz()) !== prije) throw new Error("bedž nije vraćen");
});

await korak("Obavijesti: „Treba nazvati sada“ = broj na zvonu; Obriši sve… (izbor + druga potvrda), pa Vrati sve", async () => {
  const bedz = async () => Number((await page.getByRole("link", { name: /Obavijesti/ }).innerText()).match(/\d+/)?.[0] ?? 0);
  const obrisanih = async () => (await sql("SELECT COUNT(*) AS n FROM podsjetnik WHERE obrisan_at IS NOT NULL"))[0].n;
  await idiSvjeze("/obavijesti");
  const prije = await bedz();
  const brojevi = glavni().getByLabel("Brojevi obavijesti");
  const treba = Number((await brojevi.getByText("Treba nazvati sada").innerText()).match(/\d+/)[0]);
  if (treba !== prije) throw new Error(`„Treba nazvati sada“ ${treba}, a na zvonu ${prije}`);
  const prijeBrisanja = await obrisanih();

  const otvori = async () => {
    await dugme("Obriši sve…").click();
    const d = glavni().getByRole("dialog", { name: "Obriši obavijesti" });
    await d.getByLabel(/Sve kojima je rok prošao/).check();
    const n = Number((await d.getByRole("button", { name: /^Obriši \d+ podsjetnik/ }).innerText()).match(/\d+/)[0]);
    await d.getByRole("button", { name: /^Obriši \d+ podsjetnik/ }).click();
    await ocekuj(d.getByText(`Sigurno obrisati ${n} podsjetnik`), "druga potvrda");
    return [d, n];
  };
  let [d, n] = await otvori();
  await d.getByRole("button", { name: "Ne, odustani" }).click();
  if ((await obrisanih()) !== prijeBrisanja) throw new Error("„Ne, odustani“ je ipak obrisao");
  [d, n] = await otvori();
  if (n < 2) throw new Error("premalo podsjetnika koji kasne za test: " + n);
  await d.getByRole("button", { name: /^Da, obriši/ }).click();
  await toast(`Obrisano ${n} podsjetnik`);
  if ((await obrisanih()) !== prijeBrisanja + n) throw new Error(`obrisano ${(await obrisanih()) - prijeBrisanja}, a trebalo ${n}`);
  if (await glavni().getByText("Kasne sa servisom").count()) throw new Error("grupa „Kasne“ ostala");
  await snimi("24c-obavijesti-obrisi-sve");
  await glavni().getByRole("note").getByRole("button", { name: /^Vrati/ }).click();
  await toast(`Vraćeno ${n} podsjetnik`);
  if ((await obrisanih()) !== prijeBrisanja) throw new Error("Vrati sve nije vratio sve");
  await ocekuj(glavni().getByText("Kasne sa servisom"), "grupa „Kasne“ vraćena");
  if ((await bedz()) !== prije) throw new Error("bedž nije kao prije");
});

await korak("Za knjigovođu: Excel (3 lista, sve fakture) i PDF/štampa (A4 strane)", async () => {
  const g = sada().getFullYear();
  const [{ n: nF }] = await sql("SELECT COUNT(*) AS n FROM faktura WHERE godina = ?", [g]);
  const [{ n: nU }] = await sql("SELECT COUNT(*) AS n FROM uplata u JOIN servis s ON s.id = u.servis_id AND s.obrisan_at IS NULL WHERE substr(u.datum, 1, 4) = ?", [String(g)]);
  await idiSvjeze("/servisi?tab=mjeseci");
  const blok = glavni().getByLabel("Za knjigovođu");
  await ocekuj(blok.getByText(`Za knjigovođu — ${g}.`), "blok za knjigovođu");
  await blok.getByRole("button", { name: "Excel" }).click();
  await toast("Excel je sačuvan: Knjigovođa test.xlsx");
  const xlsx = join(IZLAZ, "Knjigovođa test.xlsx");
  const unzip = (f) => execFileSync("unzip", ["-p", xlsx, f]).toString();
  const listovi = unzip("xl/workbook.xml").match(/<sheet name="[^"]+"/g).map((x) => x.slice(13, -1));
  if (listovi.join("|") !== "Po mjesecima|Fakture|Uplate") throw new Error("listovi: " + listovi);
  const redovaFaktura = (unzip("xl/worksheets/sheet2.xml").match(/<row /g) ?? []).length;
  if (redovaFaktura !== 3 + nF + 1) throw new Error(`Excel ima ${redovaFaktura - 4} faktura, a baza ${nF}`);
  if (!unzip("xl/sharedStrings.xml").includes("Emir Hodžić")) throw new Error("kupac nije u Excelu");

  await blok.getByRole("button", { name: "PDF / štampa" }).click();
  await ocekuj(page.getByRole("heading", { name: `${g}.` }), "ekran izvještaja");
  const listova = 1 + Math.max(1, Math.ceil(nF / 40)) + Math.max(1, Math.ceil(nU / 40));
  if ((await page.locator(".list-a4").count()) !== listova) throw new Error(`A4 listova ${await page.locator(".list-a4").count()}, očekivano ${listova}`);
  await ocekuj(glavni().getByText(`strana ${listova} od ${listova}`), "broj strane na zadnjem listu");
  await snimi("29-izvjestaj-za-knjigovodju");
  // pravi PDF iz CSS-a za štampu: jedna strana po A4 listu
  await page.emulateMedia({ media: "print" });
  const pdf = await page.pdf({ path: join(IZLAZ, "29-izvjestaj.pdf"), preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: null });
  const strana = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  if (strana !== listova) throw new Error(`PDF ima ${strana} strana, a izvještaj ${listova} listova`);
  const prije = await page.evaluate(() => window.__stampano);
  await dugme("Sačuvaj kao PDF").click();
  await toast("odaberite „Sačuvaj kao PDF“");
  if ((await page.evaluate(() => window.__stampano)) !== prije + 1) throw new Error("prozor za štampu nije otvoren");
});

await korak("Ručna stavka kao dio (kom) → Po mjesecima „Dijelovi“; Stavke → Upisane ručno → prebaci u rad", async () => {
  const mjesec = MJESECI_TEST[sada().getMonth()];
  const red = async () => {
    await idiSvjeze("/servisi?tab=mjeseci");
    const t = (await glavni().getByRole("button", { name: new RegExp("^" + mjesec) }).first().innerText()).split("\n");
    const km = (x) => (x === "—" ? 0 : Number(x.replace(/\./g, "").replace(",", ".")));
    return { rad: km(t[2]), dijelovi: km(t[3]) };
  };
  const prije = await red();
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).click();
  const sif = page.getByPlaceholder("Nešto drugo? Kucajte naziv ili šifru");
  await sif.fill("amortizer test");
  await sif.press("Enter");
  await glavni().getByLabel("Jedinica za Amortizer test").selectOption("kom");
  await glavni().getByLabel("Cijena").last().fill("90");
  await ocekuj(tekst("rad 0,00 · dijelovi 90,00"), "na dnu: 90 KM kao dijelovi");
  await dugme("Sačuvaj servis").click();
  await toast("Upisano u knjigu");
  const [st] = await sql("SELECT vrsta, jm FROM servis_stavka WHERE opis = 'Amortizer test'");
  if (st.vrsta !== "dio" || st.jm !== "kom") throw new Error("upisano kao " + JSON.stringify(st));
  const [c] = await sql("SELECT vrsta, jm FROM stavka WHERE naziv = 'Amortizer test'");
  if (c.vrsta !== "dio" || c.jm !== "kom") throw new Error("u cjenovniku kao " + JSON.stringify(c));
  const poslije = await red();
  if (poslije.dijelovi !== prije.dijelovi + 90 || poslije.rad !== prije.rad) throw new Error(`Po mjesecima: prije ${JSON.stringify(prije)}, poslije ${JSON.stringify(poslije)}`);
  // ispravka: ipak je rad → svuda
  await idi("/stavke");
  await glavni().getByRole("tab", { name: /Upisane ručno/ }).click();
  await ocekuj(glavni().getByRole("button", { name: "Amortizer test: Dio / materijal", pressed: true }), "trenutno dio");
  await snimi("31-upisane-rucno");
  await glavni().getByRole("button", { name: "Amortizer test: Rad" }).click();
  await toast("„Amortizer test“ se sada svuda računa kao rad");
  const ispravljeno = await red();
  if (ispravljeno.dijelovi !== prije.dijelovi || ispravljeno.rad !== prije.rad + 90) throw new Error("ispravka nije prešla u Po mjesecima: " + JSON.stringify(ispravljeno));
  const [st2] = await sql("SELECT vrsta, jm FROM servis_stavka WHERE opis = 'Amortizer test'");
  if (st2.vrsta !== "rad" || st2.jm !== "kom") throw new Error("ispravka: " + JSON.stringify(st2));
  const [c2] = await sql("SELECT vrsta, jm FROM stavka WHERE naziv = 'Amortizer test'");
  if (c2.vrsta !== "rad" || c2.jm !== "usl.") throw new Error("ispravka u cjenovniku: " + JSON.stringify(c2));
});

await korak("Greška pri upisu: obriši zadnju fakturu i servis → novi servis dobije isti broj; povrat novca poslije storna", async () => {
  const g = sada().getFullYear();
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).click();
  await dugme("+ Dijagnostika").click();
  await dugme("Sačuvaj servis").click();
  await toast("Upisano u knjigu");
  const broj = await page.getByRole("heading", { name: new RegExp(`/${g}$`) }).innerText();
  const [{ n: servisaPrije }] = await sql("SELECT COUNT(*) AS n FROM servis WHERE obrisan_at IS NULL");
  await dugme("Obriši fakturu i servis (greška pri upisu)…").click();
  await ocekuj(tekst(`Sljedeća faktura će ponovo dobiti broj ${broj}`), "objašnjenje brisanja");
  await snimi("32-obrisi-zadnju-fakturu");
  await dugme("Da, obriši fakturu i servis").click();
  await toast(`Faktura ${broj} i servis su obrisani`);
  const [{ n: servisaPoslije }] = await sql("SELECT COUNT(*) AS n FROM servis WHERE obrisan_at IS NULL");
  if (servisaPoslije !== servisaPrije - 1) throw new Error("servis nije obrisan");
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).click();
  await dugme("+ Dijagnostika").click();
  await dugme("Sačuvaj servis").click();
  await toast(`Faktura ${broj} je spremna`);
  // starija faktura (113) se ne briše, samo stornira; poslije storna se upisuje povrat novca
  await idiSvjeze("/servisi?tab=sve&q=" + encodeURIComponent(`113/${g}`));
  await glavni().getByRole("button", { name: new RegExp(`^113\\/${g}`) }).click();
  await ocekuj(page.getByRole("heading", { name: `113/${g}` }), "faktura 113");
  if (await dugme("Obriši fakturu i servis").count()) throw new Error("starija faktura nudi brisanje");
  await dugme("Novac je vraćen kupcu (124,00 KM)").click();
  await toast("124,00 KM vraćeno kupcu");
  await ocekuj(tekst("Vraćeno kupcu"), "povrat upisan");
  const [f] = await sql("SELECT povrat_iznos FROM faktura WHERE broj = 113 AND godina = ?", [g]);
  if (f.povrat_iznos !== 124) throw new Error("povrat: " + f.povrat_iznos);
});

await korak("Nova stavka ostaje u cjenovniku; 4 kom za 120 KM = 120 KM (ne množi); napomena (garancija) na fakturi", async () => {
  await idi("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).click();
  const sif = page.getByPlaceholder("Nešto drugo? Kucajte naziv ili šifru");
  await sif.fill("zamjena pakni naprijed");
  await sif.press("Enter");
  await glavni().getByLabel("Jedinica za Zamjena pakni naprijed").selectOption("kom");
  await glavni().getByLabel("Količina").last().fill("4");
  await glavni().getByLabel("Cijena").last().fill("120");
  await ocekuj(tekst("120,00 KM").first(), "ukupno 120");
  if (await tekst("480,00").count()) throw new Error("cijena se pomnožila količinom");
  await glavni().getByLabel("Napomena na fakturi").fill("Garancija na pakne 6 mjeseci");
  await dugme("Sačuvaj servis").click();
  await toast("Upisano u knjigu");
  const a4 = page.locator(".faktura-a4");
  await ocekuj(a4.getByText("Garancija na pakne 6 mjeseci"), "napomena na fakturi");
  await ocekuj(a4.getByText("NAPOMENA"), "naslov napomene");
  await ocekuj(a4.getByText("120,00 KM"), "ukupno na fakturi 120");
  await snimi("33-faktura-napomena");
  // napomena se može promijeniti i poslije
  await glavni().getByLabel("Napomena na fakturi").fill("Garancija na pakne 12 mjeseci");
  await dugme("Sačuvaj napomenu").click();
  await toast("Napomena je upisana");
  await ocekuj(a4.getByText("Garancija na pakne 12 mjeseci"), "izmijenjena napomena");
  // sljedeći put je ponuđena iz cjenovnika, sa cijenom 120
  await idi("/novi-servis");
  await sif.fill("pakni napr");
  await ocekuj(page.locator("button", { hasText: "Zamjena pakni naprijed" }).first(), "ponuđena iz cjenovnika");
  await sif.press("Enter");
  if ((await glavni().getByLabel("Cijena").last().inputValue()) !== "120,00") throw new Error("cijena iz cjenovnika");
  const st = await sql("SELECT vrsta, jm, cijena FROM stavka WHERE naziv = 'Zamjena pakni naprijed' AND obrisan_at IS NULL");
  if (st.length !== 1 || st[0].vrsta !== "dio" || st[0].jm !== "kom" || st[0].cijena !== 120) throw new Error(JSON.stringify(st));
});

// ── Historija (fakture i servisi kroz godine, prodana i obrisana vozila) ──
const pretragaHistorije = () => glavni().getByLabel("Pretraga servisa i faktura");
const godineHistorije = () => glavni().getByRole("group", { name: "Godina" });
const sazetakHistorije = () => glavni().getByLabel("Sažetak");

await korak("Historija: Servisi i fakture — pretraga po broju fakture i izbor godine", async () => {
  await idiSvjeze("/servisi?tab=sve");
  await ocekuj(godineHistorije().getByRole("button", { name: "Sve godine" }), "izbor godine");
  await pretragaHistorije().fill("113/2026");
  await ocekuj(sazetakHistorije().filter({ hasText: /^1 faktura · / }), "tačno jedna faktura 113/2026");
  await glavni().getByRole("button", { name: /^113\/2026/ }).click();
  await ocekuj(page.getByRole("heading", { name: "113/2026" }), "faktura 113/2026");
  await page.goBack();
  if ((await pretragaHistorije().inputValue()) !== "113/2026") throw new Error("pretraga se izgubila poslije „Nazad“");
  await pretragaHistorije().fill("");
  const [{ g }] = await sql("SELECT MIN(godina) AS g FROM faktura");
  const [{ n }] = await sql("SELECT COUNT(*) AS n FROM faktura WHERE godina = ?", [g]);
  await godineHistorije().getByRole("button", { name: `${g}.` }).click();
  await ocekuj(sazetakHistorije().filter({ hasText: new RegExp(`^${n} faktur`) }), `${n} faktura u ${g}.`);
  await glavni().getByRole("tab", { name: /Svi servisi/ }).click();
  await ocekuj(glavni().getByRole("tab", { name: /Svi servisi/, selected: true }), "tab Svi servisi");
  if (!page.url().includes(`godina=${g}`)) throw new Error("godina se izgubila pri promjeni taba");
  await pretragaHistorije().fill("nepostojeci xyz");
  await ocekuj(tekst("Nema servisa za „nepostojeci xyz“"), "poruka kad nema rezultata");
});

await korak("Historija: prodano pa obrisano vozilo — servisi ostaju kod starog vlasnika", async () => {
  const stari = await pozoviMost("dodaj_klijenta", {
    k: { ime: "Stari Vlasnik", telefon: "062 555 111", adresa: "", vozilo: { registracija: "H22-J-333", model: "Opel Astra", godiste: 2010, sasija: "" } },
  });
  await pozoviMost("sacuvaj_servis", {
    s: {
      vozilo_id: stari.vozilo_id, datum: zaDana(-30), km: 150000, opis: "Mali servis Astra", nacin: "gotovina", placeno_sada: 0,
      stavke: [{ stavka_id: null, opis: "Mali servis Astra", vrsta: "rad", kolicina: 1, jm: "usl.", cijena: 50 }],
      podsjetnici: [], razlozi: [], napravi_fakturu: true, danas: zaDana(0), firma: null,
    },
  });
  const kupac = await pozoviMost("dodaj_klijenta", { k: { ime: "Novi Kupac", telefon: "062 555 222", adresa: "", vozilo: null } });
  await pozoviMost("promijeni_vlasnika", { voziloId: stari.vozilo_id, klijentId: kupac.klijent_id });

  await idiSvjeze(`/vozilo/${stari.vozilo_id}`);
  await ocekuj(glavni().getByText("Vlasnik tada:"), "„Vlasnik tada“ na starom servisu");
  await ocekuj(glavni().getByRole("button", { name: "Stari Vlasnik" }), "ime starog vlasnika");
  await idiSvjeze(`/klijent/${kupac.klijent_id}`);
  await ocekuj(tekst("Još nema upisanih servisa."), "novi vlasnik nema tuđe servise");
  await idiSvjeze(`/klijent/${stari.klijent_id}`);
  await ocekuj(tekst("Mali servis Astra"), "stari vlasnik i dalje vidi svoj servis");
  // stari vlasnik se obriše → stranica ostaje kao historija
  await dugme("Uredi").first().click();
  await dugme("Obriši klijenta…").click();
  await dugme("Da, obriši").click();
  await toast("je obrisan iz knjige");
  await idiSvjeze(`/klijent/${stari.klijent_id}`);
  await ocekuj(tekst("Klijent je obrisan"), "traka „obrisan“");
  await ocekuj(tekst("Mali servis Astra"), "historija obrisanog klijenta");
  if (await dugme("Upiši servis").count()) throw new Error("obrisan klijent nudi Upiši servis");
  // vozilo se obriše → knjiga vozila ostaje
  await pozoviMost("obrisi_vozilo", { voziloId: stari.vozilo_id });
  await idiSvjeze(`/vozilo/${stari.vozilo_id}`);
  await ocekuj(tekst("Vozilo je obrisano"), "traka „obrisano“");
  await ocekuj(tekst("Mali servis Astra"), "knjiga obrisanog vozila");
  if (await dugme("Uredi vozilo").count()) throw new Error("obrisano vozilo nudi Uredi");
  await snimi("25-obrisano-vozilo-historija");
  // u listi faktura kupac je onaj sa fakture
  await idiSvjeze("/servisi?tab=sve&q=astra");
  await ocekuj(glavni().getByRole("button", { name: /Stari Vlasnik/ }), "kupac na fakturi u listi");
  await snimi("26-historija-pretraga-kupac");
});

await korak("U 2029. godini: nova faktura je 001/2029, a fakture iz 2026. se i dalje nađu", async () => {
  await page.clock.setFixedTime(new Date("2029-03-15T10:00:00"));
  await idiSvjeze("/novi-servis");
  await page.getByPlaceholder("Upišite registraciju, marku ili ime vlasnika").fill("caddy");
  await glavni().getByRole("button", { name: /VW Caddy/ }).click();
  await dugme("+ Zamjena ulja").click();
  await dugme("Sačuvaj servis").click();
  await toast("spremna za štampu");
  await ocekuj(page.getByRole("heading", { name: "001/2029" }), "prva faktura u 2029. je 001/2029");
  const [{ datum }] = await sql("SELECT datum FROM faktura WHERE godina = 2029");
  if (datum !== "2029-03-15") throw new Error("datum fakture: " + datum);

  await idiSvjeze("/servisi?tab=sve");
  for (const g of ["2029.", "2026."]) await ocekuj(godineHistorije().getByRole("button", { name: g }), `godina ${g}`);
  await godineHistorije().getByRole("button", { name: "2029." }).click();
  await ocekuj(sazetakHistorije().filter({ hasText: /^1 faktura · / }), "u 2029. jedna faktura");
  await godineHistorije().getByRole("button", { name: "2026." }).click();
  await pretragaHistorije().fill("113");
  await glavni().getByRole("button", { name: /^113\/2026/ }).click();
  await ocekuj(page.getByRole("heading", { name: "113/2026" }), "faktura iz 2026. otvorena u 2029.");
  await snimi("27-faktura-2026-u-2029");

  await idiSvjeze("/servisi?tab=mjeseci");
  await glavni().getByRole("button", { name: "2026.", exact: true }).click();
  await ocekuj(tekst("Ukupno 2026."), "promet za 2026. u 2029.");
  await ocekuj(glavni().getByRole("button", { name: "2029.", exact: true }), "i 2029. u prometu");
  await snimi("28-promet-2026-u-2029");
});

await korak("Nema grešaka u konzoli browsera", async () => {
  if (greske.length) throw new Error(greske.slice(0, 3).join(" | "));
});

// ── 6. Kraj ──
console.log(`\n${br - palo}/${br} koraka prošlo. Snimci: ${IZLAZ}`);
await browser.close();
vite.kill();
most.kill();
process.exit(palo ? 1 : 0);
