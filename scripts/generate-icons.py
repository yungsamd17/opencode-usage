#!/usr/bin/env python3
"""Regenerate the PNG icons from the same shapes as icons/icon.svg.
Requires Pillow: pip install Pillow
"""
from PIL import Image, ImageDraw

BG = (32, 29, 29)
FG = (253, 252, 252)


def draw(size, pad_ratio=0.0):
    img = Image.new("RGB", (size, size), BG)
    d = ImageDraw.Draw(img)
    s = size / 512
    pad = size * pad_ratio
    inner = size - 2 * pad

    def x(v):
        return pad + v / 512 * inner

    def y(v):
        return pad + v / 512 * inner

    w = max(2, round(44 * s * (inner / size)))
    d.line([(x(150), y(176)), (x(246), y(256)), (x(150), y(336))], fill=FG, width=w)
    d.rectangle([x(282), y(322), x(386), y(362)], fill=FG)
    return img


if __name__ == "__main__":
    draw(192).save("icons/icon-192.png")
    draw(512).save("icons/icon-512.png")
    draw(512, pad_ratio=0.12).save("icons/icon-maskable-512.png")
    draw(180).save("icons/apple-touch-icon.png")
    draw(32).save("icons/favicon-32.png")
    print("icons written")
