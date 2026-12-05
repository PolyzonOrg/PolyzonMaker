# CAD programs

JavaScript, run in a sandbox. mm, X right, Y back, Z up, the front is at -Y. A new shape stands on Z = 0, centred on X and Y. Shapes never change: every call gives a new one.

End with `return { body, wheels, door }`: names are the parts. Lists and nested objects work. `part('name', shape)` names one on the way. Failing parts do not sink the others if given as functions: `return { door: () => makeDoor() }`.

## Shapes
box(w, d, h, radius)   cyl(r, h)   cone(r1, r2, h)   ball(r)   torus(R, r)   pipe(r, wall, h)
soft(w, d, h, n)   pillow: n 2 ellipsoid, 4 cushion, 8 nearly a box
lathe([[r, z], …], smooth)   turned around Z
poly([[x, y], …], h, radius)   outline in top view raised h
profile('x'|'y'|'z', [[a, b], …], depth, radius)   outline seen along an axis, centred across it: 'x' takes [y, z], 'y' [x, z]. A side view of a car, a bracket; profile.keep(other view) carves a shape from two views; as a region of .patch it draws windows of any shape.
sweep([[x, y], …], [[x, y, z], …], smooth)   an outline along a path
loft('x'|'y'|'z', [[at, w, h, n, u, v], …])   smooth body through sections along an axis: w across, h the other way; n 2 ellipse, 4–6 rounded box; u, v move the section. Hulls, fuselages, cars, bottles.
hull(a, b, …)   bar([[x, y, z], …], r)   round bar smooth through points   rod(a, b, r)   straight
text('ABC', size, depth)
model('Title')   a model of the library
use('Title', { width: 900 })   another kept program or example as one shape, its colours kept; values set its params. Scenes are made of these. No await inside a used program.

## Ready parts
wing(span, root, tip, { sweep, rise, twist, thick })   root at origin, out along +X, leading edge at -Y
rotor(blades, r, chord, { hub, pitch, twist, tip })   wheel(r, width, { axis, spokes, tyre })
track([[y, z, r], …], width, { belt, lugs })   a caterpillar around wheels seen from the side, centred on X = 0
gear(teeth, module, h, bore)   spring(r, wire, coils, h)

## Place
.at(x, y, z)   the middle of the underside goes here; also takes a point
.mid(x, y, z)   the middle goes here
.move(x, y, z)  .x(d)  .y(d)  .z(d)
.on(b, side, u, v, sink)   stands on that side of b with its underside down, turned to face out, u right and v up from the middle of the side as seen from outside. Lands on the real surface of b, curved too. side: top bottom front back left right.
.to(b, side, u, v, sink)   the same without turning
  .on turns the part as if its underside were glued to the side: make anything flat that goes on a side lying flat, thin along Z. A face screen: box(48, 28, 2).on(head, 'front'); box(48, 2, 28) would stick out like a tray. A curve drawn in X and Y (a smile, a stripe) comes out on the side the same way, Y going up.
  u, v count from the middle of that side of the bounding box: on a car with a cabin the front's middle is at the cabin's height, so a grille or a lamp needs v below 0. When a point is easier, use .mid(x, y, z).
.rot(x, y, z)   about its own middle   .turn(deg, axis, pivot)
.scale(k | [x, y, z])   .fit({ z: 80 })   .flip('x')

## Moving parts
.turns(deg | [from, to], axis, pivot)   it turns about an axis through pivot, right hand: a lid hinged at its back edge opens with lid.turns(-110, 'x', lid.p(0, 1, -1))
.slides(x, y, z)   it slides this far: a drawer, drawer.slides(0, -80, 0)
Its travel starts where it stands; placing it afterwards takes the motion along. The answer says what it hits: `motion lid turns 0..-110° about x: clear`.

