// Jedinice mjere za stavke servisa. Jedinica određuje i vrstu: rad (usluga, sat) ili dio/materijal
// (kom, l, set, par) — po tome se računa „Rad“ i „Dijelovi“ u prometu, izvještaju i na Novom servisu.

export type Vrsta = "rad" | "dio";

export const JEDINICE: { jm: string; labela: string; vrsta: Vrsta }[] = [
  { jm: "usl.", labela: "usluga", vrsta: "rad" },
  { jm: "h", labela: "sat rada", vrsta: "rad" },
  { jm: "kom", labela: "kom", vrsta: "dio" },
  { jm: "l", labela: "litar", vrsta: "dio" },
  { jm: "set", labela: "set", vrsta: "dio" },
  { jm: "par", labela: "par", vrsta: "dio" },
];

/** Vrsta za jedinicu; null = jedinica nije sa liste (npr. posebna iz cjenovnika). */
export const vrstaJedinice = (jm: string): Vrsta | null => JEDINICE.find((j) => j.jm === jm)?.vrsta ?? null;
