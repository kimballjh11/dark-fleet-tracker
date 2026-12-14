#!/usr/bin/env bash
# Downloads sanctions, watchlist and port sources and builds JSON rows. Usage: download_reference.sh workdir outdir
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
# Watchlists and port state detentions (OpenSanctions, CC BY-NC 4.0). Kept apart from sanctions: they are never shown as listings.
mkdir -p "$W/watch"
for d in ua_war_sanctions paris_mou_banned tokyo_mou_detention black_sea_mou_detention abuja_mou_detention; do
  get "https://data.opensanctions.org/datasets/latest/$d/targets.nested.json" "$W/watch/$d.json"
done
python3 -I "$(dirname "$0")/build_watchlists.py" "$W/watch" "$O/watchlists.json"
