#!/bin/zsh
# Records raw ODP search responses for the patents listed in the EA's patents-verified.yaml, for the Worker tests.
# Josh runs this; the key is read from Keychain inside the script and never printed.
#   worker/tools/record-fixtures.sh
set -euo pipefail
cd "${0:A:h}/.."
YAML="$HOME/Library/Mobile Documents/com~apple~CloudDocs/EA/projects/personal-site/patents-verified.yaml"
OUT=test/fixtures/raw
mkdir -p "$OUT"
KEY=$(security find-generic-password -s uspto-odp-api-key -w 2>/dev/null || security find-generic-password -l uspto-odp-api-key -w)
numbers=(${(f)"$(grep -oE 'id: US[0-9]+' "$YAML" | sed -E 's/id: US//')"})
for n in $numbers; do
  code=$(curl -sS -o "$OUT/$n.json" -w '%{http_code}' -H "X-API-KEY: $KEY" -H 'Accept: application/json' \
    "https://api.uspto.gov/api/v1/patent/applications/search?q=applicationMetaData.patentNumber:$n&limit=1")
  print "$n $code"
  sleep 1.2
done
unset KEY
print "Saved to worker/$OUT"
