"""
A STEP assembly whose top level places its parts with mapped items (REPRESENTATION_MAP + MAPPED_ITEM),
as some CAD programs write them, for testing moving an assembly's zero (src/zero/stepShift.ts).

Made from test-files/nested_assembly_mm.step (tools/make_nested_assembly.py): each top-level
part (the plate and the two pins: NEXT_ASSEMBLY_USAGE_OCCURRENCE with its
CONTEXT_DEPENDENT_SHAPE_REPRESENTATION and ITEM_DEFINED_TRANSFORMATION) becomes a MAPPED_ITEM in the
top level's representation, placing the part's representation from its own frame to the same target
placement; the placed products' shape links are removed so they're read only through the maps. The
sub-assembly keeps its occurrence, so the file uses both ways of placing parts. The targets leave the
top level's item list: OpenCascade treats a placement listed there as the level's own frame.

Writes test-files/mapped_assembly_mm.step. With OCP installed (pip install cadquery-ocp), checks that
OpenCascade reads it with the same vertices as the original.
"""
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "test-files", "nested_assembly_mm.step")
OUT = os.path.join(HERE, "..", "test-files", "mapped_assembly_mm.step")

text = open(SRC, encoding="latin1").read()
head, data = text.split("DATA;", 1)
data, tail = data.split("ENDSEC;", 1)
ents = {m.group(1): m.group(2) for m in re.finditer(r"#(\d+)\s*=\s*(.*?);\s*(?=#\d+\s*=|$)", data, re.S)}
order = list(ents)
refs = lambda s: re.findall(r"#(\d+)", s)

nauo = {i: refs(b) for i, b in ents.items() if b.startswith("NEXT_ASSEMBLY_USAGE_OCCURRENCE")}
children = {r[1] for r in nauo.values()}
parents = {r[0] for r in nauo.values()}
root = (parents - children).pop()
pds_of = {i: refs(b)[0] for i, b in ents.items() if b.startswith("PRODUCT_DEFINITION_SHAPE")}
root_rep = next(refs(b)[1] for b in ents.values() if b.startswith("SHAPE_DEFINITION_REPRESENTATION") and pds_of.get(refs(b)[0]) == root)

drop, items, nxt = set(), [], max(map(int, ents)) + 1
tops = [(i, refs(b)) for i, b in ents.items() if b.startswith("CONTEXT_DEPENDENT_SHAPE_REPRESENTATION")]
tops = [(i, r) for i, r in tops if nauo[pds_of[r[1]]][0] == root and nauo[pds_of[r[1]]][1] not in parents]
placed = set()
for k, (cdsr, (rel, pds)) in enumerate(tops):
    child_rep, parent_rep = re.search(r"REPRESENTATION_RELATIONSHIP\('[^']*','[^']*',#(\d+),#(\d+)\)", ents[rel]).groups()
    assert parent_rep == root_rep
    idt = re.search(r"WITH_TRANSFORMATION\(#(\d+)\)", ents[rel]).group(1)
    origin, target = refs(ents[idt])
    drop |= {cdsr, rel, idt, pds, pds_of[pds]}
    placed.add(nauo[pds_of[pds]][1])
    m, mi = str(nxt), str(nxt + 1)
    nxt += 2
    ents[m] = f"REPRESENTATION_MAP(#{origin},#{child_rep})"
    ents[mi] = f"MAPPED_ITEM('',#{m},#{target})"
    order += [m, mi]
    items.append(mi)
# The placed products are read through the maps only.
for i, b in list(ents.items()):
    if b.startswith("SHAPE_DEFINITION_REPRESENTATION") and pds_of.get(refs(b)[0]) in placed:
        drop.add(i)
targets = {refs(ents[i])[-1] for i in items}
ents[root_rep] = re.sub(r"\(([^()]*)\)", lambda g: "(" + ",".join([r for r in g.group(1).split(",") if r.strip().lstrip("#") not in targets] + ["#" + i for i in items]) + ")", ents[root_rep], count=1)

body = "".join(f"#{i} = {ents[i]};\n" for i in order if i not in drop)
open(OUT, "w", encoding="latin1").write(head + "DATA;\n" + body + "ENDSEC;" + tail)
print("wrote", os.path.relpath(OUT), len(items), "mapped items")

try:
    from OCP.STEPControl import STEPControl_Reader
    from OCP.TopExp import TopExp_Explorer
    from OCP.TopAbs import TopAbs_VERTEX
    from OCP.BRep import BRep_Tool
    from OCP.TopoDS import TopoDS
except ImportError:
    sys.exit(0)


def vertices(path):
    r = STEPControl_Reader()
    assert int(r.ReadFile(path)) == 1
    r.TransferRoots()
    e, out = TopExp_Explorer(r.OneShape(), TopAbs_VERTEX), []
    while e.More():
        p = BRep_Tool.Pnt_s(TopoDS.Vertex(e.Current()))
        out.append((round(p.X(), 6), round(p.Y(), 6), round(p.Z(), 6)))
        e.Next()
    return sorted(out)


a, b = vertices(SRC), vertices(OUT)
print("OpenCascade reads the same vertices as the original:", a == b, len(a), len(b))
