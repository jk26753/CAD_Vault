"""Read-only: list the colours OpenCASCADE's full STEP exporter finds in a STEP file.

It converts the STEP to a temporary GLB with cascadio (OpenCASCADE's glTF exporter, which also
applies colours set on assembly components) and prints each colour with the parts using it.
Compare with: node tools/step-colors.cjs --parts <file>  (the reader the viewer uses today).
Nothing in the vault is changed; the temporary GLB is deleted.

Setup (once, in the backend virtual environment):
    .\\backend\\.venv\\Scripts\\python.exe -m pip install cascadio==0.0.17
Usage:
    .\\backend\\.venv\\Scripts\\python.exe tools\\step-colors-occt.py "C:\\path\\to\\assembly.step"
"""
import json
import struct
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

try:
    import cascadio
except ImportError:
    sys.exit("cascadio is not installed. Run: .\\backend\\.venv\\Scripts\\python.exe -m pip install cascadio==0.0.17")


def to_srgb(c):
    """glTF stores linear colour; convert to normal (sRGB) colour, as SolidWorks shows it."""
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


for step in sys.argv[1:]:
    with tempfile.TemporaryDirectory() as tmp:
        glb = Path(tmp) / "out.glb"
        cascadio.step_to_glb(step, str(glb), 0.1, 0.5)
        data = glb.read_bytes()
    size = struct.unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20:20 + size])
    mats = gltf.get("materials", [])
    hexes = []
    for m in mats:
        rgb = m.get("pbrMetallicRoughness", {}).get("baseColorFactor", [1, 1, 1, 1])[:3]
        hexes.append("#%02x%02x%02x" % tuple(round(255 * min(1.0, to_srgb(v))) for v in rgb))
    # which named nodes (parts) use each colour
    users = defaultdict(set)
    meshes = gltf.get("meshes", [])
    for node in gltf.get("nodes", []):
        if "mesh" in node:
            for prim in meshes[node["mesh"]].get("primitives", []):
                if "material" in prim:
                    users[hexes[prim["material"]]].add(node.get("name") or meshes[node["mesh"]].get("name") or "(no name)")
    print(f"\n{step}\n  colours found by OpenCASCADE: {' '.join(sorted(set(hexes))) or 'none'}")
    for colour in sorted(users):
        names = sorted(users[colour])
        shown = ", ".join(n[:40] for n in names[:6]) + (f" ... (+{len(names) - 6} more)" if len(names) > 6 else "")
        print(f"    {colour}: {len(names)} part(s): {shown}")
