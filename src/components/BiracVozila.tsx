import { useState } from "react";
import { useToast } from "../app/Toast";
import type { VoziloZaIzbor } from "../data/upiti";
import { osvjezi } from "../data/useUpit";
import { odgovaraVozilu } from "../lib/search";
import s from "../screens/NoviServis.module.css";
import { FormaKlijent, prefillIzPretrage, type PocetneVrijednosti } from "./FormaKlijent";
import { Ikona } from "./Ikona";
import { Tablica } from "./Tablica";

// „Koje vozilo?“ — pretraga vozila u knjizi + „Novi klijent“ (ime, telefon, vozilo).
// Koriste ga Novi servis i Novi termin.

type Props = {
  vozila: VoziloZaIzbor[];
  pocetniUpit?: string;
  onIzbor: (voziloId: number) => void;
  /** Poruka nakon upisa novog klijenta, npr. „Nastavite sa servisom.“ */
  nastavak: string;
};

export function BiracVozila({ vozila, pocetniUpit = "", onIzbor, nastavak }: Props) {
  const toast = useToast();
  const [q, setQ] = useState(pocetniUpit);
  const [noviKlijent, setNoviKlijent] = useState<PocetneVrijednosti | null>(null);
  const pronadjena = vozila.filter((v) => odgovaraVozilu(v, q)).slice(0, 6);

  return (
    <div className={s.birac}>
      <div className={s.biracVrh}>
        <span className={s.biracPitanje}>Koje vozilo?</span>
        <div className={s.pretraga}>
          <Ikona ime="search" velicina={18} style={{ position: "absolute", left: 12, top: 12, color: "var(--labela)" }} />
          <input
            className="polje"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Upišite registraciju, marku ili ime vlasnika"
          />
        </div>
      </div>
      <div className={s.rezultati}>
        {pronadjena.map((v) => (
          <button key={v.id} className={s.rezultat} onClick={() => onIzbor(v.id)}>
            <Tablica reg={v.registracija} />
            <span className={s.rezultatModel}>{v.model}</span>
            <span className={s.rezultatIme}>{v.ime}</span>
          </button>
        ))}
        {pronadjena.length === 0 && (
          <div className={s.nemaRezultata}>
            {q.trim()
              ? `Nema „${q.trim()}“ u knjizi. Ako je novi klijent, upišite ga ispod.`
              : "Knjiga je još prazna. Upišite prvog klijenta ispod."}
          </div>
        )}
        {noviKlijent ? (
          <FormaKlijent
            voziloObavezno
            pocetno={noviKlijent}
            onOdustani={() => setNoviKlijent(null)}
            onSacuvano={(r) => {
              osvjezi();
              setNoviKlijent(null);
              if (r.vozilo_id) onIzbor(r.vozilo_id);
              toast(`${r.ime} i ${r.registracija || "vozilo"} su upisani u knjigu. ${nastavak}`);
            }}
          />
        ) : (
          <button className={s.noviKlijent} onClick={() => setNoviKlijent(prefillIzPretrage(q))}>
            <Ikona ime="plus" velicina={18} />
            Novi klijent<span className={s.noviKlijentPod}>— upišite ime, telefon i vozilo</span>
          </button>
        )}
      </div>
    </div>
  );
}
