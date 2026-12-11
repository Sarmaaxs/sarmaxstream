#!/usr/bin/env python3
"""Sign a SarmaxStream authorized-torrent catalog with the project's P-256 ECDSA key.

Usage:
  python -m pip install cryptography
  python tools/sign-rights-manifest.py --input rights-payload.json \
    --key /secure/path/rights-signing-private.pem \
    --output mobile/src/main/assets/rights/authorized-torrents.json

The payload JSON must contain {"schema": 1, "records": [...]}.
Each record must identify a movie or a single TV episode and include a magnet,
its exact v1 infoHash, a supported rights basis, HTTPS rightsUrl, and expiresAt.
Only sign entries after independently reviewing the rights evidence.
"""
import argparse
import base64
import json
from pathlib import Path
from cryptography.hazmat.primitives.serialization import load_pem_private_key
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import hashes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--input', required=True, help='Unsigned catalog payload JSON')
    ap.add_argument('--key', required=True, help='P-256 ECDSA private key PEM (keep private)')
    ap.add_argument('--output', required=True, help='Signed envelope output JSON')
    args = ap.parse_args()

    payload_obj = json.loads(Path(args.input).read_text(encoding='utf-8'))
    if payload_obj.get('schema') != 1 or not isinstance(payload_obj.get('records'), list):
        raise SystemExit('Payload must contain schema: 1 and a records array.')
    payload = json.dumps(payload_obj, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    key = load_pem_private_key(Path(args.key).read_bytes(), password=None)
    if not isinstance(key, ec.EllipticCurvePrivateKey):
        raise SystemExit('Expected a P-256 ECDSA private key.')
    signature = key.sign(payload.encode('utf-8'), ec.ECDSA(hashes.SHA256()))
    envelope = {'payload': payload, 'signature': base64.b64encode(signature).decode('ascii')}
    out = Path(args.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(envelope, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Signed {len(payload_obj["records"])} rights record(s) -> {out}')

if __name__ == '__main__':
    main()
