"""Phase 0 probe: summarise Open Waters snapshots; write an openly licensed fixture subset."""
import collections, csv, glob, json, os, statistics as st, sys
from datetime import datetime
priv, out = sys.argv[1:3]
OPEN = {"digitraffic", "barentswatch"}  # CC BY 4.0 / NLOD 2.0. AISHub forbids passing on raw data; aisstream has no terms.
lst, sh = set(), set()
for r in csv.DictReader(open(f"{priv}/maritime.csv", encoding="utf-8")):
    if r["type"] == "VESSEL" and r["imo"]:
        k = r["risk"].split(";"); i = r["imo"].replace("IMO", "")
        if "sanction" in k: lst.add(i)
        elif "mare.shadow" in k: sh.add(i)
keep = []
for f in sorted(glob.glob(f"{priv}/snap_*.json")):
    fs = json.load(open(f))["features"]; now = datetime.fromtimestamp(os.path.getmtime(f)).astimezone()
    t = [x for x in fs if 80 <= (x["properties"].get("type") or 0) <= 89]
    nl = [x for x in t if x["properties"]["source"] != "aisstream"]
    ages = [(now - datetime.fromisoformat(x["properties"]["seen"].replace("Z", "+00:00"))).total_seconds() / 60 for x in t]
    im = [str(x["properties"].get("imo")) for x in nl]
    print(f"{os.path.basename(f)[5:-5]:14} all={len(fs):5} tankers={len(t):4} tankers_excl_aisstream={len(nl):4} sanctioned={len(lst & set(im)):3} shadow_only={len(sh & set(im)):3} median_age_min={st.median(ages) if ages else float('nan'):.1f} no_type={sum(not x['properties'].get('type') for x in fs)}")
    keep += [x for x in fs if x["properties"]["source"] in OPEN and 70 <= (x["properties"].get("type") or 0) <= 89]
json.dump({"type": "FeatureCollection", "attribution": ["Source: Fintraffic / digitraffic.fi, license CC 4.0 BY", "Data delivered by BarentsWatch (NLOD 2.0)"], "features": keep}, open(out, "w"), indent=0)
print("fixture rows", len(keep))
