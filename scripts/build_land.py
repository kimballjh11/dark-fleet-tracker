"""Natural Earth 50m land (public domain) to compact GeoJSON. Usage: zip out"""
import json, struct, sys, zipfile
b = zipfile.ZipFile(sys.argv[1]).read("ne_50m_land.shp"); p, polys = 100, []
def area(r): return sum(r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1] for i in range(len(r) - 1)) / 2
while p < len(b):
    n = struct.unpack(">i", b[p + 4:p + 8])[0] * 2; o = p + 8
    parts, pts = struct.unpack("<ii", b[o + 36:o + 44]); idx = list(struct.unpack(f"<{parts}i", b[o + 44:o + 44 + 4 * parts])) + [pts]
    q = o + 44 + 4 * parts; xy = [struct.unpack("<dd", b[q + 16 * i:q + 16 * i + 16]) for i in range(pts)]
    for i in range(parts):
        r = []
        for x, y in xy[idx[i]:idx[i + 1]]:
            c = [round(x, 2), round(y, 2)]
            if not r or r[-1] != c: r.append(c)
        if len(r) < 4: continue
        if area(r) < 0: polys.append([r])
        elif polys: polys[-1].append(r)
    p += 8 + n
json.dump({"type": "Feature", "properties": {}, "geometry": {"type": "MultiPolygon", "coordinates": polys}}, open(sys.argv[2], "w"), separators=(",", ":")); print(len(polys))
