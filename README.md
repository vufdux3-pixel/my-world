# MyWorld

Osobní geografická aplikace pro správu cestovních míst, fotografií a 3D modelů. Uživatelské účty používají běžné přihlášení e-mailem a heslem. Pro cloudové úložiště je potřeba nasadit Cloudflare Worker a propojit ho s privátním GitHub repozitářem; přihlašovací formulář nevyžaduje GitHub token.

## Spuštění webu

```bash
npm install
npm run dev
```

Vytvořte `.env.local` podle `.env.example` a nastavte URL Workeru:

```env
VITE_MYWORLD_API_URL=https://myworld-account-api.<vas-ucet>.workers.dev
```

Při nasazení webu nastavte stejnou proměnnou v prostředí buildu GitHub Actions.

### Nasazení na Vercel a vlastní doména

Projekt je připravený pro Vercel (`vercel.json`: Vite build do `dist`). Web standardně používá Worker API `https://myworld-account-api.vufdux.workers.dev`; pro vlastní Worker lze tuto adresu přepsat produkční proměnnou `VITE_MYWORLD_API_URL`. Vercel může obsluhovat `vufdux.fun` nebo `www.vufdux.fun`; obě adresy musí být povolené v CORS konfiguraci Workeru. DNS zóna už používá nameservery Vercel (`ns1.vercel-dns.com`, `ns2.vercel-dns.com`), takže ji není potřeba přesměrovávat na GitHub Pages.

Vercel zde hostuje pouze webové rozhraní. Účty, šifrovaný trezor a přílohy aplikace stále ukládá existující Cloudflare Worker do soukromého GitHub repozitáře; případné Vercel Blob úložiště zatím aplikace nepoužívá.

## Nasazení API

1. Vytvořte **privátní** GitHub repozitář jen pro šifrovaná data, například `my-world-private-data`.
2. Vytvořte GitHub App a nainstalujte ji pouze do tohoto repozitáře. Aplikace potřebuje jen oprávnění **Contents: Read and write**. Zaznamenejte ID App, ID instalace a stáhněte její privátní klíč.
3. V `worker/wrangler.toml` upravte `GITHUB_OWNER`, `GITHUB_REPO` a `APP_ORIGIN` na skutečný název repozitáře a přesný původ webové aplikace.
4. Vygenerujte dva nezávislé náhodné tajné řetězce (alespoň 32 náhodných bajtů). Nastavte je jako Worker secrets, stejně jako GitHub App klíč a identifikátory:

   ```text
   npx wrangler secret put GITHUB_APP_ID
   npx wrangler secret put GITHUB_INSTALLATION_ID
   npx wrangler secret put GITHUB_APP_PRIVATE_KEY
   npx wrangler secret put INDEX_HMAC_SECRET
   npx wrangler secret put SESSION_SIGNING_SECRET
   ```

   `wrangler.toml` obsahuje omezovače pokusů o přihlášení i veřejného online vyhledávání (10 dotazů za minutu na IP). Nasazení odmítne autentizaci, pokud přihlašovací ochrana nebo tajemství nejsou nastavené.
5. Z adresáře `worker` nasaďte Worker příkazem `npx wrangler deploy`.
6. Nastavte `VITE_MYWORLD_API_URL` v GitHub Actions jako proměnnou prostředí pro sestavení Pages a znovu spusťte workflow.

Nepřidávejte privátní klíč, HMAC tajemství ani přístupové údaje do repozitáře, `.env` souboru pro web ani klientského kódu. Worker je jediná část systému, která smí zapisovat do GitHub úložiště.

## Účty a ochrana dat

- Heslo se přenáší pouze přes HTTPS a Worker ukládá jeho PBKDF2 hash se solí; samotné heslo se neukládá. E-mail slouží jako identifikátor a v úložišti je adresován pomocí HMAC.
- Místa, kategorie, nastavení, historie, mapy a přílohy se šifrují v prohlížeči pomocí AES-GCM. Šifrovací klíč je zabalený klíčem odvozeným z hesla a samostatně obnovovacím kódem.
- Session token a odemčený klíč jsou pouze v paměti aktuální karty. Po obnovení stránky se uživatel přihlásí znovu.
- Registrace v této verzi **neověřuje vlastnictví e-mailu** a sama neposílá e-mail pro reset. Zapomenuté heslo lze změnit pouze pomocí jednorázově zobrazeného obnovovacího kódu.
- Pozvánky ke společnému kalendáři jsou svázané s existujícím účtem. Šifrovací klíč kalendáře je v pozvánce pouze v URL fragmentu; pošlete celý odkaz výhradně pozvanému člověku.
- Šifrování nechrání před kompromitovaným zařízením ani před kódem webu/Workeru, který je při načtení upraven. Úložiště GitHubu obsahuje i historii změn souborů; smazání účtu nemusí odstranit historické kopie z GitHub historie.

## Funkce

- Mapa MapLibre s vyhledáváním míst a názvů lokalit
- Online objevování muzeí, atrakcí a historických/industriálních míst z OpenStreetMap v okolí zadaného města
- U nalezených lokalit se zobrazuje zdroj a informace o přístupu; mapová data nezaručují otevření ani povolení vstupu, proto je nutné podmínky ověřit před návštěvou
- Osobní místa, kategorie, fotografie, 3D modely, exporty a zálohy
- GPS trasa a odkrývání navštívených oblastí
- Přizpůsobitelné téma, akcentní barvy, šířka panelu a velikost značek
- Sdílené šifrované mapy pro více účtů; vlastník zve účty do konkrétní mapy a členové mohou přidávat vlastní hodnocení a vzpomínky k místům
- Responzivní rozhraní a základní offline cache

Online vyhledávání používá veřejné služby OpenStreetMap (Nominatim a Overpass API). Při vyhledání se poskytovateli odešle zadaný název lokality a IP adresa zařízení. Výsledky závisí na úplnosti mapových dat a dostupnosti veřejných služeb; nejsou bezpečnostním ani právním potvrzením přístupu na místo.
