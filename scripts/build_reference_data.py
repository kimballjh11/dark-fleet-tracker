"""Builds sanction and port rows as JSON. Usage: build_reference_data.py SDN_ENHANCED.XML ne_10m_ports.zip outdir"""
import io, json, re, struct, sys, zipfile
import xml.etree.ElementTree as ET
xml, portzip, out = sys.argv[1:4]

rows, N = [], None
for _, el in ET.iterparse(xml):
    if N is None: N = el.tag.split("}")[0] + "}"
    if el.tag != N + "entity": continue
    if el.findtext(f"{N}generalInfo/{N}entityType") == "Vessel":
        docs = [d.findtext(f"{N}documentNumber") or "" for d in el.findall(f"{N}identityDocuments/{N}identityDocument")]
        dates = [s.get("datePublished") for s in el.findall(f"{N}sanctionsLists/{N}sanctionsList") if s.text == "SDN List" and s.get("datePublished")]
        progs = [p.text for p in el.findall(f"{N}sanctionsPrograms/{N}sanctionsProgram") if p.text]
        imos = {m.group(1) for d in docs if (m := re.search(r"IMO\s*(\d{7})", d))}
        for imo in sorted(imos):
            rows.append(dict(imo=imo, list_name="OFAC SDN", list_ref=el.get("id") + (f":{imo}" if len(imos) > 1 else ""),
                             listed_on=min(dates) if dates else None, program="; ".join(progs) or None))
    el.clear()
json.dump(rows, open(f"{out}/sanctions.json", "w"))

z = zipfile.ZipFile(portzip)
shp, dbf = z.read("ne_10m_ports.shp"), z.read("ne_10m_ports.dbf")
nrec, hlen, rlen = struct.unpack("<IHH", dbf[4:12])
fields, off, pos = {}, 32, 1
while dbf[off] != 0x0D:
    fields[dbf[off:off + 11].split(b"\0")[0].decode().lower()] = (pos, dbf[off + 16]); pos += dbf[off + 16]; off += 32
ports, p, i = [], 100, 0
while p < len(shp):
    ln = struct.unpack(">i", shp[p + 4:p + 8])[0] * 2
    t = struct.unpack("<i", shp[p + 8:p + 12])[0]
    if t == 1:
        lon, lat = struct.unpack("<dd", shp[p + 12:p + 28])
        a, w = fields["name"]; rec = dbf[hlen + i * rlen:hlen + (i + 1) * rlen]
        nm = rec[a:a + w].decode("utf-8", "replace").strip(" \0")
        if nm and abs(lat) <= 90 and abs(lon) <= 180: ports.append(dict(name=nm, geog=f"SRID=4326;POINT({lon} {lat})", source="Natural Earth 10m ports"))
    p += 8 + ln; i += 1
json.dump(ports, open(f"{out}/ports.json", "w"))
print("sanctions", len(rows), "distinct imo", len({r["imo"] for r in rows}), "undated", sum(not r["listed_on"] for r in rows), "ports", len(ports), "of", nrec)
