# Publishing Ghost Writer to the Microsoft Store (Free Code Signing)

Publishing an MSIX / AppX package through the **Microsoft Store** lets Microsoft sign and host the installer **at zero cost** (`$0` individual developer account, `$0` code-signing certificate), removing Windows SmartScreen *"Unknown publisher"* warnings completely.

---

## 1. Register a Free Microsoft Developer Account

1. Open [storedeveloper.microsoft.com](https://storedeveloper.microsoft.com) and sign in with your Microsoft account.
2. Select **Individual** developer registration (`$0`).
3. Complete the one-time government ID + selfie verification.

---

## 2. Reserve Your App & Copy Store Identity Values

1. In Microsoft Partner Center, go to **Apps and games -> New product -> MSIX or PWA app**.
2. Reserve your product name (e.g., **Ghost Writer by LaZy Labs**).
3. Open **Product management -> Product Identity** and copy these exact 3 values:
   - **Package/Identity/Name** (example: `LaZyLabs.GhostWriter`)
   - **Package/Identity/Publisher** (example: `CN=12345678-ABCD-1234-ABCD-1234567890AB`)
   - **Package/Properties/PublisherDisplayName** (example: `LaZy Labs`)

---

## 3. Build the Store Package (`Ghost.Writer.Store.<version>.appx`)

You do **not** need a code-signing certificate for Store upload — Microsoft signs the package upon ingestion.

### Option A — Build in GitHub Actions (Recommended)
1. In your GitHub repo **Settings -> Secrets and variables -> Actions**, add:
   - `MS_STORE_IDENTITY_NAME`
   - `MS_STORE_PUBLISHER`
   - `MS_STORE_PUBLISHER_DISPLAY_NAME` (`LaZy Labs`)
2. Open **Actions -> Microsoft Store Package -> Run workflow**.
3. Download the `ghost-writer-microsoft-store` artifact containing `Ghost.Writer.Store.<version>.appx`.

### Option B — Build Locally on Windows
1. Copy [`config/ms-store.example.json`](../config/ms-store.example.json) to `config/ms-store.json` (gitignored) and fill in your 3 Partner Center values.
2. Run:
   ```powershell
   npm run build:store
   ```
3. Upload the generated `release/Ghost.Writer.Store.<version>.appx` in Partner Center.

> **Auto-updater compliance:** When running from the Microsoft Store (`process.windowsStore === true`), `electron/main.ts` automatically skips GitHub `electron-updater` checks because Microsoft Store handles all app updates natively. Direct `.exe` installs from GitHub Releases continue using automatic in-app updates unchanged.

---

## 4. Partner Center Submission & Notes for Certification

1. **Capabilities (`runFullTrust`):** Electron Desktop Bridge apps automatically include `runFullTrust`. Explain why clearly in **Notes for Certification**:
   > *Ghost Writer is a local-first Windows Electron meeting assistant that runs an accompanying Rust native WASAPI audio capture module (`ghost-writer-audio`) and local SQLite vector index on the user's PC, which requires Desktop Bridge `runFullTrust` execution.*
2. **Test Account for Reviewers:** Ghost Writer requires free email login on first launch. Include a dedicated pre-verified demo test credential or clear verification instructions in **Notes for Certification** so Microsoft reviewers can sign in smoothly.
3. **WACK Pre-Check (Optional):** Before uploading, you can run Microsoft's **Windows App Certification Kit** locally against the generated `.appx` to catch any automated store policy issues early.
4. **Update your Website:** Once your Store listing is approved and live, link your **Install from Microsoft Store** badge (`ms-windows-store://pdp/?ProductId=<YOUR_PRODUCT_ID>`) alongside the direct GitHub `.exe` download in [`docs/index.html`](index.html).
