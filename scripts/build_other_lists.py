"""Adds UK, EU, Canada, Switzerland and UN vessel listings (OpenSanctions, CC BY-NC 4.0) to sanctions.json. Usage: osdir outfile"""
import datetime, json, re, sys
d, out = sys.argv[1:3]
LISTS = {"gb_fcdo_sanctions": "UK FCDO", "eu_journal_sanctions": "EU", "ca_dfatd_sema_sanctions": "Canada SEMA", "ch_seco_sanctions": "Switzerland SECO", "un_1718_vessels": "UN 1718"}
TODAY = datetime.date.today().isoformat()
def vessels(ds):
    for l in open(f"{d}/{ds}.json", encoding="utf-8"):
        e = json.loads(l)
        if e.get("schema") == "Vessel":
            for i in e["properties"].get("imoNumber", []):
                m = re.search(r"(\d{7})", i)
                if m: yield m.group(1), e
current_eu = {i for i, _ in vessels("eu_sanctions_map")}
rows = [r for r in json.load(open(out)) if r["list_name"] == "OFAC SDN"]
for ds, name in LISTS.items():
    best, skipped = {}, 0
    for imo, e in vessels(ds):
        if ds == "eu_journal_sanctions" and imo not in current_eu: skipped += 1; continue
        for s in e["properties"].get("sanctions", []):
            p = s["properties"]
            if any(x <= TODAY for x in p.get("endDate", [])): continue
            dates = p.get("listingDate") or p.get("startDate") or []
            if not dates: continue
            r = dict(imo=imo, list_name=name, list_ref=imo, listed_on=min(dates)[:10], program=(p.get("programId") or [None])[0])
            if re.fullmatch(r"\d{4}-\d\d-\d\d", r["listed_on"]) and (imo not in best or r["listed_on"] < best[imo]["listed_on"]): best[imo] = r
    rows += best.values(); print(name, len(best), "skipped not in current map", skipped)
json.dump(rows, open(out, "w")); print("total", len(rows), "distinct imo", len({r["imo"] for r in rows}))
