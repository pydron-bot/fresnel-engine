# After Bloodlathe

Two small steps for models made with [Bloodlathe](https://github.com/Sstobo/bloodlathe) (MIT), before they go into a page. They need Python 3 with `numpy`, `Pillow` and `scipy`.

- `python3 top.py MODEL.glb OUT.glb [2048] [0.215]` paints what no drawing shows: shoulders, sleeves and crown from above. It takes the detail from the side that was drawn. The last number is where the sleeve begins, in metres from the middle.
- `python3 pack.py MODEL.glb OUT.glb COLOUR OTHER Move,Move [eyes]` makes it small enough for a phone's download: pictures as WebP at the two sizes, only the moves named, and with `eyes` an animal's eyes turned forward. A model of 6 MB comes out at about 2.4 MB.
