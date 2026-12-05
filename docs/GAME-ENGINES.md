# Materials in game engines

The studio's **Export maps** (Export group, or ⌘K "Export maps") draws a material's maps with its own shader and
packs them for the engine you choose under **For**:

| For | Files (`<id>` the material's id) | Normal | Packed map |
|---|---|---|---|
| Plain maps (default) | `<id>_albedo`, `_normal_opengl`, `_roughness`, `_metallic`, `_ao`, `_height` | OpenGL (green up) | none |
| Unreal | `T_<Name>_BC`, `T_<Name>_N`, `T_<Name>_ORM`, `T_<Name>_H` | DirectX (green down) | R occlusion, G roughness, B metallic |
| Unity URP | `<id>_BaseMap`, `_Normal`, `_MetalAOSmooth`, `_Height` | OpenGL | R metallic, G occlusion, B unused, A smoothness |
| Unity HDRP | `<id>_BaseColor`, `_Normal`, `_MaskMap`, `_Height` | OpenGL | R metallic, G occlusion, B detail mask (white), A smoothness |
| Godot | `<id>_albedo`, `_normal`, `_orm`, `_height` | OpenGL | R occlusion, G roughness, B metallic |
| glTF | `<id>_baseColor`, `_normal`, `_occlusionRoughnessMetallic`, `_height`, and `<id>.gltf` | green up | R occlusion, G roughness, B metalness |

Every pack has a `README.md` with these steps for that material and its real size, and the JSON note
`<id>_maps.json` (what each file holds, the size, the height's span, what the maps lose). Colour maps are sRGB; every
other map is linear data, so **sRGB must be off** for them on import. Smoothness is one minus roughness exactly: every
engine here, like three.js, uses perceptual roughness.

Where each convention comes from (the engines' own documentation, read 2026-11-27): Unreal's DirectX normals from
"Setting up Assets for Fab in Launcher" ("in the DirectX convention by default") and sRGB off for normals and masks
from "Texture Properties" and "Using Texture Masks in Unreal Engine" (the R, G, B order of the ORM map is a common
choice, not one Unreal fixes: you wire it in the material); URP's packed map from "Assign a channel-packed texture to a
URP material"; HDRP's mask map from "Mask and detail maps"; Godot's OpenGL normals from "Standard Material 3D and ORM
Material 3D" and "Importing images", its height direction from "BaseMaterial3D" (the class page for ORMMaterial3D does
not name the channel order; R, G, B as glTF is what Godot's glTF import uses, checked below); glTF's from the Khronos
glTF 2.0 specification.

## Options

- **Height: 16-bit.** The height is read from the shader as floats (a float render target; the relief at each pixel is
  worked out in full there, not taken from an 8-bit map) and written as a 16-bit greyscale PNG, so displacement does
  not step. On red-brick-wall at 1024 pixels it uses 28,177 different levels, on corrugated-iron at 512 pixels 63,277
  (8 bits has 256). Without the 16-bit option, or for a material with no relief layer, the height is an 8-bit map and the JSON note says so.
  **Godot reduces any PNG to 8 bits a channel on import** ("Importing images"; checked: Godot 4.7 loads the 16-bit file
  as L8), so the 16 bits do not reach a Godot material.
- **Real size.** The README, the JSON note (`realSize`) and the dialog state how wide one tile is in metres, and the
  glTF plane is made that size. It comes from the preset's `realSize` if it has one; else from what the structure knows
  in real units (a brick course 75 mm; a corrugation 76 mm; a weave taken at about 30 threads a centimetre); else from a
  family default (`packages/schema/src/size.ts`). The last two are rough, right to within about a factor of two: set
  `realSize` in a preset to state it. Use it for tiling: repeat = (surface size in metres) / (tile size).
- **What the maps lose.** Some materials cannot be held by flat maps seen face on: cloth's drape and fibre halo, sheen,
  clear coat, light through glass, fur's shells, a liquid's motion, colour that changes with the view, an anisotropic
  highlight's direction. The dialog says so, the material's label in the studio says so ("Maps lose: …"), and the
  library's **Exports exactly** filter lists only the materials whose maps hold them faithfully (290 of 465).
- **No-repeat kit** goes with Plain maps only (its three.js material reads those files). For a large surface in an
  engine, see [NO-REPEAT.md](NO-REPEAT.md).
- **KTX2** is not written. A useful KTX2 is GPU-compressed (Basis Universal ETC1S or UASTC), which needs a Basis
  encoder (for example the Basis Universal encoder built to WebAssembly, or KTX-Software's `ktx create`): a new
  dependency, so not added. Convert the PNGs with such a tool if your engine wants KTX2.

## Unreal Engine 5

*Not run in the tool: Unreal is not installed where these steps were written. Check names against your version.*

1. Unzip the Unreal pack and drag the PNGs into the Content Browser.
2. `T_<Name>_BC`: leave as imported (Compression Settings Default, sRGB on).
3. `T_<Name>_N`: Compression Settings **Normalmap**, sRGB off. It is already DirectX: leave **Flip Green Channel** off.
4. `T_<Name>_ORM`: Compression Settings **Masks (no sRGB)**. In the material sample it with Sampler Type **Linear
   Color**; wire **R to Ambient Occlusion, G to Roughness, B to Metallic**.
5. `T_<Name>_H`: sRGB off; Compression **Grayscale** for an 8-bit file; for a 16-bit one **Displacementmap** (listed as
   8/16-bit in UE 4.27's table), and check that the texture editor shows a 16-bit format before relying on it. Use it
   for parallax occlusion mapping or displacement, its scale from the README (metres from black to white).
6. Tiling: a TextureCoordinate node with UTiling, VTiling = surface size in metres / tile size.

## Unity 6 (URP)

*Not run in the tool: Unity is not installed where these steps were written.*

1. Copy the URP pack into `Assets`.
2. `_BaseMap`: Texture Type Default, sRGB (Color Texture) on; the Lit material's **Base Map**.
3. `_Normal`: Texture Type **Normal map** (Unity reads OpenGL normals: no flip); **Normal Map**.
4. `_MetalAOSmooth`: Texture Type Default, **sRGB (Color Texture) off**. Assign it to **Metallic Map** and **Occlusion
   Map** both; Smoothness Source **Metallic Alpha** (the default); Smoothness slider at 1 so the map is used as it is.
5. `_Height`: Default, sRGB off; **Height Map**, strength by eye.
6. Tiling on the material: surface size in metres / tile size.

## Unity 6 (HDRP)

*Not run in the tool: Unity is not installed where these steps were written.*

1. Copy the HDRP pack into `Assets`.
2. `_BaseColor`: sRGB on; **Base Map**.
3. `_Normal`: Texture Type **Normal map**; **Normal Map** (tangent space).
4. `_MaskMap`: Texture Type Default, **sRGB (Color Texture) off**; **Mask Map**; Metallic, Ambient Occlusion and
   Smoothness Remapping 0 to 1.
5. `_Height`: sRGB off; **Height Map**, Displacement Mode Pixel or Vertex, Parametrization **Amplitude** at the README's
   height span, Base 0.5.

## Godot 4

Checked in the tool with Godot 4.7.2 (headless): the glTF pack's `.gltf` loads through Godot's own `GLTFDocument` as a
StandardMaterial3D with albedo, normal map on, roughness from the **green** channel, metallic from **blue** and ambient
occlusion from **red** of the packed image. The ORMMaterial3D steps below were not opened in the editor.

1. Copy the Godot pack into the project.
2. New **ORMMaterial3D**: Albedo > Texture `_albedo`; ORM > Texture `_orm`.
   (On a StandardMaterial3D: `_orm` in Roughness, Metallic and Ambient Occlusion with their Texture Channel **Green**,
   **Blue**, **Red**, and Roughness and Metallic at 1.)
3. Normal Map: enable, Texture `_normal`. Leave the import option **Normal Map Invert Y** off (Godot reads OpenGL
   normals); Godot sets the file's import to Normal Map itself once it is used there.
4. Height: enable, Texture `_height`, **Flip Texture off** (white is high). Scale by eye. 8 bits only (above).
5. UV1 > Scale: surface size in metres / tile size, or Triplanar.

## glTF (Blender, three.js, any viewer)

The `.gltf` is a flat square at the tile's real size, facing +Z, UVs 0 to 1, with a metallic-roughness material that
uses the PNGs beside it (occlusion and metallic-roughness are one image). glTF has no height slot; `_height` is beside
it.

Checked in the tool with Blender 5.1.2 (background, File > Import > glTF 2.0): red-brick-wall imports as a 1.125 m by
1.05 m plane; Base Color from `_baseColor` (sRGB), Roughness from the packed image's Green and Metallic from its Blue
through Separate Color (Non-Color), Normal through a Normal Map node (Non-Color), Occlusion from Red into the glTF
Material Output; and it renders (Cycles). corrugated-iron the same, 0.608 m square. The channels of every pack were
also read back from the files and compared with the plain maps of the same export: every value matches.

In Blender, set the Displacement of the material from `_height` (Non-Color) with its Scale at the README's span.
