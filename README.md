# Servisna knjiga — Autoservis Arnel

Desktop aplikacija za mali autoservis: klijenti i vozila, servisna knjiga, fakture (bez PDV-a),
dugovi i uplate, podsjetnici koga treba nazvati, zakazani termini, promet po mjesecima,
šifarnik usluga i dijelova, lozinka, rezervne kopije i direktna štampa (Windows).

**Tehnologija:** Tauri 2 (Rust) + React 19 + TypeScript + Vite, SQLite baza.
**Dizajn i specifikacija:** `~/Documents/dizajnovi/arnel/design_handoff_servisna_knjiga/`
(`README.md` + `Servisna knjiga v3.dc.html`).

## Pokretanje (razvoj)

```bash
npm install
npm run tauri dev
```

U razvoju se prazna baza automatski puni primjer-podacima iz prototipa (`src/data/seed.ts`).
U produkciji baza kreće prazna.

## Testovi

```bash
npm test            # Rust testovi + automatski test cijele aplikacije
npm run test:e2e    # samo test aplikacije (Chromium + pravi Rust kod), snimci u tests/e2e/rezultati/
```

Testiraju snimanje servisa, fakture, uplate, storno, brisanje, cijene, lozinku i rezervne kopije.

## Windows instalacija

`.msi`/`.exe` se pravi na GitHubu: **Actions → „Windows instalacija“ → Run workflow**
(`.github/workflows/windows-instalacija.yml`). Gotovi fajlovi su u „Artifacts“ tog pokretanja.

## Gdje su podaci

| | macOS | Windows |
|---|---|---|
| Baza | `~/Library/Application Support/ba.arnel.servisna-knjiga/knjiga.db` | `%APPDATA%\ba.arnel.servisna-knjiga\knjiga.db` |
| Postavke | isti folder, `postavke.json` | isti folder, `postavke.json` |
| Rezervne kopije (zadano) | `~/Documents/Servisna knjiga/Kopije` | `C:\Servisna knjiga\Kopije` (stare kopije iz Dokumenata se same prenesu) |

Kopija se pravi automatski pri pokretanju, zatvaranju i nakon izmjena; čuva se zadnjih 20, po jedna
dnevno 60 dana i po jedna za svaki mjesec zauvijek (baza sa 5 godina rada je ~6 MB).

## Struktura

```
src/
  app/         Shell (lozinka, zoom, kopija pri pokretanju), Sidebar (+ pretraga), Toast
  screens/     Pregled, NoviServis, Termini, Faktura, ServisiFakture (+ PrometPoMjesecima),
               Klijenti, Klijent, Vozilo, Stavke, Obavijesti, Postavke, Prijava
  components/  Tablica (BiH), FakturaA4, KnjigaUpisa, FormaKlijent, Tabovi, PoljaForme, Ikona
  data/        db.ts, upiti.ts (SQL), komande.ts + sistem.ts (pozivi Rusta),
               postavke.ts (store), seed.ts, useUpit.ts
  lib/         format.ts (KM, km, datumi), search.ts (bez dijakritika), rokovi.ts (podsjetnici)
src-tauri/src/
  lib.rs       shema baze (migracije), registracija komandi, kopija pri zatvaranju
  komande.rs   izmjene u transakcijama: servis, klijent, uplate, storno, brisanje, cijene
  sistem.rs    lozinka (argon2), štampači, rezervne kopije
  stampa.rs    direktna štampa i PDF preko WebView2 (Windows)
src-tauri/examples/most.rs   most za automatski test (tests/e2e)
```

## Poslovna pravila (ukratko)

- Nema PDV-a; iznos = zbir stavki. Formati: `1.234,56 KM`, `188.950 km`, `DD.MM.YYYY`.
- Cijena stavke je cijena CIJELE stavke: količina je samo informacija i ne množi cijenu (od 0.4.0;
  stare stavke imaju `iznos = količina × cijena`, pa se stare fakture ne mijenjaju). Sume se uvijek
  računaju iz `servis_stavka.iznos`. Iz cjenovnika se ponudi cijena × zadana količina.
- Ručno upisana stavka na Novom servisu ulazi u cjenovnik (ako tog naziva nema), da se ponudi sljedeći put —
  tek kad se servis sačuva i samo sa izabranom jedinicom. Jedinica određuje vrstu: usl./h = rad,
  kom/l/set/par = dio; nesklad ili prazna jedinica se odbija i u Rustu (`sacuvaj_servis`).
  „Stavke → Upisane ručno → rad/dio“ ispravlja vrstu u svim servisima i u cjenovniku.
- Faktura na papiru: bez naslova „Faktura“, broja i napomene o PDV-u (broj se vidi u aplikaciji i u
  izvještaju za knjigovođu). Može imati napomenu (npr. garancija) ispod iznosa — upisuje se na Novom
  servisu ili poslije na ekranu fakture.
- Klijent: obavezno samo ime (telefon nije). Vozilo: obavezna marka/model; registracija nije
  (prikaz „bez tablica“); ista registracija ne može biti na dva neobrisana vozila.
