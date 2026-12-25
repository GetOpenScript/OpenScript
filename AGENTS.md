# Chrome Web Store Instructions

The following environment variables are configured on the host system:
- `CHROME_CLIENT_ID`
- `CHROME_CLIENT_SECRET`
- `CHROME_REFRESH_TOKEN`

## Chrome Extension Details
- **Extension ID:** `dkelmgdchndagjemmodhkphdikhpnfol`

# Firefox Add-ons Instructions

Credentials: `FIREFOX_JWT_ISSUER`, `FIREFOX_JWT_SECRET`

1. `npm run zip:firefox`
2. `git archive -o openscript-source.zip HEAD`
3. `npm run publish:firefox` (`-- --check` only validates)

- **Add-on ID:** `openscript@getopenscript`
