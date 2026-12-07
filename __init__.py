import json
from math import floor


DEFAULT_SETTINGS = '{"size":1024,"ratio":1,"scale":1,"multiple":16,"long_side":1024}'
MAX_SIDES = (512, 1024, 2048)
PIXEL_UNITS = (6, 8, 16, 32, 64)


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

    if type(size) is not int or size not in MAX_SIDES:
        raise ValueError("Maximum side must be 512, 1024, or 2048 pixels.")
    if type(multiple) is not int or multiple not in PIXEL_UNITS:
        raise ValueError("Pixel unit must be 6, 8, 16, 32, or 64.")
    if type(ratio) not in (float, int) or not 1 / 16 <= ratio <= 16:
        raise ValueError("Aspect ratio must be between 1:16 and 16:1.")
    if type(scale) not in (float, int) or not 0.25 <= scale <= 4:
        raise ValueError("Scale must be between 0.25 and 4.")
    if type(long_side) not in (float, int) or not 0 < long_side < float("inf"):
        raise ValueError("Base side must be a positive number.")

    def align(length):
        return max(1, floor(length / multiple + 0.5)) * multiple

    limit = size - size % multiple
    base = min(limit, max(1 if precise else multiple, long_side))
    short_side = base * min(ratio, 1 / ratio)
    # Round direct output edits after scaling. Existing workflows keep their base alignment.
    if not precise:
        base, short_side = align(base), align(short_side)
    long_side, short_side = align(base * scale), align(short_side * scale)
    return (long_side, short_side) if ratio >= 1 else (short_side, long_side)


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
    DESCRIPTION = "Drag the frame or edit Width and Height. Pixel Unit aligns both outputs, and Multiplier scales the base size."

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