## Copies
.both('x', at)   this and its mirror; chain .both('x').both('y') for four
.row(n, dx, dy, dz)   .grid(nx, ny, dx, dy)   .ring(n, R, axis)   centred on where it stands
.around(n, axis, pivot)   n copies turned around an axis through pivot (the origin): fins, spokes
group(a, b, …)   moves as one and keeps colours

## Shape it
.add(a, b)   one body   .cut(a, b)   .keep(a)
.hole(d, [[x, y], …], depth, side)   through unless depth; points from the middle of side   .corners(inset, side) gives four points
.round(r, which)   .bevel(s, which)   which: 'top' 'bottom' 'z'; all edges without it. Round before cutting with a smooth body: smooth bodies (loft, soft, hull, bar) have no edges.
.shell(wall, side)   hollow, open at side
.patch(region, lift, color)   a coloured skin on a curved body inside region: windows, stripes
.color(name | '#rrggbb')   black white gray dark red orange yellow green blue navy purple pink brown wood cream steel brass copper rubber glass

## Read
.w .d .h   sizes   .left .right .front .back .bottom .top   coordinates
.p(x, y, z)   a point of the bounding box by fractions, -1 to 1: p(0, 0, 1) is the middle of the top
.corners(inset, side)

## Finished models
A model of the library is a mesh with no program behind it; read what it is made of, then fit it.
.flats(n)   its biggest flat faces: { n, at, size, area, side }   .holes()   round holes, widest first: { d, axis, at, length, ends, open }   .pegs()   pins, shafts, bosses, the same
.mate(b, mine, theirs, { gap, spin, u, v, slide })   moves this one so that its face meets b's: two flats face to face (a side name is that side of the box), or a peg or hole on one axis with another
.bore(hole, d)   the hole made d across, wider or narrower   .plug(hole)   filled
.trim('z', from, to)   only what lies between   .stretch('x', at, by)   longer (shorter when by < 0) across the plane at: the section there fills the gap, holes keep their size
.pieces()   the pieces that do not touch, biggest first   .biggest()   loose bits and crumbs gone
.cut .add .keep .hole .on .scale work on meshes as on solids; after .stretch .pieces .biggest even a solid is a mesh.
Joining two or three models: maker_cad_status with part lists each one's flats, holes and pegs; fit each (bore, trim, add a boss or a tab), then mate them; the answer's contacts line shows whether they meet. On FDM, parts printed apart: a peg slides in a hole 0.3–0.4 mm wider across, presses into one 0.1–0.15 mm wider; a screw wants a hole 0.2–0.3 mm over its size. Parts printed together in place need 0.3–0.5 mm of air all round, or they fuse (the contacts note says so).

```js
const base = model('Bracket'), motor = model('Motor')
const shaft = motor.pegs()[0], seat = base.holes()[0]
return { base: base.bore(seat, shaft.d + 0.4), motor: motor.mate(base, shaft, seat, { slide: 5 }) }
```

## Other
param('width', 120, 40, 300, 5)   a number the window shows as a slider; set it by name
sdf.sphere, sdf.box, sdf.capsule, sdf.tube, sdf.union(k, …), sdf.cut(k, …), sdf.mesh(shape, detail)   sculpting with blends
draw, sketchCircle and the rest of replicad work; their shapes go into everything above.
place('part', x, y, z, rx, ry, rz)  paint('part', color)  drop('part')   the window writes these at the top

Build, read the warnings, look with maker_cad_view, change a few words with maker_cad_set edits.
The answer says how parts meet: `contacts lid–box touch, door–body gap 0.2 mm, pin–hole overlap 12 mm³`. Parts that come apart or move are separate parts; a moving one needs a 0.3–0.5 mm gap, or a print fuses it.
It says how the model prints standing as built: `print: on the bed 412 mm², needs supports under 18 % of the surface, 90 % less with +z down: turn(180, 'x')`. A 45° slope or a chamfer under an overhang prints without supports, a span under 5 mm bridges, walls under 0.8 mm print badly; maker_cad_view with print shows where.
