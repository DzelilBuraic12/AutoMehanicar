import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Ikona } from "../components/Ikona";

// Potvrde (toast): dole na sredini, traju 8,8 s. Na Novom servisu podignut iznad donje trake.
const TRAJANJE_MS = 8800;

const ToastKontekst = createContext<(tekst: string) => void>(() => {});

export const useToast = () => useContext(ToastKontekst);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [tekst, setTekst] = useState<string | null>(null);
  const tajmer = useRef<number | undefined>(undefined);
  const { pathname } = useLocation();

  const prikazi = useCallback((t: string) => {
    setTekst(t);
    window.clearTimeout(tajmer.current);
    tajmer.current = window.setTimeout(() => setTekst(null), TRAJANJE_MS);
  }, []);

  useEffect(() => () => window.clearTimeout(tajmer.current), []);

  return (
    <ToastKontekst.Provider value={prikazi}>
      {children}
      {tekst && (
        <div
          role="status"
          style={{
            position: "fixed",
            left: "50%",
            bottom: pathname === "/novi-servis" ? 98 : 26,
            transform: "translateX(-50%)",
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "13px 20px",
            borderRadius: 10,
            background: "var(--tekst)",
            color: "var(--sidebar)",
            fontSize: 15,
            boxShadow: "var(--sjena-toast)",
            zIndex: 90,
            maxWidth: 640,
          }}
        >
          <Ikona ime="check" velicina={16} style={{ color: "#E0B37F" }} />
          {tekst}
        </div>
      )}
    </ToastKontekst.Provider>
  );
}
