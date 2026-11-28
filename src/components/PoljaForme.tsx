// Red polja forme sa labelama, u gridu sa zadanim kolonama.

export type PoljeDef<K extends string> = [kljuc: K, labela: string, placeholder?: string];

type Props<K extends string> = {
  polja: PoljeDef<K>[];
  vrijednosti: Record<K, string>;
  onChange: (k: K, v: string) => void;
  kolone: string;
};

export function PoljaForme<K extends string>({ polja, vrijednosti, onChange, kolone }: Props<K>) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: kolone, gap: 14 }}>
      {polja.map(([k, labela, ph]) => (
        <label key={k} className="labelaPolja">
          <span>{labela}</span>
          <input className="polje" value={vrijednosti[k]} placeholder={ph} onChange={(e) => onChange(k, e.target.value)} />
        </label>
      ))}
    </div>
  );
}
