import json
from math import floor, sqrt


DEFAULT_SETTINGS = '{"size":1024,"ratio":1,"scale":1,"multiple":16,"long_side":1024}'
PIXEL_BUDGET_SIDES = (512, 1024, 1536, 2048)
CANVAS_SIDE = 2048
PIXEL_UNITS = (8, 16, 32, 64)


def _align(length, unit):
    return max(1, floor(length / unit + 0.5)) * unit


def _align_within_budget(width, height, unit, pixels, max_side):
    pixels = floor(pixels + 1e-8)
    limit = min(floor(max_side / unit), pixels // (unit * unit)) * unit
    w = min(limit, _align(width, unit))
    h = min(limit, _align(height, unit))
    if w * h <= pixels:
        return w, h
    if width == height:
        side = floor(sqrt(pixels) / unit) * unit
        return side, side
    # Nearest rounding can push the area over budget. Keep the closer of the two legal pairs.
    narrower = (pixels // (h * unit)) * unit
    shorter = (pixels // (w * unit)) * unit
    if (narrower - width) ** 2 + (h - height) ** 2 <= (w - width) ** 2 + (shorter - height) ** 2:
        return narrower, h
    return w, shorter


def _dimensions(settings):
    try:
        values = json.loads(settings)
        size = values["size"]
        ratio = values["ratio"]
        scale = values["scale"]
        multiple = values["multiple"]
        long_side = values.get("long_side", size)
        precise = values.get("precise") is True
    except (TypeError, ValueError, KeyError) as exc:
        raise ValueError("Invalid canvas size settings.") from exc

    if type(size) is not int or size not in PIXEL_BUDGET_SIDES:
        raise ValueError("Max Pixels must be 512², 1024², 1536², or 2048².")
    if type(multiple) is int and multiple == 6:
        multiple = 8
    if type(multiple) is not int or multiple not in PIXEL_UNITS:
        raise ValueError("Pixel unit must be 8, 16, 32, or 64.")
    if type(ratio) not in (float, int) or not 1 / 16 <= ratio <= 16:
        raise ValueError("Aspect ratio must be between 1:16 and 16:1.")
    if type(scale) not in (float, int) or not 0.25 <= scale <= 4:
        raise ValueError("Scale must be between 0.25 and 4.")
    if type(long_side) not in (float, int) or not 0 < long_side < float("inf"):
        raise ValueError("Base side must be a positive number.")

    pixels = size * size
    limit = min(CANVAS_SIDE, size * sqrt(max(ratio, 1 / ratio)))
    base = min(limit, max(1 if precise else multiple, long_side))
    short_side = base * min(ratio, 1 / ratio)
    width, height = (base, short_side) if ratio >= 1 else (short_side, base)
    # Round direct output edits after scaling. Existing workflows keep their base alignment.
    if not precise:
        width, height = _align_within_budget(width, height, multiple, pixels, CANVAS_SIDE)
    scale = min(scale, CANVAS_SIDE / max(width, height))
    width, height = width * scale, height * scale
    if size == CANVAS_SIDE:
        return _align(width, multiple), _align(height, multiple)
    return _align_within_budget(width, height, multiple, pixels * scale * scale, CANVAS_SIDE * min(scale, 1))


class CanvasSizeAdjuster:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "settings": ("CANVAS_SIZE_SETTINGS", {"default": DEFAULT_SETTINGS, "socketless": True}),
            },
        }

    RETURN_TYPES = ("INT", "INT")
    RETURN_NAMES = ("Width", "Height")
    FUNCTION = "get_size"
    CATEGORY = "utils"
    SEARCH_ALIASES = ["canvas size", "aspect ratio", "resolution", "width height", "画布尺寸调整工具", "分辨率", "宽高"]
    DESCRIPTION = "Max Pixels caps the base area. Multiplier scales the output within 2048 × 2048."

    @classmethod
    def VALIDATE_INPUTS(cls, settings):
        try:
            _dimensions(settings)
        except ValueError as exc:
            return str(exc)
        return True

    def get_size(self, settings):
        return _dimensions(settings)


NODE_CLASS_MAPPINGS = {"CanvasSizeAdjuster": CanvasSizeAdjuster}
NODE_DISPLAY_NAME_MAPPINGS = {"CanvasSizeAdjuster": "Canvas Size Adjuster"}
WEB_DIRECTORY = "./web"
