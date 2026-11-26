// BiH registarska tablica: plava traka lijevo, crni okvir 1.5px, bijela pozadina, Barlow Semi Condensed.

const VELICINE = {
  mala: { h: 23, traka: 7, font: 14.5, pad: "0 6px 0 5px" },
  srednja: { h: 25, traka: 8, font: 15.5, pad: "0 7px 0 6px" },
  srednjaVelika: { h: 32, traka: 11, font: 20, pad: "0 9px 0 8px" },
  velika: { h: 50, traka: 15, font: 30, pad: "0 14px 0 12px" },
} as const;

export function Tablica({ reg, velicina = "srednja" }: { reg: string; velicina?: keyof typeof VELICINE }) {
  const v = VELICINE[velicina];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "stretch",
        height: v.h,
        border: "1.5px solid var(--tekst)",
        borderRadius: velicina === "velika" ? 6 : velicina === "srednjaVelika" ? 5 : 4,
        background: "#fff",
        overflow: "hidden",
        flex: "none",
        color: "var(--tekst)",
      }}
    >
      <span style={{ width: v.traka, background: "var(--tablica-plava)" }} />
      <span
        style={{
          display: "flex",
          alignItems: "center",
          padding: v.pad,
          fontFamily: "var(--font-tablica)",
          fontWeight: 600,
          fontSize: v.font,
          letterSpacing: "0.05em",
          whiteSpace: "nowrap",
        }}
      >
        {reg}
      </span>
    </span>
  );
}
