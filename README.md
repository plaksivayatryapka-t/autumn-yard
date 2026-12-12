# Autumn Yard

A small cozy three.js game: you are a tabby-and-white cat in a golden-autumn courtyard,
helping a hedgehog get its nest ready for winter. The yard is modelled on reference
photos and videos of a real courtyard (not included in this repository).

**Play in the browser:** https://plaksivayatryapka-t.github.io/autumn-yard/
(works on laptops and Android phones; every push to `main` redeploys it).

## Run

```bash
npm install
npm run dev        # http://localhost:5173 (play.sh uses port 5199)
npm run build      # static build in dist/ (open with `npm run preview`)
```

### Use the NVIDIA GPU

On Linux laptops browsers default to the integrated Intel GPU, which runs this game about
15x slower (measured: RTX 4060 ~165 fps on High, Intel UHD ~50 fps on Low, 3.6 fps on High).
`./play.sh` starts the dev server and opens the game in Chrome/Chromium with NVIDIA PRIME
offload and the Vulkan ANGLE backend. The bottom-right corner shows which GPU is in use.

Graphics quality (High / Medium / Low) is picked from the GPU, steps down automatically if
the frame rate stays low, and can be cycled with **Q**. Force one with `?q=low|medium|high`.

## Controls

On phones and tablets: left thumb is a joystick (push to the edge to run), drag on the
right to look, pinch to zoom, buttons for jump / sniff / meow, and tap the prompt to pick
up or interact. Tap the fps label in the corner to change graphics quality.

Walk straight into a tree and keep going to climb. Release the keys or joystick to
cling, reverse to climb down, move sideways to circle the trunk, or jump to leap off.


| Key | Action |
| --- | --- |
| W A S D / arrows | walk (camera-relative), keep moving into a tree to climb |
| Shift | run (kicks up leaves) |
| Space | jump: benches, fences, sandbox, carousel, sidecar |
| E | pick up / drop / talk / nap |
| F | sniff: sparkle trail to the next thing you need |
| M | meow |
| Mouse / wheel | look / zoom (click to capture the mouse) |
| H / N | hide help / mute |
| Q | graphics quality |

## Story

1. Sniff noses with the hedgehog under the lilac (front garden between the two entrances).
2. Bring 8 big maple leaves to its nest; one rides on the head of the kitten following you. Stop and use the interaction prompt to take it.
3. Bring 3 apples.
4. The hedgehog burrows in for winter; find the warm bench and curl up for a nap.

## Layout (metres, x = east, z = south)

- West: cream silicate-brick 5-storey block, entrances facing east at z = -14 and z = 2,
  front gardens with paths, benches, blue/white fences, lilacs, daylilies, hostas.
- Lane in front of it, green zig-zag fence, then the central strip with birches and a maple.
- Playground (sandbox with mushroom, seesaw, carousel, swing) in front of the
  red-brick 5-storey block on the east; motorcycle with sidecar on its walkway.
- Long building closes the north side; lawn with birches to the south.

## Code map

- `src/world.js`: the whole yard layout and gameplay anchor points
- `src/props.js`: buildings, entrances, benches, fences, playground, motorcycle
- `src/vegetation.js`: birches, maple, lilacs, daylilies, hostas, grass (instanced, wind)
- `src/leaves.js`: fallen and falling leaves, collectible maple leaves and apples, nest
- `src/cat.js`: loads the Blender cat; coat shader, fur shells, procedural bone animation
- `src/hedgehog.js`, `src/game.js`: hedgehog, kitten, quest flow, UI
- `src/player.js`: controller, collisions, follow camera
- `src/audio.js`: procedural sound (wind, birds, crunch, meow, purr)
- `src/post.js`: half-res ambient occlusion (GTAO) + golden-hour colour grade; foliage sits on a layer AO skips
- `src/quality.js`: GPU detection, quality presets, automatic step-down

## Blender models (`tools/`)

The cat, bench and motorcycle are built by scripts, so they can be tweaked and rebuilt:

```bash
# the cat: download walkingcat.stl from https://www.printables.com/model/1453027-walking-cat first
blender -b --python tools/make_cat_sculpt.py -- walkingcat.stl public/models/cat.glb   # skinned cat + cat.json
blender -b --python tools/make_cat.py -- public/models/cat.glb     # older fully procedural cat (no download needed)
blender -b --python tools/make_props.py -- public/models            # bench.glb, moto.glb
blender -b --python tools/preview_glb.py -- public/models/cat.glb ../raw/artifacts/cat 1.3   # quick workbench renders
```

- Cat: the "Walking Cat" sculpt by Lali3d, made symmetric and straight-legged (its front-left and
  hind-right legs are mirrored to the other side), with a new bendable tail and carved eye sockets,
  decimated and given a 29-bone rig with automatic weights. Coat pattern, eyes, fur shells and all
  animation (walk/run gait, sit, nap, look-at, tail) are procedural in `src/cat.js`.
  `tools/make_cat.py` is the older cat built entirely from primitives.
- Props export named placeholder materials that the game swaps for its own (`propMaterial` in `src/props.js`).

## Credits and licences

- Cat model (`public/models/cat.glb`): based on
  [Walking Cat](https://www.printables.com/model/1453027-walking-cat) by Lali3d, licensed
  [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Changed: mirrored into a symmetric
  standing pose, tail replaced, eye sockets carved, decimated, rigged. The modified model is shared under
  the same licence, so it may not be used commercially.
- Textures and the HDRI sky are CC0 from Poly Haven (`public/tex`, `public/hdri`).
