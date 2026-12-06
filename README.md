# Purple bottle test

Concept prototype: point a phone camera at a Smirnoff bottle or ready-to-drink pack and it turns purple with a rippling fill.

- Detection runs on the device with [Mirage](https://huggingface.co/Cactus-Compute/mirage) from Cactus Compute (22 MB, Apache 2.0), via the Cactus WebAssembly runtime. No images leave the phone.
- `match.js` decides which detected objects are Smirnoff products (fuzzy match on the label text) and which format they are. Add formats to the `FORMATS` list.
- `index.html` draws the camera view and the purple effect.

Live camera needs HTTPS (GitHub Pages is fine). The first visit downloads about 22 MB.

Not affiliated with or approved by Diageo. Mirage and the Cactus runtime: Apache License 2.0, see LICENSE.txt.

## 3D AR version (`ar/`)

Tracks the front label of a Greenall's Original London Dry Gin bottle with [MindAR](https://github.com/hiukim/mind-ar-js) (MIT) image tracking and draws a three.js 3D bottle over it that fills with rippling purple. The bottle shape was traced from a straight-on product photo; `greenalls.mind` is the compiled label target (from `label-target.jpg`). Greenall's is a stand-in for testing only.
