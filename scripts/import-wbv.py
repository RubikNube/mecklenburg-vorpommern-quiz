"""Generate the standalone WBV layer from the LUNG WFS and Landesverband directory."""
import argparse
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin
from xml.etree import ElementTree

import numpy as np
import shapely as geo

DATA = Path(__file__).resolve().parents[1] / "src/data"
# Geschäftsstelle laut Verbandsübersicht vom 29.07.2026
OFFICES = {
    1: "Toddin", 2: "Ludwigslust", 4: "Grevesmühlen", 5: "Schwerin",
    6: "Brüel OT Thurow", 7: "Parchim", 8: "Dobbertin", 9: "Güstrow",
    10: "Jürgenshagen", 11: "Dorf Mecklenburg", 12: "Kröpelin", 13: "Rostock",
    14: "Ribnitz-Damgarten", 15: "Grimmen", 16: "Stralsund", 17: "Teschenhagen",
    18: "Greifswald", 19: "Mölschow", 20: "Röbel", 22: "Neukalen",
    23: "Jördenstorf", 24: "Neubrandenburg", 25: "Jarmen", 27: "Anklam",
    28: "Friedland", 30: "Seebad Ueckermünde", 31: "Löcknitz",
}

LANDMARKS = {
    1: "Im Westen Mecklenburgs liegen Boizenburg und Hagenow im Verbandsgebiet.",
    2: "Das Gebiet reicht von Ludwigslust bis zur Elbe.",
    4: "Im Nordwesten des Landes liegt das Gebiet zwischen Schweriner See und Lübecker Bucht.",
    5: "Das Gebiet umfasst den Schweriner See und die Landeshauptstadt.",
    6: "Die obere Warnow fließt östlich von Schwerin durch die Gegend um Crivitz.",
    7: "In Parchim führt die Elde durch die Altstadt.",
    8: "Der Goldberger See und der Plauer See liegen in diesem Gebiet.",
    9: "Zum Einzugsgebiet der Nebel gehören der Krakower See und Güstrow.",
    10: "Das Gebiet liegt südwestlich von Rostock zwischen Beke und Warnow.",
    11: "Neben Wismar gehört auch die Insel Poel zum Gebiet.",
    12: "Der Küstenabschnitt westlich von Rostock umfasst die Gegend um Bad Doberan.",
    13: "In Warnemünde mündet die Warnow in die Ostsee.",
    14: "Bei Ribnitz-Damgarten mündet die Recknitz in den Saaler Bodden.",
    15: "Das Gebiet liegt im Binnenland südlich von Stralsund rund um Grimmen.",
    16: "Zum Küstengebiet bei Stralsund gehört auch der Borgwallsee.",
    17: "Neben Rügen gehören Hiddensee, Ummanz und Vilm zum Gebiet.",
    18: "Der Ryck fließt durch Greifswald zum Greifswalder Bodden.",
    19: "Das Gebiet umfasst den deutschen Teil Usedoms und reicht über den Peenestrom bis Wolgast.",
    20: "Neben der Müritz liegen hier der Kölpinsee und der Fleesensee.",
    22: "Bei Malchin liegt das Gebiet zwischen Malchiner See und Kummerower See.",
    23: "Die Teterower Peene entwässert einen Teil der Mecklenburgischen Schweiz.",
    24: "Zum Gebiet gehören Neustrelitz, Neubrandenburg und der Tollensesee.",
    25: "In Demmin mündet die Tollense in die Peene.",
    27: "Die untere Peene fließt bei Anklam in Richtung Peenestrom.",
    28: "Südlich von Anklam liegt der Galenbecker See im Verbandsgebiet.",
    30: "In Ueckermünde erreicht die Uecker das Stettiner Haff.",
    31: "Das Gebiet um Pasewalk reicht im Osten bis zur polnischen Grenze.",
}


