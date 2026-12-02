"""Phase 0 probe: summarise OFAC SDN_ENHANCED.XML vessels and OpenSanctions maritime.csv overlap."""
import collections, csv, json, re, sys
import xml.etree.ElementTree as ET
xml, oscsv, out = sys.argv[1:4]
N = None; rows = []
for ev, el in ET.iterparse(xml, events=("end",)):
    tag = el.tag.split("}")[1]
    if N is None and "}" in el.tag: N = "{" + el.tag.split("}")[0][1:] + "}"
    if tag != "entity": continue
    if el.findtext(f"{N}generalInfo/{N}entityType") == "Vessel":
        feats = collections.defaultdict(list)
        for f in el.findall(f"{N}features/{N}feature"):
            feats[f.findtext(f"{N}type")].append(f.findtext(f"{N}value"))
        docs = [d.findtext(f"{N}documentNumber") or "" for d in el.findall(f"{N}identityDocuments/{N}identityDocument")]
        imo = next((m.group(1) for d in docs if (m := re.search(r"IMO\s*(\d{7})", d))), None)
        name = el.findtext(f"{N}names/{N}name/{N}translations/{N}translation/{N}formattedFullName")
        rows.append(dict(id=el.get("id"), name=name, imo=imo,
            listed_on=min([s.get("datePublished") for s in el.findall(f"{N}sanctionsLists/{N}sanctionsList") if s.get("datePublished")], default=None),
            programs=[p.text for p in el.findall(f"{N}sanctionsPrograms/{N}sanctionsProgram")],
            vessel_type=(feats.get("VESSEL TYPE") or [None])[0], flag=(feats.get("Vessel Flag") or [None])[0],
            former_flags=feats.get("Former Vessel Flag", []), tonnage=(feats.get("Vessel Tonnage") or [None])[0]))
    el.clear()
t = [r for r in rows if r["vessel_type"] and "tanker" in r["vessel_type"].lower()]
print("vessels", len(rows), "imo", sum(bool(r["imo"]) for r in rows), "listed_on", sum(bool(r["listed_on"]) for r in rows),
      "tankers", len(t), "tanker imo", sum(bool(r["imo"]) for r in t), "tanker tonnage", sum(bool(r["tonnage"]) for r in t), "tanker listed_on", sum(bool(r["listed_on"]) for r in t))
os_rows = [r for r in csv.DictReader(open(oscsv, encoding="utf-8")) if r["type"] == "VESSEL" and r["imo"]]
s = {r["imo"].replace("IMO", "") for r in os_rows if "sanction" in r["risk"].split(";")}
sh = {r["imo"].replace("IMO", "") for r in os_rows if "mare.shadow" in r["risk"].split(";")}
of = {r["imo"] for r in rows if r["imo"]}
print("OS sanction IMO", len(s), "shadow", len(sh), "shadow only", len(sh - s), "OFAC in OS", len(of & s), "OFAC not in OS", len(of - s))
print("OS datasets", collections.Counter(d for r in os_rows if "sanction" in r["risk"].split(";") for d in r["datasets"].split(";")).most_common(15))
json.dump(t[:25], open(out, "w"), indent=1)
