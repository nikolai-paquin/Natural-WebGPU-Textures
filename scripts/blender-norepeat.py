# Blender (4.2 or later; run on 5.1): the no-repeat set-up of docs/NO-REPEAT.md, "Blender (Shader Editor)", built with
# Blender's own nodes from an exported map set, on large planes, and rendered: the maps repeated plainly beside the
# same maps through the random-offset-per-cell nodes (remedy 1) and through the variation layer (remedy 3).
#
#   Blender --background --factory-startup --python scripts/blender-norepeat.py -- <maps folder> <material id> \
#       [--out still.png] [--tiles 6] [--size 1200] [--rotate on|off] [--samples 32] [--blend file.blend]
#
# The maps folder is an unzipped maps export (its <id>_albedo.png, _normal_opengl.png, _roughness.png and, where
# there are any, _metallic.png and _ao.png). --rotate defaults to the export's own advice (<id>_norepeat.json, or
# the noRepeat block of <id>_maps.json): off for anything with a direction (wood grain, brushed metal). --blend saves
# the scene, so the node trees can be opened and copied into another file. Uses nothing outside Blender; downloads
# nothing. Each node group made here is also usable on its own: "NT No-Repeat UV" (the random offset per cell, two
# Voronoi lattices half a cell apart, and the factor that crosses between them).
import bpy
import json
import math
import os
import sys

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def flag(name, default=None):
    if f'--{name}' in argv:
        i = argv.index(f'--{name}')
        return argv[i + 1]
    return default
pos = [a for i, a in enumerate(argv) if not a.startswith('--') and (i == 0 or not argv[i - 1].startswith('--'))]
if len(pos) < 2:
    sys.exit('usage: Blender --background --python scripts/blender-norepeat.py -- <maps folder> <material id> [--out still.png]')
folder, mid = os.path.abspath(pos[0]), pos[1]
out = os.path.abspath(flag('out', os.path.join(folder, f'{mid}-blender.png')))
tiles = float(flag('tiles', '6'))
size = int(flag('size', '1200'))
samples = int(flag('samples', '32'))
# (--literal: the document's steps as V7-01 wrote them, for comparison: the Voronoi's Scale 1.5 times the tile count
# though it is fed the already scaled UV, and the Map Range 0..0.15 to 0..1, which gives the Mix's B input the cells'
# insides and A their edges, the wrong way round)
literal = '--literal' in argv
VS = 1.5 * float(flag('tiles', '6')) if literal else 1.5

def maps_file(suffix):
    p = os.path.join(folder, f'{mid}_{suffix}.png')
    return p if os.path.exists(p) else None

advice = {}
for name in (f'{mid}_norepeat.json', f'{mid}_maps.json'):
    p = os.path.join(folder, name)
    if os.path.exists(p):
        with open(p) as f:
            j = json.load(f)
        advice = j.get('noRepeat', j)
        break
rotate = flag('rotate')
rotate = (rotate == 'on') if rotate else bool(advice.get('rotation', True))
# (the advice's stretch, but no more than 2: these nodes blend the cells by a plain fade, not by the height as the
# shader does, so narrow cells cut a wood's arches lengthwise more than long ones save; measured on oak, 2 looked best)
stretch = float(flag('stretch', min(2.0, float(advice.get('stretch', 1) or 1))))
grain_angle = float(flag('grain-angle', advice.get('grainAngle', 90)))

# ---- the scene: an empty file, a top-down orthographic camera, a raking sun and a grey world ----
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
world = bpy.data.worlds.new('World')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.32, 0.32, 0.32, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
scene.world = world
sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
sun.data.energy = 3.0
sun.rotation_euler = (math.radians(50), 0, math.radians(-45))
scene.collection.objects.link(sun)

def link(tree, a, b):
    tree.links.new(a, b)

def image_node(tree, path, colour):
    n = tree.nodes.new('ShaderNodeTexImage')
    n.image = bpy.data.images.load(path, check_existing=True)
    n.image.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    n.extension = 'REPEAT'
    n.interpolation = 'Linear'
    return n

