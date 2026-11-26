import { HashRouter, Route, Routes } from "react-router-dom";
import { Shell } from "./app/Shell";
import { UIzradi } from "./screens/UIzradi";

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<UIzradi naslov="Pregled" />} />
          <Route path="novi-servis" element={<UIzradi naslov="Novi servis" />} />
          <Route path="servisi" element={<UIzradi naslov="Servisi i fakture" />} />
          <Route path="klijenti" element={<UIzradi naslov="Klijenti" />} />
          <Route path="stavke" element={<UIzradi naslov="Stavke i cijene" />} />
          <Route path="obavijesti" element={<UIzradi naslov="Obavijesti" />} />
          <Route path="postavke" element={<UIzradi naslov="Postavke" />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
