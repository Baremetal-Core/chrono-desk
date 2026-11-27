# Trusting the Chrono Desk HTTPS certificate

Caddy signs the site certificate (`tls internal`) with its own root CA. Browsers warn until that **root
certificate** is installed on each device. This matters beyond the warning: the **Screen Wake Lock API only works
in a secure context**, so an untrusted certificate means the display can dim or sleep.

Only ever install the public `root.crt`. Never copy `root.key`.

## 1. Get the root certificate from the server

On the server (falcon):

```bash
sudo cp /var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt ~/chrono-root-ca.crt
sudo chown "$USER" ~/chrono-root-ca.crt
```

Alternatively, if a client already has a connection to the site (even untrusted), open
`https://falcon.local` and export it from the browser's certificate viewer, but the file above is simpler.

Move it to each device: USB, `scp`, cloud drive, AirDrop, or a one-off local download:

```bash
cd ~ && python3 -m http.server 9000     # then open http://falcon.local:9000/chrono-root-ca.crt ; stop it afterwards
```

Verify the file (all platforms): it should say `CN = Caddy Local Authority - ... Root`.

```bash
openssl x509 -in chrono-root-ca.crt -noout -subject -enddate
```

> The root lives about 10 years. If you reinstall Caddy or delete `/var/lib/caddy`, a **new** root is generated and
> every device must trust it again.

## 2. Install on each platform

### Android / Samsung Galaxy Note 20 (DeX)
1. Copy `chrono-root-ca.crt` to the phone.
2. Settings → Security and privacy → More security settings → Encryption & credentials → **Install a certificate →
   CA certificate** → *Install anyway* → pick the file. (Menu names vary a little by One UI version.)
3. A screen lock (PIN/pattern) must be set, otherwise Android refuses.
4. Fully close Chrome (swipe it away) and reopen `https://falcon.local`.

Notes: Chrome on Android trusts user-installed CAs. Firefox for Android does not by default. Some apps ignore user
CAs, but browsers and the installed PWA are fine. If `falcon.local` does not resolve on Android, use a DNS name
from your router or the Tailscale name (see the runbook) and re-run `sudo scripts/install.sh <that-name>`.

### iPhone / iPad
1. Send the file (AirDrop, Files, mail) and tap it → *Profile Downloaded*.
2. Settings → General → VPN & Device Management → the profile → **Install**.
3. Settings → General → About → **Certificate Trust Settings** → enable full trust for the Caddy root.

### Windows
GUI: double-click the file → *Install Certificate* → *Local Machine* → *Place all certificates in the following
store* → **Trusted Root Certification Authorities**.

PowerShell (admin):
```powershell
Import-Certificate -FilePath .\chrono-root-ca.crt -CertStoreLocation Cert:\LocalMachine\Root
```
Restart the browser. Firefox keeps its own store (see below).

### macOS
```bash
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain chrono-root-ca.crt
```
or Keychain Access → drag into *System* → open it → Trust → **Always Trust**. Restart the browser.

### Linux (Debian/Ubuntu)
```bash
sudo cp chrono-root-ca.crt /usr/local/share/ca-certificates/chrono-desk.crt
sudo update-ca-certificates
```
This covers curl, Node (with `NODE_EXTRA_CA_CERTS=/usr/local/share/ca-certificates/chrono-desk.crt`) and
system-store-aware apps. **Chrome/Chromium** on Linux uses the NSS database:
```bash
sudo apt install libnss3-tools
certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n "Chrono Desk CA" -i chrono-root-ca.crt
```
Fedora/RHEL: copy to `/etc/pki/ca-trust/source/anchors/` and run `sudo update-ca-trust`.

### Firefox (any desktop OS)
Settings → Privacy & Security → Certificates → **View Certificates → Authorities → Import** → tick *Trust this CA to
identify websites*. Or set `security.enterprise_roots.enabled` to `true` in `about:config` to use the OS store.

### The server itself (so `scripts/healthcheck.sh` can verify HTTPS)
Caddy's own host does not need the root for local checks: the scripts use `curl -k` or loopback. To make plain `curl
https://falcon.local` work there, install it like the Linux steps above.

## 3. Verify

```bash
curl https://falcon.local/api/health          # no -k: succeeds only if the CA is trusted
```
In the browser the padlock shows no warning. In Chrome, `chrome://inspect` is not needed: open the site, then
**Settings → System** in the Chrono Desk app shows *Wake lock: Held* when the secure context and permissions are OK.

## 4. Alternatives

* **Tailscale HTTPS** (`tailscale serve`): certificates come from a public CA (Let's Encrypt), so **no installation
  is needed** on any device that is on your tailnet. Good for remote access and for the phone if you only use the
  `*.ts.net` name. See the runbook.
* **Public domain + DNS challenge**: a real certificate for a domain you own works everywhere with nothing to install,
  at the cost of setting up a DNS API token in Caddy.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Still "Not secure" on Android | CA not installed as *CA certificate* (not *VPN & app user certificate*); fully restart Chrome; check the screen lock is set |
| Works in Chrome but not Firefox | Import into Firefox separately |
| Warning returns after reinstalling the server | Caddy generated a new root; remove the old one from the device and install the new `root.crt` |
| Name mismatch (`ERR_CERT_COMMON_NAME_INVALID`) | You are opening a name other than the one in the Caddyfile (e.g. an IP). Use the configured name or re-run `scripts/install.sh <name>` |
| `falcon.local` not found on Android | mDNS is unreliable there: use a router DNS name, the Tailscale name, or the IP with a matching site name |
| Wake lock "Unsupported" | Page is not a secure context: fix the certificate / use HTTPS |
