# Illa Zero

Battle royale cooperatiu al navegador: el teu equip (2–10 jugadors reals) contra bots, en partides de 50 o 100 participants. Inclou xat de veu.

## Publicar a GitHub Pages (sense instal·lar res)

1. Entra a github.com i crea un repositori nou i **públic** (per exemple `illa-zero`).
2. Al repositori, prem **Add file → Upload files** i arrossega-hi el contingut d'aquesta carpeta:
   `index.html`, `game.js`, `sw.js`, `manifest.webmanifest`, `icon-192.png`, `icon-512.png` **i la carpeta `assets`** sencera (models, textures i animacions).
   No cal pujar `serve.ps1` ni aquest README.
3. Prem **Commit changes**.
4. Ves a **Settings → Pages**. A *Source* tria **Deploy from a branch**, branca `main`, carpeta `/ (root)`, i desa.
5. En un o dos minuts el joc serà a `https://<el-teu-usuari>.github.io/illa-zero/`.

## Jugar amb amics

- Un jugador prem **Crear sala** i comparteix el codi de 5 lletres.
- Els altres escriuen el codi i premen **Unir-me**.
- Per parlar: activa el micròfon a la sala i mantén **T** (o el botó VEU al mòbil). Fes clic al botó de veu per deixar el micròfon obert.

L'amfitrió fa córrer els bots al seu navegador, així que convé que sigui qui tingui l'ordinador més potent. Si l'amfitrió tanca la pestanya, la partida acaba.

## Limitacions

- La connexió entre jugadors usa el servidor gratuït de PeerJS per trobar-se i després va directa (WebRTC). En algunes xarxes molt restrictives (empreses, alguns 4G) la connexió pot fallar.
- El micròfon només funciona amb `https` (GitHub Pages ho és) o a `localhost`.

## Crèdits dels recursos (tots CC0, domini públic)

- Personatges, animacions, armes i natura: Quaternius (Universal Base Characters, Universal Animation Library, Ultimate Guns, Ultimate Nature).
- Textures del terreny i dels edificis: ambientCG.

## Provar-ho a l'ordinador

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
```

i obre http://localhost:8138
