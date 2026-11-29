import { useEffect, useState, useSyncExternalStore } from "react";
import { kopijaNakonPromjene } from "./sistem";

// Jednostavno globalno „osvježi“: nakon svake izmjene u bazi pozovi osvjezi(),
// pa svi otvoreni useUpit-ovi ponovo učitaju podatke (npr. bedž u sidebaru + Pregled).
let verzija = 0;
const slusaoci = new Set<() => void>();

export function osvjezi() {
  verzija++;
  slusaoci.forEach((f) => f());
  kopijaNakonPromjene();
}

/** Osvježi ekrane bez nove automatske kopije (npr. poslije same kopije na USB). */
export function osvjeziPrikaz() {
  verzija++;
  slusaoci.forEach((f) => f());
}

function pretplati(f: () => void) {
  slusaoci.add(f);
  return () => slusaoci.delete(f);
}

export function useUpit<T>(upit: () => Promise<T>, zavisnosti: unknown[] = []) {
  const v = useSyncExternalStore(pretplati, () => verzija);
  const [podaci, setPodaci] = useState<T | undefined>(undefined);
  const [greska, setGreska] = useState<unknown>(null);

  useEffect(() => {
    let aktivno = true;
    upit().then(
      (r) => aktivno && (setPodaci(r), setGreska(null)),
      (e) => {
        console.error(e);
        if (aktivno) setGreska(e);
      },
    );
    return () => {
      aktivno = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, ...zavisnosti]);

  return { podaci, greska };
}
