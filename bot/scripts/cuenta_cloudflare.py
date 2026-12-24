"""Averigua el Account ID a partir del token de Cloudflare, para no pedirlo como secreto.
Si existe el secreto CLOUDFLARE_ACCOUNT_ID, usa ese."""
import json, os, sys, urllib.error, urllib.request

def fin(msg): print(f"::error::{msg}"); sys.exit(1)

def cuentas(token, base):
    req = urllib.request.Request(f"{base}/accounts?per_page=50", headers={"Authorization": f"Bearer {token}"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return json.load(r).get("result") or []
    except urllib.error.HTTPError as e:
        fin(f"Cloudflare rechazó el token (HTTP {e.code}). Crea otro y vuelve a guardarlo en CLOUDFLARE_API_TOKEN, sin espacios.")
    except Exception as e:
        fin(f"No pude consultar Cloudflare: {type(e).__name__}. Vuelve a ejecutar el despliegue.")

cid = os.environ.get("CUENTA_MANUAL", "").strip()
if not cid:
    l = cuentas(os.environ["CLOUDFLARE_API_TOKEN"].strip(), os.environ.get("CF_API", "https://api.cloudflare.com/client/v4"))
    if not l: fin("El token no deja ver tu cuenta. Le falta el permiso Account Settings: Read. Créalo otra vez con el enlace de la guía.")
    if len(l) > 1: fin(f"El token ve {len(l)} cuentas. Crea el secreto CLOUDFLARE_ACCOUNT_ID con la que quieres usar.")
    cid = l[0]["id"]
print(f"::add-mask::{cid}")
with open(os.environ["GITHUB_ENV"], "a") as f: f.write(f"CLOUDFLARE_ACCOUNT_ID={cid}\n")
print("Cuenta de Cloudflare encontrada")
