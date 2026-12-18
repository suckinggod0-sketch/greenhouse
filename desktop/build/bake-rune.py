"""Run Blender --background --factory-startup --python desktop/build/bake-rune.py.
The editable input is the approved three-shell export. The runtime atlas stores
three surface distances and the growth weight of each crest at 8 bits each.
"""
import heapq
import math
from pathlib import Path
import struct
import bpy
from mathutils import Vector

root = Path(__file__).resolve().parents[1] / 'src/renderer/src/greenhouse-v2'
source = (root / 'rune.bin').read_bytes()
out = bytearray()
offset = 0


def distances(points, neighbors, seed):
    origin = max(range(len(points)), key=lambda i: points[i].normalized().dot(seed))
    dist = [math.inf] * len(points)
    dist[origin] = 0
    heap = [(0, origin)]
    while heap:
        d, i = heapq.heappop(heap)
        if d > dist[i]:
            continue
        for j, length in neighbors[i]:
            if d + length < dist[j]:
                dist[j] = d + length
                heapq.heappush(heap, (dist[j], j))
    assert all(map(math.isfinite, dist))
    size = max(dist)
    return [round(255 * d / size) for d in dist]


for layer, radius in enumerate([1.63, .995, .446]):
    count, length = struct.unpack_from('<II', source, offset)
    offset += 8
    vertices = list(struct.iter_unpack('<6f', source[offset:offset + count * 24]))
    offset += count * 24
    triangles = list(struct.iter_unpack('<3I', source[offset:offset + length * 4]))
    offset += length * 4
    assert count < 65536
    mesh = bpy.data.meshes.new('Shell')
    mesh.from_pydata([v[:3] for v in vertices], [], triangles)
    mesh.update()
    points = [v.co.copy() for v in mesh.vertices]
    neighbors = [[] for _ in points]
    for edge in mesh.edges:
        a, b = edge.vertices
        distance = (points[a] - points[b]).length
        neighbors[a].append((b, distance))
        neighbors[b].append((a, distance))
    maps = [distances(points, neighbors, Vector(axis)) for axis in
            [(-.65, -.7, .42), (.75, .42, -.51), (.32, -.51, -.82)]]
    # Draw out a handful of high crests without expanding the whole shell.
    crests = []
    if layer == 0:
        for p in sorted(points, key=lambda p: -p.length):
            if all((p.normalized() - q).length > .61 for q in crests):
                crests.append(p.normalized())
            if len(crests) == 8:
                break
    print('layer', layer, count, len(triangles), 'max radius', max(p.length for p in points), 'crests',len(crests))
    out.extend(struct.pack('<II', count, length))
    for i, p in enumerate(points):
        h = min(((p.normalized()-q).length for q in crests), default=1)
        weight = max(0, 1 - h/.265)**2
        n = Vector(vertices[i][3:]).normalized()
        # Relax coarse creases in the exported normals, preserving the pore rims.
        local = sum((Vector(vertices[j][3:]) for j, _ in neighbors[i]), Vector())
        n = n.lerp(local.normalized(), .28).normalized()
        out.extend(struct.pack('<6h4B', *(round(x*8192) for x in p),
                               *(round(x*32766) for x in n), *(m[i] for m in maps), round(weight*255)))
    for face in triangles:
        out.extend(struct.pack('<3H', *face))
    bpy.data.meshes.remove(mesh)
assert offset == len(source)
(root / 'runeCells.bin').write_bytes(out)
print('baked', len(out))
