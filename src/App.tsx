import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { Shell } from "./app/Shell";
import { Faktura } from "./screens/Faktura";
import { Izvjestaj } from "./screens/Izvjestaj";
import { Klijent } from "./screens/Klijent";
import { Klijenti } from "./screens/Klijenti";
import { NoviServis } from "./screens/NoviServis";
import { Obavijesti } from "./screens/Obavijesti";
import { Postavke } from "./screens/Postavke";
import { Pregled } from "./screens/Pregled";
import { ServisiFakture } from "./screens/ServisiFakture";
import { Stavke } from "./screens/Stavke";
import { Termini } from "./screens/Termini";
import { Vozilo } from "./screens/Vozilo";

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Pregled />} />
          <Route path="novi-servis" element={<NoviServis />} />
          <Route path="termini" element={<Termini />} />
          <Route path="faktura/:id" element={<Faktura />} />
          <Route path="izvjestaj/:godina" element={<Izvjestaj />} />
          <Route path="servisi" element={<ServisiFakture />} />
          <Route path="klijenti" element={<Klijenti />} />
          <Route path="klijent/:id" element={<Klijent />} />
          <Route path="vozilo/:id" element={<Vozilo />} />
          <Route path="stavke" element={<Stavke />} />
          <Route path="obavijesti" element={<Obavijesti />} />
          <Route path="postavke" element={<Postavke />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