# ---- remedy 1 as a node group: UV in, two sample positions and the factor between them out ----
# Steps 1 to 3 and 5 of the document. In: the mesh's UV (Vector), Tiles (how many times the maps repeat across the
# UV 0..1), Rotate (0 or 1), and for a surface with a direction Stretch (how many times longer the cells are along
# its grain than across, 1 for none) and Grain Angle (the grain's direction, radians from U toward V; pi / 2 up the
# tile): the export's advice, stretch and grainAngle. Out: Vector A (each Voronoi cell of a lattice 1.5 cells to a tile reads the maps at its
# own random offset, and, with Rotate, its own turn), Vector B (the same with the lattice moved half a cell), and
# Factor (0 deep inside an A cell, rising to 1 within 0.15 of a cell of its edge), for a Mix whose A input is fed by
# Vector A and whose B input by Vector B: wherever A would show its cell's hard edge, B shows instead, from inside
# one of its own cells.
def no_repeat_group():
    g = bpy.data.node_groups.new('NT No-Repeat UV', 'ShaderNodeTree')
    g.interface.new_socket('UV', in_out='INPUT', socket_type='NodeSocketVector')
    t = g.interface.new_socket('Tiles', in_out='INPUT', socket_type='NodeSocketFloat'); t.default_value = 6.0
    r = g.interface.new_socket('Rotate', in_out='INPUT', socket_type='NodeSocketFloat'); r.default_value = 1.0
    st = g.interface.new_socket('Stretch', in_out='INPUT', socket_type='NodeSocketFloat'); st.default_value = 1.0
    ga = g.interface.new_socket('Grain Angle', in_out='INPUT', socket_type='NodeSocketFloat'); ga.default_value = math.pi / 2
    for name in ('Vector A', 'Vector B'):
        g.interface.new_socket(name, in_out='OUTPUT', socket_type='NodeSocketVector')
    g.interface.new_socket('Factor', in_out='OUTPUT', socket_type='NodeSocketFloat')
    n, L = g.nodes, g.links
    gi, go = n.new('NodeGroupInput'), n.new('NodeGroupOutput')
    # 1. The UV scaled by the tile count (a Mapping node, Scale = tile count, does the same): the maps repeat once per
    # unit of it.
    scale = n.new('ShaderNodeVectorMath'); scale.operation = 'SCALE'
    L.new(gi.outputs['UV'], scale.inputs[0]); L.new(gi.outputs['Tiles'], scale.inputs['Scale'])
    # (a grain: the Voronoi's input turned so the grain runs up it (Vector Rotate, Z, by pi / 2 less the grain's angle)
    # and squeezed along it (times 1 / Stretch up), so its cells are Stretch times longer along the grain; its Scale
    # raised to Stretch / 0.9 if that is more than 1.5, so no cell is longer than 0.9 of a tile along the grain, or the
    # tile's own repeat would show inside it)
    turn = n.new('ShaderNodeMath'); turn.operation = 'SUBTRACT'; turn.inputs[0].default_value = math.pi / 2
    L.new(gi.outputs['Grain Angle'], turn.inputs[1])
    inv = n.new('ShaderNodeMath'); inv.operation = 'DIVIDE'; inv.inputs[0].default_value = 1.0
    L.new(gi.outputs['Stretch'], inv.inputs[1])
    squeeze = n.new('ShaderNodeCombineXYZ'); squeeze.inputs['X'].default_value = 1.0; squeeze.inputs['Z'].default_value = 1.0
    L.new(inv.outputs[0], squeeze.inputs['Y'])
    long = n.new('ShaderNodeMath'); long.operation = 'DIVIDE'; long.inputs[1].default_value = 0.9
    L.new(gi.outputs['Stretch'], long.inputs[0])
    vscale = n.new('ShaderNodeMath'); vscale.operation = 'MAXIMUM'; vscale.inputs[1].default_value = VS
    L.new(long.outputs[0], vscale.inputs[0])
    def warp(v):
        r = n.new('ShaderNodeVectorRotate'); r.rotation_type = 'Z_AXIS'
        L.new(v, r.inputs['Vector']); L.new(turn.outputs[0], r.inputs['Angle'])
        m = n.new('ShaderNodeVectorMath'); m.operation = 'MULTIPLY'
        L.new(r.outputs[0], m.inputs[0]); L.new(squeeze.outputs[0], m.inputs[1])
        return m.outputs[0]
    def cell_path(shift):
        # 2. Voronoi Texture, 2D, F1, Randomness 1, fed by the scaled UV, Scale 1.5 (1.5 cells to a tile). Moved by
        # half a cell for the second lattice (a Vector Math Add of (shift, shift, 0) before it, as the document's
        # second Mapping with Location 0.5 does: in Voronoi units, after its Scale, that is 0.75 of a cell).
        moved = n.new('ShaderNodeVectorMath'); moved.operation = 'ADD'
        moved.inputs[1].default_value = (shift, shift, 0)
        L.new(scale.outputs[0], moved.inputs[0])
        vor = n.new('ShaderNodeTexVoronoi'); vor.voronoi_dimensions = '2D'; vor.feature = 'F1'
        vor.inputs['Randomness'].default_value = 1.0
        L.new(vscale.outputs[0], vor.inputs['Scale'])
        L.new(warp(moved.outputs[0]), vor.inputs['Vector'])
        # 3. The cell's random colour as a random offset of up to a tile (Vector Math Add), after a turn about the
        # cell's own point (Vector Rotate, Z axis, its angle the colour's red times 2 pi; skipped, angle 0, when
        # Rotate is 0): Separate Color takes the red out.
        sep = n.new('ShaderNodeSeparateColor'); L.new(vor.outputs['Color'], sep.inputs['Color'])
        ang = n.new('ShaderNodeMath'); ang.operation = 'MULTIPLY'; ang.inputs[1].default_value = 2 * math.pi
        L.new(sep.outputs['Red'], ang.inputs[0])
        on = n.new('ShaderNodeMath'); on.operation = 'MULTIPLY'
        L.new(ang.outputs[0], on.inputs[0]); L.new(gi.outputs['Rotate'], on.inputs[1])
        # (turned about the Vector Rotate's own centre, the origin: with a random offset after it, where it turns
        # about does not matter)
        rot = n.new('ShaderNodeVectorRotate'); rot.rotation_type = 'Z_AXIS'
        L.new(scale.outputs[0], rot.inputs['Vector']); L.new(on.outputs[0], rot.inputs['Angle'])
        add = n.new('ShaderNodeVectorMath'); add.operation = 'ADD'
        L.new(rot.outputs[0], add.inputs[0]); L.new(vor.outputs['Color'], add.inputs[1])
        return moved, add
    moved_a, a = cell_path(0.0)
    _, b = cell_path(0.5)
    # 5. The factor: a second Voronoi on the first lattice, Distance to Edge, through Map Range 0..0.15 to 1..0
    # (1 at the edge, 0 from 0.15 of a cell in).
    edge = n.new('ShaderNodeTexVoronoi'); edge.voronoi_dimensions = '2D'; edge.feature = 'DISTANCE_TO_EDGE'
    edge.inputs['Randomness'].default_value = 1.0
    L.new(vscale.outputs[0], edge.inputs['Scale'])
    L.new(warp(moved_a.outputs[0]), edge.inputs['Vector'])
    mr = n.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = 0.0; mr.inputs['From Max'].default_value = 0.15
    mr.inputs['To Min'].default_value = 0.0 if literal else 1.0; mr.inputs['To Max'].default_value = 1.0 if literal else 0.0
    L.new(edge.outputs['Distance'], mr.inputs['Value'])
    L.new(a.outputs[0], go.inputs['Vector A']); L.new(b.outputs[0], go.inputs['Vector B']); L.new(mr.outputs['Result'], go.inputs['Factor'])
    return g

