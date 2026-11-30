// BiH registarska tablica: plava traka lijevo, crni okvir, bijela pozadina, Barlow Semi Condensed.
// Velika (zaglavlje Vozila) ima i oznaku „BIH“ u plavoj traci.

const VELICINE = {
  mala: { h: 23, traka: 7, font: 14.5, pad: "0 6px 0 5px", okvir: 1.5, radius: 4, ls: ".05em" },
  srednja: { h: 25, traka: 8, font: 15.5, pad: "0 7px 0 6px", okvir: 1.5, radius: 4, ls: ".05em" },
  kartica: { h: 27, traka: 9, font: 17, pad: "0 8px 0 7px", okvir: 1.5, radius: 4, ls: ".05em" },
  srednjaVelika: { h: 32, traka: 11, font: 20, pad: "0 9px 0 8px", okvir: 1.5, radius: 5, ls: ".05em" },
  velika: { h: 50, traka: 21, font: 31, pad: "0 14px 0 12px", okvir: 2, radius: 6, ls: ".06em" },
} as const;

export function Tablica({ reg, velicina = "srednja" }: { reg: string; velicina?: keyof typeof VELICINE }) {
  const v = VELICINE[velicina];
  if (!reg.trim()) {
    // Vozilo bez tablica (novo, uvoz, probne): isprekidan okvir, bez plave trake.
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          height: v.h,
          padding: v.pad,
          border: `${v.okvir}px dashed var(--labela)`,
          borderRadius: v.radius,
          flex: "none",
          color: "var(--labela)",
          fontSize: Math.round(v.font * 0.72),
          fontWeight: 500,
          whiteSpace: "nowrap",
        }}
      >
        bez tablica
      </span>
    );
  }
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "stretch",
        height: v.h,
        border: `${v.okvir}px solid var(--tekst)`,
        borderRadius: v.radius,
        background: "#fff",
        overflow: "hidden",
        flex: "none",
        color: "var(--tekst)",
      }}
    >
      <span
        style={{
          width: v.traka,
          background: "var(--tablica-plava)",
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "center",
          paddingBottom: velicina === "velika" ? 6 : 0,
        }}
      >
        {velicina === "velika" && (
          <span style={{ fontSize: 8, fontWeight: 700, color: "#fff", letterSpacing: ".02em" }}>BIH</span>
        )}
      </span>
      <span
        style={{
          display: "flex",
          alignItems: "center",
          padding: v.pad,
          fontFamily: "var(--font-tablica)",
          fontWeight: 600,
          fontSize: v.font,
          letterSpacing: v.ls,
          whiteSpace: "nowrap",
        }}
      >
        {reg}
      </span>
    </span>
  );
}
