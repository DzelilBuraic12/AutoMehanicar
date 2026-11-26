import { Outlet } from "react-router-dom";
import { Sidebar } from "./Sidebar";

export function Shell() {
  return (
    <div style={{ height: "100%", display: "flex" }}>
      <Sidebar trebaNazvati={0} lozinkaUkljucena={false} onZakljucaj={() => {}} />
      <main style={{ flex: 1, minWidth: 0, overflow: "auto", padding: "30px 40px 44px", background: "var(--bg)" }}>
        <Outlet />
      </main>
    </div>
  );
}