# ---- remedy 3 as a node group: a soft, non-repeating field over several tiles ----
# In: UV, Tiles. Out: Field (0..1: a Noise Texture fed by the UV itself, Scale 0.3 times the tile count, so one
# feature about every three tiles, Detail 2, through Map Range 0.4..0.6 to 0..1) and Offset (the same, centred:
# -0.5..0.5, for adding a little to the roughness).
def variation_group():
    g = bpy.data.node_groups.new('NT Variation', 'ShaderNodeTree')
    g.interface.new_socket('UV', in_out='INPUT', socket_type='NodeSocketVector')
    t = g.interface.new_socket('Tiles', in_out='INPUT', socket_type='NodeSocketFloat'); t.default_value = 6.0
    g.interface.new_socket('Field', in_out='OUTPUT', socket_type='NodeSocketFloat')
    g.interface.new_socket('Offset', in_out='OUTPUT', socket_type='NodeSocketFloat')
    n, L = g.nodes, g.links
    gi, go = n.new('NodeGroupInput'), n.new('NodeGroupOutput')
    s = n.new('ShaderNodeMath'); s.operation = 'MULTIPLY'; s.inputs[1].default_value = 0.3
    L.new(gi.outputs['Tiles'], s.inputs[0])
    noise = n.new('ShaderNodeTexNoise'); noise.noise_dimensions = '2D'
    noise.inputs['Detail'].default_value = 2.0
    L.new(gi.outputs['UV'], noise.inputs['Vector']); L.new(s.outputs[0], noise.inputs['Scale'])
    mr = n.new('ShaderNodeMapRange'); mr.clamp = True
    mr.inputs['From Min'].default_value = 0.4; mr.inputs['From Max'].default_value = 0.6
    L.new(noise.outputs['Fac'], mr.inputs['Value'])
    off = n.new('ShaderNodeMath'); off.operation = 'SUBTRACT'; off.inputs[1].default_value = 0.5
    L.new(mr.outputs['Result'], off.inputs[0])
    L.new(mr.outputs['Result'], go.inputs['Field']); L.new(off.outputs[0], go.inputs['Offset'])
    return g

