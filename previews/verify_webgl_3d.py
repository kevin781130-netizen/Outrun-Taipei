import sys, os
from PIL import Image

png_path = r"C:\Users\Frankie\Outrun-Taipei-wt-vertical-slice-5d\previews\verify_webgl_3d.png"
if not os.path.exists(png_path):
    print("FAIL: screenshot not found:", png_path)
    sys.exit(1)

size = os.path.getsize(png_path)
print("File exists: YES")
print("File size bytes:", size)
if size <= 20 * 1024:
    print("FAIL: size <= 20KB")
    sys.exit(1)
print("Size > 20KB: YES")

img = Image.open(png_path).convert("RGB")
w, h = img.size
print("Dimensions:", w, "x", h)
pixels = list(img.getdata())
total = len(pixels)

non_black = sum(1 for r, g, b in pixels if r > 30 or g > 30 or b > 30)
non_black_ratio = non_black / total

mean_lum = sum(0.299 * r + 0.587 * g + 0.114 * b for r, g, b in pixels) / total
mean_r = sum(r for r, g, b in pixels) / total
mean_g = sum(g for r, g, b in pixels) / total
mean_b = sum(b for r, g, b in pixels) / total

print("Mean RGB: (%.1f, %.1f, %.1f)" % (mean_r, mean_g, mean_b))
print("Mean luminance: %.1f" % mean_lum)
print("Non-black pixel ratio: %.4f (%.1f%%)" % (non_black_ratio, non_black_ratio * 100))

if mean_lum < 5:
    print("FAIL: mean luminance too low (near black)")
    sys.exit(1)
if non_black_ratio < 0.01:
    print("FAIL: non-black ratio too low (near black)")
    sys.exit(1)

print("VERDICT: NON-BLACK SCREEN VERIFIED")
sys.exit(0)
