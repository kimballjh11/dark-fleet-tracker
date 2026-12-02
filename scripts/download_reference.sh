#!/usr/bin/env bash
# Downloads sanctions and port sources and builds JSON rows. Usage: download_reference.sh workdir outdir
set -euo pipefail
W=$1 O=$2; mkdir -p "$W/os" "$O"
get() { curl -fsSL --retry 3 --max-time 300 -A dark-fleet-tracker -o "$2" "$1"; }
get https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/SDN_ENHANCED.XML "$W/sdn.xml"
get https://naciscdn.org/naturalearth/10m/cultural/ne_10m_ports.zip "$W/ports.zip"
for d in gb_fcdo_sanctions eu_journal_sanctions eu_sanctions_map ca_dfatd_sema_sanctions ch_seco_sanctions un_1718_vessels; do
  get "https://data.opensanctions.org/datasets/latest/$d/targets.nested.json" "$W/os/$d.json"
done
python3 -I "$(dirname "$0")/build_reference_data.py" "$W/sdn.xml" "$W/ports.zip" "$O"
python3 -I "$(dirname "$0")/build_other_lists.py" "$W/os" "$O/sanctions.json"