NR, VAR = no_repeat_group(), variation_group()
SLOTS = [('albedo', 'Base Color', True), ('roughness', 'Roughness', False), ('metallic', 'Metallic', False)]

def material(mode):
    m = bpy.data.materials.new(f'{mid} {mode}')
    m.use_nodes = True
    t, n = m.node_tree, m.node_tree.nodes
    bsdf = n['Principled BSDF']
    uv = n.new('ShaderNodeTexCoord')
    if mode == 'plain':
        # (the maps repeated as any tool repeats them: the UV scaled by the tile count, straight into each map)
        sc = n.new('ShaderNodeMapping'); sc.inputs['Scale'].default_value = (tiles, tiles, 1)
        link(t, uv.outputs['UV'], sc.inputs['Vector'])
        vec_a = vec_b = sc.outputs['Vector']; fac = None
    else:
        grp = n.new('ShaderNodeGroup'); grp.node_tree = NR
        link(t, uv.outputs['UV'], grp.inputs['UV'])
        grp.inputs['Tiles'].default_value = tiles
        grp.inputs['Rotate'].default_value = 1.0 if (rotate and mode == 'norepeat') else 0.0
        grp.inputs['Stretch'].default_value = stretch
        grp.inputs['Grain Angle'].default_value = math.radians(grain_angle)
        if mode == 'variation':
            sc = n.new('ShaderNodeMapping'); sc.inputs['Scale'].default_value = (tiles, tiles, 1)
            link(t, uv.outputs['UV'], sc.inputs['Vector'])
            vec_a = vec_b = sc.outputs['Vector']; fac = None
        else:
            vec_a, vec_b, fac = grp.outputs['Vector A'], grp.outputs['Vector B'], grp.outputs['Factor']
    # 4. Every map read at both positions (Image Texture, Repeat) and mixed by the factor: a Mix node (Color, Mix)
    # per map, colours (and the normal map's colours) mixed before the Normal Map node.
    def read(suffix, colour):
        path = maps_file(suffix)
        if not path:
            return None
        ia = image_node(t, path, colour); link(t, vec_a, ia.inputs['Vector'])
        if fac is None:
            return ia.outputs['Color']
        ib = image_node(t, path, colour); link(t, vec_b, ib.inputs['Vector'])
        mix = n.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MIX'
        link(t, fac, mix.inputs['Factor']); link(t, ia.outputs['Color'], mix.inputs['A']); link(t, ib.outputs['Color'], mix.inputs['B'])
        return mix.outputs['Result']
    for suffix, socket, colour in SLOTS:
        got = read(suffix, colour)
        if not got:
            continue
        if mode == 'variation' and suffix == 'albedo':
            # remedy 3: the colour mixed toward a slightly darker, warmer copy of itself (Hue/Saturation/Value) by the
            # field: a Mix node (Color, Mix), not Multiply, which would darken everything by the copy
            var = n.new('ShaderNodeGroup'); var.node_tree = VAR
            link(t, uv.outputs['UV'], var.inputs['UV']); var.inputs['Tiles'].default_value = tiles
            hsv = n.new('ShaderNodeHueSaturation')
            hsv.inputs['Hue'].default_value = 0.49; hsv.inputs['Saturation'].default_value = 1.05; hsv.inputs['Value'].default_value = 0.88
            link(t, got, hsv.inputs['Color'])
            mix = n.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY' if literal else 'MIX'
            link(t, var.outputs['Field'], mix.inputs['Factor']); link(t, got, mix.inputs['A']); link(t, hsv.outputs['Color'], mix.inputs['B'])
            got = mix.outputs['Result']
        if mode == 'variation' and suffix == 'roughness':
            var = n.new('ShaderNodeGroup'); var.node_tree = VAR
            link(t, uv.outputs['UV'], var.inputs['UV']); var.inputs['Tiles'].default_value = tiles
            k = n.new('ShaderNodeMath'); k.operation = 'MULTIPLY_ADD'; k.inputs[1].default_value = 0.16; k.use_clamp = True
            link(t, var.outputs['Offset'], k.inputs[0]); link(t, got, k.inputs[2])
            got = k.outputs['Value']
        link(t, got, bsdf.inputs[socket])
    nrm = read('normal_opengl', False)
    if nrm:
        nm = n.new('ShaderNodeNormalMap'); nm.space = 'TANGENT'
        link(t, nrm, nm.inputs['Color']); link(t, nm.outputs['Normal'], bsdf.inputs['Normal'])
    ao = maps_file('ao')
    if ao:
        # (occlusion has no slot of its own in the Principled BSDF: multiplied into the base colour, gently)
        a = read('ao', False)
        base = bsdf.inputs['Base Color'].links[0].from_socket if bsdf.inputs['Base Color'].links else None
        if a and base:
            mul = n.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 0.6
            link(t, base, mul.inputs['A']); link(t, a, mul.inputs['B']); link(t, mul.outputs['Result'], bsdf.inputs['Base Color'])
    return m

