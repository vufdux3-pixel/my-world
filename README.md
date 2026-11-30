# MyWorld

Osobní geografická aplikace pro správu cestovních míst, fotografií a 3D modelů.

## Technologie

- React + TypeScript + Vite
- Tailwind CSS
- MapLibre GL JS
- Supabase
- Three.js
- Lucide Icons

## Spuštění

```bash
npm install
npm run dev
```

Konfiguraci prostředí vytvořte podle souboru `.env.example`.

## Aktuální možnosti

- Mapa světa MapLibre s OSM dlaždicemi
- Přidání a filtr míst
- GPS a ruční souřadnice
- Kategorie, galerie, historie a export
- Lokální IndexedDB ukládání souborů
- Prohlížení GLB modelů
- PWA instalace a základní offline cache
- Výchozí režim mapy postupně odkrývá navštívená místa a GPS trasu

## Účty a ukládání

Účty vytvořené bez nakonfigurovaného cloudového backendu jsou pouze místní profily v aktuálním prohlížeči. Místa, kategorie a GPS trasy se ukládají odděleně podle profilu, ale nepřenášejí se mezi zařízeními. GitHub Pages hostuje pouze statické soubory aplikace; není úložištěm soukromých dat ani autentizační službou. Pro přenos dat použijte export a zálohu v nastavení.

Cloudová synchronizace vyžaduje správně nakonfigurovaný backend. Stav dostupnosti webu v nastavení nepotvrzuje synchronizaci soukromých dat.

