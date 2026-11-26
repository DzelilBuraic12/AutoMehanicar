import type { CSSProperties } from "react";

export type ImeIkone =
  | "home" | "plus" | "invoice" | "users" | "wrench" | "bell" | "sliders"
  | "search" | "phone" | "check" | "chevron" | "back" | "x" | "trash"
  | "pencil" | "printer" | "download" | "upload" | "folder" | "lock"
  | "alert" | "info" | "minus" | "down" | "book" | "car" | "calendar";

type Props = { ime: ImeIkone; velicina?: number; style?: CSSProperties };

/** Ikona iz public/icons kao CSS mask — boja se nasljeđuje (currentColor). */
export function Ikona({ ime, velicina = 18, style }: Props) {
  return (
    <span
      className="ikona"
      aria-hidden
      style={{
        width: velicina,
        height: velicina,
        ["--ikona" as string]: `url(/icons/${ime}.svg)`,
        ...style,
      }}
    />
  );
}
