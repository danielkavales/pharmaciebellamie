# Construction de l'installateur Windows

Prérequis : Node.js 20+, Inno Setup 6 (`ISCC.exe`), compilateur C# .NET Framework (`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`).

1. **Icône** (optionnelle, déjà générée dans `assets/pharmacie.ico`) :
   ```bash
   python installer/make_icon.py
   ```
2. **Lanceur graphique** (sans fenêtre de terminal) :
   ```bash
   csc.exe /nologo /target:winexe /optimize+ /platform:anycpu /win32icon:installer\assets\pharmacie.ico ^
     /reference:System.dll /reference:System.Windows.Forms.dll /out:installer\bin\PharmacieBellamie.exe installer\launcher\PharmacieBellamie.cs
   ```
3. **Interface web** : `npm run build`.
4. **Dossier de préparation** `C:\tmp\pharmacie-stage\` :
   - `runtime\` : Node.js Windows x64 embarqué (`node.exe` + dossier `node_modules` de npm).
   - `package.json` : dépendances serveur uniquement (`better-sqlite3`, `cookie-parser`, `exceljs`, `express`, `pdfkit`, `tsx`), puis `npm install --omit=dev`.
   - Copier `dist\`, `server\`, `PHARMACIE-BELLAMIE.bat`, `PHARMACIE-BELLAMIE-DEMO.bat` et `PharmacieBellamie.exe`.
   - Ne jamais copier `data\`, `data-demo\` ni `logs\` dans le dossier de préparation.
5. **Compilation** : `ISCC.exe installer\pharmacie.iss` → `C:\tmp\Pharmacie-Bellamie-Setup.exe`.

## Comportement du lanceur (`PharmacieBellamie.exe`)

- `PharmacieBellamie.exe` : mode production, port 3001, données dans `data\`.
- `--demo` : mode formation, port 3002, données dans `data-demo\`.
- `--stop` / `--stop --demo` : arrête proprement l'instance (utilisé par l'installateur et le désinstallateur).
- `--no-browser` : ne pas ouvrir le navigateur (tests).
- Le serveur Node est lancé sans fenêtre ; sa sortie est écrite dans `logs\serveur.log` (ou `serveur-formation.log`).
- Un verrou (mutex Windows) empêche deux instances du même mode ; un clic supplémentaire ouvre le navigateur.
- Données protégées : l'installateur arrête l'application avant de remplacer les fichiers, sauvegarde `data\pharmacie.db` dans `data\pre-upgrade-backups\` et ne supprime jamais `data\`, `data-demo\` ni `logs\`.