- Izdana faktura se stornira; samo ZADNJA izdana faktura u godini se može obrisati (greška pri upisu, prije
  nego što je data kupcu) — briše se sa servisom, a sljedeća faktura dobije isti broj, pa nema rupe.
  Poslije storna plaćene fakture upisuje se povrat novca kupcu (ide u izvještaj kao negativna uplata). Brojevi redom, od 001 svake godine; faktura se uvijek
  izdaje danas (servis upisan naknadno dobije „Datum usluge“). Servis ne može biti u budućnosti.
- Faktura pamti kupca, vozilo i podatke firme u trenutku izdavanja (migracija v5).
- Storno poništava servis: ne računa se u promet, podsjetnici i termin se vraćaju kao prije njega.
- Žiralno uvijek ide sa fakturom. „Djelimično“ sa punim iznosom = gotovina, bez uplate = plaća kasnije.
- Dug = neplaćena/djelimična faktura ili servis bez fakture „plaća kasnije“/„djelimično“, minus uplate.
- Brisanje klijenta/vozila/stavke je „soft delete“ — historija ostaje. Klijent/vozilo sa dugom se ne
  briše; zakazani termini se otkazuju. Vozilo može promijeniti vlasnika (knjiga ide sa vozilom).
- Termini: zakazani termini i podsjetnici (rok danas ili kasnije, još nezakazani) po mjesecima, sa
  pregledom popunjenosti po godinama (januar–decembar); „Zakaži termin“ pretvara podsjetnik u termin.
- Podsjetnik se može obrisati u Obavijestima (npr. klijent kasni mjesecima ili više ne dolazi): nestaje iz
  Obavijesti, Pregleda, Termina i „Sljedeće na redu“ na vozilu, a ostaje na vozilu pod „Obrisani
  podsjetnici“ (sa datumom), odakle se može vratiti. Novi servis za isti razlog pravi novi podsjetnik.
  „Obriši sve…“ (samo „Ne treba mu“ / svi koji kasne / sve) traži izbor i još jednu potvrdu; zadnje
  brisanje od danas se vraća dugmetom „Vrati sve“.
- Stavka ima jedinicu koja određuje i vrstu: rad (usluga, sat) ili dio (kom, l, set, par) — po tome se
  računaju „Rad“ i „Dijelovi“ u prometu i izvještaju. Ručno upisana stavka na Novom servisu mora dobiti
  jedinicu prije snimanja. Stare ručne stavke se ispravljaju u Stavke i cijene → „Upisane ručno“ (mijenja
  se samo rad/dio, izdane fakture ostaju iste).
- Za knjigovođu (Servisi i fakture → Po mjesecima, za izabranu godinu): **Excel** (listovi Po mjesecima,
  Fakture, Uplate — sa formulama za ukupno) i **PDF/štampa** (A4: zbirovi i promet po mjesecima, sve izdane
  fakture, uplate). Stornirane se ne računaju; kupac i vozilo kako piše na fakturi (`src-tauri/src/izvoz.rs`).
- Broj na zvonu (Obavijesti u meniju) = „Treba nazvati sada“: kasne ili su na red u narednih N dana, a
  još nisu zvani. Stranica Obavijesti pokazuje i već zvane i one kojima rok tek dolazi.
- Poziv „Dolazi“ važi dok termin ne prođe (bez termina 14 dana); otkazan termin vraća klijenta na zvanje.
- Lozinka: pri postavljanju se dobije kod za oporavak („Zaboravili ste lozinku?“ na prijavi).
- Rezervne kopije: pri pokretanju, pri zatvaranju i odmah nakon svake izmjene (2 s, da servis + faktura
  budu jedna kopija), u glavni
  folder i u drugi folder (USB stik) ako je priključen. Čuva se zadnjih 20 + po jedna dnevno 60 dana
  + po jedna mjesečna zauvijek. Ako stik nije bio priključen, kopija se na njega napravi sama čim se
  priključi (provjera svake minute); Pregled upozorava kad stik nije dobio kopiju 3+ dana.
- Historija: ništa se ne briše trajno. „Servisi i fakture“ ima izbor godine i pretragu (broj fakture
  „113/2026“, ime, registracija, opis, datum), pa se i za nekoliko godina nađe svaka stara faktura.
  Servis pamti vlasnika u trenutku servisa (migracija v6): kad se vozilo proda, stari servisi ostaju
  kod starog vlasnika, a knjiga vozila pokazuje „Vlasnik tada“. Obrisan klijent/vozilo se i dalje
  otvara (iz liste servisa/faktura) — samo za pregled.
  Kopija nosi i Postavke; „Vrati iz kopije“ radi i sa USB-a (novi računar: Pregled to nudi sam).
- Nova verzija aplikacije: prije nadogradnje baze automatski se pravi kopija („prije-azuriranja“).
  Baza je u `%APPDATA%\ba.arnel.servisna-knjiga\knjiga.db` — reinstalacija je ne dira.