class Directory(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = {}

    def handle_starttag(self, tag, attrs):
        if tag == "area":
            entry = dict(attrs)
            number = int(entry["title"].split(",")[0])
            self.links.setdefault(number, urljoin("https://wbv-mv.de/", entry["href"]))


def geometry(feature):
    surface = feature.find(".//{*}MultiSurface")
    if surface.get("srsName") != "EPSG:5650":
        raise ValueError("Expected zone-prefixed UTM coordinates")
    parts = []
    for polygon in surface.findall(".//{*}Polygon"):
        rings = [np.fromstring(r.text, sep=" ").reshape(-1, 2) - [33000000, 0]
                 for r in polygon.findall(".//{*}posList")]
        parts.append(geo.Polygon(rings[0], rings[1:]))
    return geo.MultiPolygon(parts)


def simplify(shapes):
    # Repair rings and node shared edges before simplifying the entire coverage.
    repaired = geo.set_precision(geo.buffer(shapes, 0), 10)
    edges = geo.union_all(geo.boundary(repaired))
    faces = geo.get_parts(geo.polygonize(geo.get_parts(edges)))
    owners = np.full(len(faces), -1)
    indices, regions = geo.STRtree(repaired).query(geo.point_on_surface(faces), predicate="within")
    owners[indices] = regions
    # Merge sub-pixel slivers into their longest adjoining region.
    tree = geo.STRtree(faces)
    for i in np.argsort(geo.area(faces)):
        if faces[i].area >= 250 ** 2:
            break
        neighbors = [j for j in tree.query(faces[i]) if faces[j].area > faces[i].area and owners[j] >= 0]
        if neighbors:
            j = max(neighbors, key=lambda k: faces[i].intersection(faces[k]).length)
            if faces[i].intersection(faces[j]).length:
                owners[i] = owners[j]
    regions = [geo.coverage_union_all(faces[owners == i]) for i in range(len(shapes))]
    result = geo.coverage_simplify(regions, 150)
    if not geo.coverage_is_valid(result) or not geo.is_valid(result).all():
        raise ValueError("Invalid WBV coverage")
    if not np.allclose(geo.area(result), geo.area(repaired), rtol=0.01):
        raise ValueError("Excessive area change")
    return result


def path(shape):
    # Same 250 metres per SVG unit and origin as the Revistide MV map.
    return "".join("M" + " ".join(f"{(x-201000)/250:g},{(6067000-y)/250:g}"
                                 for x, y in ring.coords[:-1]) + "Z"
                   for part in geo.get_parts(shape) for ring in [part.exterior, *part.interiors])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gml", type=Path)
    parser.add_argument("overview", type=Path)
    args = parser.parse_args()
    directory = Directory()
    directory.feed(args.overview.read_text(encoding="utf-8"))
    features = ElementTree.parse(args.gml).findall(".//{*}WBV-Gebiete")
    by_number = {int(f.findtext("{*}wbv")): f for f in features}
    if len(features) != 27 or by_number.keys() != OFFICES.keys() or directory.links.keys() != OFFICES.keys():
        raise ValueError("Check association numbers against the current directory")
    shapes = simplify([geometry(by_number[n]) for n in OFFICES])
    items = []
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1060 730">',
           '<style>path{fill:#b5ded8;stroke:#37736d;stroke-width:3;fill-rule:evenodd}path:target{fill:#095951}</style>']
    for (number, office), shape in zip(OFFICES.items(), shapes):
        feature = by_number[number]
        name = re.sub(r" *([/-]) *", r"\1", feature.findtext("{*}name"))
        code = f"wbv-{number}"
        area = round(float(feature.findtext("{*}flaeche")) / 1e6)
        items.append(dict(id=code, name=f"WBV {name}", office=office, url=directory.links[number],
                          description=f"{LANDMARKS[number]} Fläche: rund {area} km².",
                          image=f"wbv.svg#{code}"))
        svg.append(f'<path id="{code}" d="{path(shape)}"/>')
    layer = dict(id="wbv", label="Wasser- und Bodenverbände", kind="area", items=items)
    (DATA / "wbv.js").write_text("// Generated by scripts/import-wbv.py.\nexport default "
                                 + json.dumps(layer, ensure_ascii=False, indent=2) + ";\n", encoding="utf-8")
    (DATA / "wbv.svg").write_text("\n".join([*svg, "</svg>", ""]), encoding="utf-8")


if __name__ == "__main__":
    main()
