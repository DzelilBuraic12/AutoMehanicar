import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { usePostavke } from "../data/postavke";
import { ubaciPrimjerPodatke } from "../data/seed";
import { podsjetnici } from "../data/upiti";
import { osvjezi, useUpit } from "../data/useUpit";
import { Sidebar } from "./Sidebar";
import { ToastProvider } from "./Toast";

export function Shell() {
  const [spremno, setSpremno] = useState(!import.meta.env.DEV);
  const { pathname, search } = useLocation();

  // U razvoju: prazna baza dobije primjer-podatke iz prototipa.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    ubaciPrimjerPodatke()
      .then((ubacio) => ubacio && osvjezi())
      .catch((e) => console.error("Primjer-podaci nisu ubačeni:", e))
      .finally(() => setSpremno(true));
  }, []);

  const { dana_prije } = usePostavke();
  const { podaci: pozivi = [] } = useUpit(() => podsjetnici(dana_prije), [dana_prije]);
  const trebaNazvati = pozivi.filter((p) => p.grupa !== "kasnije" && !p.nazvanDanas).length;

  return (
    <ToastProvider>
      <div style={{ height: "100%", display: "flex" }}>
        <Sidebar trebaNazvati={trebaNazvati} lozinkaUkljucena={false} onZakljucaj={() => {}} />
        <main
          key={pathname + search}
          style={{ flex: 1, minWidth: 0, overflow: "auto", padding: "30px 40px 44px", background: "var(--bg)" }}
        >
          {spremno && <Outlet />}
        </main>
      </div>
    </ToastProvider>
  );
}
