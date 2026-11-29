"""Write the five benchmark scenes and their self-made image files.

    python scripts/engine3d/benchmarks/make_scenes.py [folder]

Without an argument the files beside this script are rewritten. Every pixel and
number is computed here, so the assets carry no third-party licence. No bpy.
Changing a scene makes older benchmark numbers incomparable.
"""

import json
import math
import struct
import sys
import zlib
from pathlib import Path

HDRI_SIZE = (512, 256)
TEXTURE_SIDE = 256


def png(side, pixel):
    """An RGB PNG whose pixel at (x, y) is ``pixel(x, y)``."""
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data)))

    rows = b"".join(
        b"\0" + bytes(v for x in range(side) for v in pixel(x, y))
        for y in range(side))
    header = struct.pack(">IIBBBBB", side, side, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
            + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


def rgbe(red, green, blue):
    largest = max(red, green, blue)
    if largest < 1e-32:
        return 0, 0, 0, 0
    mantissa, exponent = math.frexp(largest)
    factor = mantissa * 256 / largest
    return (int(red * factor), int(green * factor), int(blue * factor),
            exponent + 128)


def run_length(values):
    """One channel of one row in the Radiance run-length form."""
    packed, position = bytearray(), 0
    while position < len(values):
        run = 1
        while (run < 127 and position + run < len(values)
               and values[position + run] == values[position]):
            run += 1
        if run > 2:
            packed += bytes((128 + run, values[position]))
            position += run
            continue
        end = position
        while end < len(values) and end - position < 128 and not (
                end + 2 < len(values)
                and values[end] == values[end + 1] == values[end + 2]):
            end += 1
        packed += bytes((end - position, *values[position:end]))
        position = end
    return bytes(packed)


def sky():
    """An HDRI: blue sky, brown ground, a bright sun and a warm soft window."""
    width, height = HDRI_SIZE

    def radiance(x, y):
        around = x / width
        up = 0.5 - (y + 0.5) / height  # 0.5 zenith, -0.5 nadir
        if up >= 0:
            t = min(1.0, up * 3)
            colour = [0.9 - 0.65 * t, 0.95 - 0.55 * t, 1.0 - 0.2 * t]
        else:
            colour = [0.14, 0.11, 0.09]
        if (around - 0.3) ** 2 + (up - 0.22) ** 2 < 0.018 ** 2:
            colour = [60.0, 52.0, 40.0]
        if 0.62 < around < 0.74 and 0.02 < up < 0.18:
            colour = [4.0, 3.0, 2.0]
        return rgbe(*colour)

    data = [f"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y {height} +X {width}\n"
            .encode("ascii")]
    for y in range(height):
        row = [radiance(x, y) for x in range(width)]
        data.append(bytes((2, 2, width >> 8, width & 255)))
        data.extend(run_length([pixel[c] for pixel in row]) for c in range(4))
    return b"".join(data)


def textures():
    side = TEXTURE_SIDE

    def label(x, y):
        stripe = (x // 32 + y // 32) % 2
        if side // 3 < y < 2 * side // 3:
            return (225, 215, 190) if (x // 8) % 4 else (40, 40, 44)
        return (150, 30, 40) if stripe else (120, 20, 32)

    def rough(x, y):
        value = 60 + (x * 7 + y * 13) % 50
        return value, value, value

    def normal(x, y):
        slope_x = 0.35 * math.sin(2 * math.pi * x / 16)
        slope_y = 0.35 * math.sin(2 * math.pi * y / 16)
        length = math.sqrt(slope_x ** 2 + slope_y ** 2 + 1)
        return tuple(round((v / length * 0.5 + 0.5) * 255)
                     for v in (slope_x, slope_y, 1))

    return {"label.png": png(side, label), "rough.png": png(side, rough),
            "normal.png": png(side, normal)}


def vec(*values):
    return [round(float(value), 5) for value in values]


def item(ident, primitive, location=(0, 0, 0), **extra):
    return {"id": ident, "primitive": primitive, "location": vec(*location),
            **extra}


def material(ident, color, metallic=0.0, roughness=0.5, **extra):
    return {"id": ident, "base_color": list(color), "metallic": metallic,
            "roughness": roughness, **extra}


def light(ident, kind, energy, location=(0, 0, 0), rotation=(0, 0, 0), **extra):
    return {"id": ident, "type": kind, "energy": energy,
            "location": vec(*location), "rotation": vec(*rotation), **extra}


def scene(name, materials, objects, lights, camera, render, **extra):
    return {"schema_version": 1, "name": name, "materials": materials,
            "objects": objects, "lights": lights, "camera": camera,
            "render": render, **extra}


def camera(distance, height, lens=50, target=0.8):
    """A camera on the -Y axis looking at the point (0, 0, target)."""
    tilt = math.pi / 2 - math.atan2(height - target, distance)
    return {"location": vec(0, -distance, height), "rotation": vec(tilt, 0, 0),
            "lens_mm": lens}


def render(engine, width, height, samples):
    settings = {"engine": engine, "width": width, "height": height,
                "samples": samples}
    if engine == "cycles":
        settings.update(denoise=True, seed=1)
    return settings


def primitive():
    objects = [item("floor", "plane", size=14, material="floor")]
    shapes = ("cube", "uv_sphere", "ico_sphere", "cylinder", "cone", "torus")
    for index, shape in enumerate(shapes):
        objects.append(item(f"p{index}", shape, ((index - 2.5) * 1.5, 0, 0.6),
                            size=1.1, material="paint"))
    return scene(
        "bench-primitive",
        [material("floor", (0.2, 0.2, 0.22), roughness=0.8),
         material("paint", (0.1, 0.35, 0.7), roughness=0.4)],
        objects, [light("sun", "sun", 3, rotation=(0.7, 0.3, 0))],
        camera(13, 5), render("eevee", 960, 540, 32))


def mechanical():
    """Three meshed gears with spokes and bolts on a bolted base plate."""
    bevel = [{"type": "bevel", "width": 0.02, "segments": 2}]
    objects = [item("base", "cube", (0, 0, -0.15), size=1, material="plate",
                    scale=[8.0, 4.0, 0.3], modifiers=bevel)]
    gears = (("a", -2.2, 1.35, 20), ("b", 0.35, 1.0, 14), ("c", 2.35, 0.8, 11))
    for name, x, radius, teeth in gears:
        root = f"gear-{name}"
        objects.append(item(root, "empty", (x, 0, 0.35)))
        objects.append(item(
            f"{root}-disc", "cylinder", size=2 * radius, parent=root,
            scale=[1.0, 1.0, round(0.35 / (2 * radius), 5)],
            material="steel", modifiers=bevel))
        objects.append(item(f"{root}-rim", "torus", (0, 0, 0.2), parent=root,
                            size=1.5 * radius, smooth=True, material="brass"))
        objects.append(item(f"{root}-hub", "cylinder", (0, 0, 0.3),
                            parent=root, size=0.45, material="brass",
                            modifiers=bevel))
        for tooth in range(teeth):
            angle = 2 * math.pi * tooth / teeth
            objects.append(item(
                f"{root}-tooth{tooth}", "cube",
                ((radius + 0.1) * math.cos(angle),
                 (radius + 0.1) * math.sin(angle), 0),
                size=1, parent=root, rotation=vec(0, 0, angle),
                scale=[0.3, 0.2, 0.34], material="steel", modifiers=bevel))
        for bolt in range(6):
            angle = 2 * math.pi * bolt / 6
            objects.append(item(
                f"{root}-bolt{bolt}", "cylinder",
                (0.45 * radius * math.cos(angle),
                 0.45 * radius * math.sin(angle), 0.22),
                size=0.16, parent=root, material="dark", modifiers=bevel))
    return scene(
        "bench-mechanical",
        [material("plate", (0.08, 0.09, 0.1), 0.8, 0.55),
         material("steel", (0.55, 0.57, 0.6), 1.0, 0.3),
         material("brass", (0.9, 0.65, 0.25), 1.0, 0.25),
         material("dark", (0.03, 0.03, 0.035), 1.0, 0.45)],
        objects,
        [light("key", "area", 250, (-3, -3, 4), (0.75, -0.6, 0), size=3.0),
         light("rim", "area", 150, (3, 3, 3), (-0.8, 0.6, 0), size=2.0)],
        camera(11, 8, 55), render("cycles", 640, 360, 32))


def product():
    smooth = [{"type": "bevel", "width": 0.08, "segments": 4}]
    return scene(
        "bench-product",
        [material("backdrop", (0.55, 0.55, 0.58), roughness=0.9),
         material("stone", (0.05, 0.05, 0.06), roughness=0.35),
         material("label", (0.8, 0.8, 0.8), textures={
             "base_color": "textures/label.png",
             "roughness": "textures/rough.png",
             "normal": "textures/normal.png"}),
         material("cap", (1.0, 0.76, 0.33), 1.0, 0.2),
         material("glass", (0.7, 0.8, 0.85), 1.0, 0.08)],
        [item("floor", "plane", size=30, material="backdrop"),
         item("wall", "plane", (0, 5, 0), size=30, material="backdrop",
              rotation=vec(math.pi / 2, 0, 0)),
         item("plinth", "cylinder", (0, 0, 0.2), size=3,
              scale=[1.0, 1.0, 0.13333], material="stone", modifiers=smooth),
         item("body", "cylinder", (0, 0, 1.3), size=1.2,
              scale=[1.0, 1.0, 1.5], smooth=False, material="label",
              modifiers=smooth),
         item("neck", "cylinder", (0, 0, 2.35), size=0.5, material="cap",
              modifiers=smooth),
         item("lid", "uv_sphere", (0, 0, 2.7), size=0.45, smooth=True,
              material="cap"),
         item("orb", "uv_sphere", (1.05, -0.55, 0.75), size=0.7, smooth=True,
              material="glass"),
         item("ring", "torus", (-1.0, -0.6, 0.48), size=0.9, smooth=True,
              material="cap")],
        [light("key", "area", 180, (-3, -3, 4), (0.85, -0.65, 0), size=2.0),
         light("fill", "area", 60, (4, -2, 2.5), (1.15, 0.95, 0), size=3.0),
         light("back", "spot", 400, (1, 3, 5), (-0.65, 0.2, 0),
               spot_angle=1.0)],
        camera(11, 4.2, 65, target=1.45), render("cycles", 960, 540, 64))


def organic():
    def subdivided(levels):
        return [{"type": "subdivision", "levels": levels}]

    return scene(
        "bench-organic",
        [material("floor", (0.1, 0.09, 0.08), roughness=0.9),
         material("skin", (0.55, 0.3, 0.2), roughness=0.55),
         material("moss", (0.12, 0.3, 0.08), roughness=0.8)],
        [item("floor", "plane", size=14, material="floor"),
         item("head", "monkey", (0, 0, 1.3), size=2.6, smooth=True,
              material="skin", modifiers=subdivided(4)),
         item("left", "monkey", (-2.7, 0.8, 0.8), size=1.5, smooth=True,
              rotation=vec(0, 0, 0.6), material="moss",
              modifiers=subdivided(4)),
         item("right", "monkey", (2.7, 0.8, 0.8), size=1.5, smooth=True,
              rotation=vec(0, 0, -0.6), material="moss",
              modifiers=subdivided(4)),
         item("pebble", "ico_sphere", (1.3, -1.4, 0.35), size=0.7,
              smooth=True, material="skin", modifiers=subdivided(5))],
        [light("sun", "sun", 2.5, rotation=(0.75, -0.4, 0)),
         light("soft", "area", 120, (3, -2, 3), (0.85, 0.85, 0), size=2.5)],
        camera(10, 4, 55), render("cycles", 640, 360, 32))


def environment():
    objects = [item("floor", "plane", size=16, material="floor")]
    shapes = ("uv_sphere", "monkey", "torus", "cube", "cone")
    for index, shape in enumerate(shapes):
        objects.append(item(
            f"o{index}", shape, ((index - 2) * 1.7, 0, 0.75), size=1.3,
            smooth=shape in ("uv_sphere", "torus", "monkey"),
            material=("chrome", "paint")[index % 2]))
    lights = []
    colours = ((1.0, 0.4, 0.3), (0.3, 0.6, 1.0), (0.4, 1.0, 0.5),
               (1.0, 0.85, 0.4))
    for index in range(8):
        angle = 2 * math.pi * index / 8
        lights.append(light(
            f"lamp{index}", "point", 60,
            (4.5 * math.cos(angle), 3 * math.sin(angle), 2.2),
            color=list(colours[index % 4])))
    lights.append(light("sun", "sun", 1.5, rotation=(0.8, 0.5, 0)))
    return scene(
        "bench-environment",
        [material("floor", (0.25, 0.24, 0.22), roughness=0.5),
         material("chrome", (0.85, 0.86, 0.88), 1.0, 0.12),
         material("paint", (0.6, 0.08, 0.1), roughness=0.3)],
        objects, lights, camera(13, 4.5), render("eevee", 960, 540, 64),
        world={"hdri": "sky.hdr", "strength": 0.8, "rotation": 0.4})


SCENES = (primitive, mechanical, product, organic, environment)


def files():
    """Relative path -> bytes of everything this script writes."""
    result = {f"textures/{name}": data for name, data in textures().items()}
    result["sky.hdr"] = sky()
    for number, build in enumerate(SCENES, 1):
        text = json.dumps(build(), indent=1) + "\n"
        result[f"{number}-{build.__name__}.scene.json"] = text.encode("utf-8")
    return result


def main(argv):
    folder = Path(argv[0]) if argv else Path(__file__).resolve().parent
    for relative, data in files().items():
        target = folder / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        print(f"{len(data):>8}  {relative}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
