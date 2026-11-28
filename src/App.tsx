import { HashRouter, Route, Routes } from "react-router-dom";
import { Shell } from "./app/Shell";
import { Faktura } from "./screens/Faktura";
import { Klijent } from "./screens/Klijent";
import { Klijenti } from "./screens/Klijenti";
import { NoviServis } from "./screens/NoviServis";
import { Pregled } from "./screens/Pregled";
import { ServisiFakture } from "./screens/ServisiFakture";
import { UIzradi } from "./screens/UIzradi";
import { Vozilo } from "./screens/Vozilo";

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Pregled />} />
          <Route path="novi-servis" element={<NoviServis />} />
          <Route path="faktura/:id" element={<Faktura />} />
          <Route path="servisi" element={<ServisiFakture />} />
          <Route path="klijenti" element={<Klijenti />} />
          <Route path="klijent/:id" element={<Klijent />} />
          <Route path="vozilo/:id" element={<Vozilo />} />
          <Route path="stavke" element={<UIzradi naslov="Stavke i cijene" />} />
          <Route path="obavijesti" element={<UIzradi naslov="Obavijesti" />} />
          <Route path="postavke" element={<UIzradi naslov="Postavke" />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