# ---- three planes side by side, each `tiles` tiles across, seen square on from above ----
modes = ['plain', 'norepeat', 'variation']
W, gap = 6.0, 0.25
for i, mode in enumerate(modes):
    bpy.ops.mesh.primitive_plane_add(size=W, location=((i - 1) * (W + gap), 0, 0))
    ob = bpy.context.active_object
    ob.name = mode
    ob.data.materials.append(material(mode))
cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 3 * W + 2 * gap
cam.location = (0, 0, 10)
scene.collection.objects.link(cam)
scene.camera = cam
scene.render.resolution_x = size
scene.render.resolution_y = int(size * W / (3 * W + 2 * gap)) + 1
scene.render.film_transparent = False
scene.view_settings.view_transform = 'AgX' if 'AgX' in [v.identifier for v in scene.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
scene.render.image_settings.file_format = 'PNG'
scene.render.filepath = out

# Cycles on the CPU (works in the background with no display or graphics card); EEVEE if asked.
engine = flag('engine', 'CYCLES')
if engine == 'CYCLES':
    import addon_utils
    addon_utils.enable('cycles', default_set=True)
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
else:
    scene.render.engine = 'BLENDER_EEVEE'
print(f'NT: {mid}, rotation {"on" if rotate else "off"}, stretch {stretch:g} at {grain_angle:g} degrees, {tiles:g} tiles a plane, {scene.render.engine}, {scene.render.resolution_x}x{scene.render.resolution_y}')
if flag('blend'):
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(flag('blend')))
bpy.ops.render.render(write_still=True)
print(f'NT: wrote {out}')
