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

## Nasazení na GitHub Pages

1. Vytvořte veřejný nebo soukromý GitHub repozitář.
2. Nahrajte obsah tohoto balíčku do větve `main`.
3. V repozitáři otevřete `Settings > Pages`.
4. U položky **Source** zvolte **GitHub Actions**.
5. Otevřete záložku **Actions** a spusťte workflow `Deploy MyWorld to GitHub Pages`.

Workflow vytvoří produkční sestavení a nasadí aplikaci na adresu:

```text
https://<uzivatel>.github.io/<nazev-repozitare>/
```

Vstupní bod může být nested pod cestou repozitáře; konfigurace Vite používá relativní cesty.

## GitHub a synchronizace

Statický GitHub Pages web nemá serverovou část a nemůže bezpečně držet GitHub osobní token,
hesla uživatelů ani přihlašovací secrets. Používejte GitHub jako plánované úložiště exportů
nebo propojte aplikaci přes serverless backend. Do veřejného repozitáře nikdy nevkládejte
Supabase service key, GitHub PAT nebo jiný tajný token.
