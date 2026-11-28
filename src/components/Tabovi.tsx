// Tabovi sa brojem (Klijenti · Vozila, Svi servisi · Ko nije platio · …). Aktivni ima bakarnu crtu.

type Props<K extends string> = {
  tabovi: { kljuc: K; labela: string; broj?: number }[];
  aktivan: K;
  onIzbor: (k: K) => void;
};

export function Tabovi<K extends string>({ tabovi, aktivan, onIzbor }: Props<K>) {
  return (
    <div role="tablist" style={{ display: "flex", gap: 28, borderBottom: "1px solid var(--ivica)" }}>
      {tabovi.map((t) => {
        const a = t.kljuc === aktivan;
        return (
          <button
            key={t.kljuc}
            role="tab"
            aria-selected={a}
            onClick={() => onIzbor(t.kljuc)}
            style={{
              height: 42,
              padding: 0,
              marginBottom: -1,
              border: "none",
              borderBottom: `2.5px solid ${a ? "var(--bakar)" : "transparent"}`,
              background: "transparent",
              fontSize: 15.5,
              fontWeight: a ? 600 : 500,
              color: a ? "var(--tekst)" : "var(--prigusen)",
              cursor: "pointer",
              display: "flex",
              gap: 7,
              alignItems: "center",
            }}
          >
            {t.labela}
            {t.broj !== undefined && (
              <span style={{ fontSize: 13.5, color: "var(--labela)", fontWeight: 500 }}>{t.broj}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
