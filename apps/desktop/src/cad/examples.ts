// Programs a person can open and change. They also show an agent how the language reads.

export interface Example {
	id: string;
	label: { en: string; ru: string };
	code: string;
}

export const EXAMPLES: Example[] = [
	{
		id: 'tv',
		label: { en: 'Television', ru: 'Телевизор' },
		code: `const w = param('width', 1230, 600, 2000)
const panel = box(w, 40, w * .58, 6).color('black').at(0, 0, 90)
const screen = box(w - 16, w * .58 - 16, 1).on(panel, 'front').color('glass')
const neck = box(260, 60, 90).to(panel, 'bottom', 0, 0, 2).color('dark')
const foot = box(520, 260, 12, 4).at(0, 0, 0).color('dark')
return { panel, screen, neck, foot }
`
	},
	{
		id: 'robot',
		label: { en: 'Robot', ru: 'Робот' },
		code: `const body = soft(54, 40, 56, 5).z(30).color('#e9e6df')
const chest = box(30, 22, 2, 3).on(body, 'front', 0, 4, 1).color('dark')
const light = ball(2.6).on(chest, 'front', 0, 4, 1.2).row(3, 8, 0, 0).color('green')
const dial = cyl(4, 2).on(chest, 'front', 0, -5, 0.6).color('orange')
const neck = cyl(8, 8).on(body).color('steel')
const head = soft(70, 54, 50, 6).on(neck, 'top', 0, 0, 2).color('#e9e6df')
const face = box(52, 32, 2, 7).on(head, 'front', 0, 0, 1.2).color('dark')
const eye = soft(11, 15, 2, 3).on(face, 'front', -12, 4, 1).both('x').color('#4fd1ff')
const smile = bar([[-9, 0, 0], [-5, -3, 0], [0, -4, 0], [5, -3, 0], [9, 0, 0]], 1.1).on(face, 'front', 0, -7, 0.9).color('#4fd1ff')
const ear = cyl(8, 6).rot(0, 90, 0).to(head, 'right', 0, 2).both('x').color('orange')
const antenna = rod([0, 0, 0], [0, 0, 16], 1.1).on(head).color('steel')
const tip = ball(3.6).mid(antenna.p(0, 0, 1)).color('red')
const shoulder = ball(8.5).mid(body.p(1, 0, 0.6)).x(3).both('x').color('orange')
const arm = bar([[33, 0, 72], [42, -6, 58], [43, -14, 44]], 4.8).both('x').color('steel')
const hand = soft(15, 13, 15, 3).mid(43, -16, 38).both('x').color('orange')
const hip = box(40, 30, 8, 3).at(0, 0, 25).color('steel')
const leg = bar([[-12, 0, 27], [-13, 0, 16], [-12, 0, 8]], 5.6).both('x').color('steel')
const foot = soft(24, 34, 10, 3).at(-12, -3, 0).both('x').color('orange')
return { body, chest, light, dial, neck, head, face, eye, smile, ear, antenna, tip, shoulder, arm, hand, hip, leg, foot }
`
	},
	{
		id: 'cat',
		label: { en: 'Cat', ru: 'Кошка' },
		code: `const s = sdf
const ear = (x) => s.capsule([x * 10, -3, 70], [x * 14, -2, 84], [6, 1.2])
const shape = s.union(5,
  s.ellipsoid([21, 19, 25], [0, 5, 25]),
  s.sphere(14, [0, -8, 28]),
  s.sphere(17, [0, -5, 58]),
  s.ellipsoid([11, 8, 7], [-8, -14, 53]), s.ellipsoid([11, 8, 7], [8, -14, 53]),
  s.ellipsoid([7, 5, 4.5], [0, -20, 54]),
  ear(-1), ear(1),
  s.capsule([-8, -14, 4], [-8, -11, 30], [5, 4]), s.capsule([8, -14, 4], [8, -11, 30], [5, 4]),
  s.ellipsoid([6, 8, 4], [-8, -18, 3]), s.ellipsoid([6, 8, 4], [8, -18, 3]),
  s.ellipsoid([11, 15, 11], [-15, 8, 11]), s.ellipsoid([11, 15, 11], [15, 8, 11]),
  s.tube([[13, 22, 5, 4.2], [25, 12, 4, 3.6], [27, -5, 4, 3], [20, -17, 5, 2.4]], 2))
const cat = sdf.mesh(shape, 1).color('#d9a066')
const eye = ball(3.4).mid(-7, -19.5, 63).both('x').color('dark')
const nose = soft(5, 3, 3.4, 3).mid(0, -25, 57).color('pink')
const collar = torus(12.5, 1.8).mid(0, -4, 44).color('red')
const bell = ball(3.4).mid(0, -18, 41).color('brass')
return { cat, eye, nose, collar, bell }
`
	},
	{
		id: 'tower',
		label: { en: 'Tower', ru: 'Дом' },
		code: `const floors = 9, H = 9, W = 120, D = 76, base = 12
const top = base + floors * H
const podium = box(160, 104, base, 1).color('#cfc9bf')
const shopGlass = box(150, 1, 8).at(0, -52, 2).color('glass')
const shopFrame = box(1.2, 1.6, 9).at(-75, -52.2, 1.5).row(11, 15, 0, 0).x(75).color('dark')
const canopy = box(156, 8, 0.8).at(0, -56, 10).color('dark')
const core = box(W, D, floors * H).z(base).color('#ecebe7')
const slab = box(W + 3, D + 3, 1.2).z(base + floors * H / 2).row(floors + 1, 0, 0, H).color('#bdb8ae')
const win = box(7.5, 0.8, 6).at(-49.5, -D / 2 - 0.2, base + 1.6 + floors * H / 2 - H / 2).row(10, 11, 0, 0).x(49.5).row(floors, 0, 0, H).color('glass')
const winFront = win.both('y')
const winSide = box(0.8, 7.5, 6).at(-W / 2 - 0.2, -30, base + 1.6 + floors * H / 2 - H / 2).row(6, 0, 12, 0).y(30).row(floors, 0, 0, H).both('x').color('glass')
const fin = box(1.2, 2.4, floors * H).at(-55, -D / 2 - 1.2, base).row(11, 11, 0, 0).x(55).color('#8a8f96')
const balcony = box(18, 7, 1).at(-44, -D / 2 - 3.5, base + H).row(4, 29.3, 0, 0).x(44).row(floors - 1, 0, 0, H).z((floors - 2) * H / 2).color('#bdb8ae')
const rail = box(18, 0.4, 4).at(-44, -D / 2 - 6.8, base + H + 1).row(4, 29.3, 0, 0).x(44).row(floors - 1, 0, 0, H).z((floors - 2) * H / 2).color('glass')
const parapet = box(W + 3, D + 3, 3).cut(box(W - 1, D - 1, 4).z(-0.5)).z(top + 0.6).color('#bdb8ae')
const plant = box(16, 12, 6, 0.6).at(-30, 12, top).row(3, 26, 0, 0).x(26).color('steel')
const fan = cyl(4, 1.2).at(-30, 12, top + 6).row(3, 26, 0, 0).x(26).color('dark')
const stair = box(22, 18, 8).at(36, -20, top).color('#ecebe7')
const mast = rod([36, -20, top + 8], [36, -20, top + 30], 0.6).color('steel')
const sign = text('POLYZON', 7, 1.4).rot(90, 0, 0).at(0, -57, 10.8).color('orange')
return { podium, shopGlass, shopFrame, canopy, core, slab, winFront, winSide, fin, balcony, rail, parapet, plant, fan, stair, mast, sign }
`
	},
	{
		id: 'phone',
		label: { en: 'Phone', ru: 'Телефон' },
		code: `const body = box(72, 8, 150, 3).color('navy')
const glass = box(69, 147, .6, .3).on(body, 'front').color('glass')
const hole = cyl(2, .3).on(glass, 'front', 0, 66).color('black')
const power = box(1, 18, 1).on(body, 'right', 0, 40).color('steel')
const volume = box(1, 30, 1).on(body, 'left', 0, 40).color('steel')
const bump = box(30, 30, 1.6, 6).on(body, 'back', 16, 54).color('navy')
const lens = cyl(6, 1).on(bump, 'back', 6, 6).color('glass')
const lenses = group(lens, lens.z(-13), lens.x(-12.5).z(-6))
return { body, glass, hole, power, volume, bump, lenses }
`
	},
	{
		id: 'laptop',
		label: { en: 'Laptop', ru: 'Ноутбук' },
		code: `const base = box(320, 220, 14, 5).color('gray')
const lid = box(320, 8, 214, 4).rot(-14, 0, 0).on(base, 'top', 0, 108, 3).color('gray')
const screen = box(296, 186, .6, .3).on(lid, 'front', 0, 0).rot(-14, 0, 0).color('glass')
const key = box(16, 16, 1.4, 2).color('dark')
const keys = key.grid(13, 5, 21, 21).on(base, 'top', 0, 26, .4)
const pad = box(90, 64, .6, 3).on(base, 'top', 0, -70).color('dark')
return { base, lid, screen, keys, pad }
`
	},
	{
		id: 'bed',
		label: { en: 'Bed', ru: 'Кровать' },
		code: `const legs = cyl(25, 120).grid(2, 2, 1500, 1900).color('wood')
const frame = box(1640, 2040, 120, 12).at(0, 0, 120).color('wood')
const mattress = soft(1600, 2000, 220, 8).on(frame, 'top', 0, 0, 40).color('white')
const head = box(1640, 60, 800, 20).at(0, 1040, 120).color('wood')
const pillow = soft(700, 460, 150, 4).on(mattress, 'top', 0, 700, 20).color('cream')
const pillows = pillow.row(2, 800)
const blanket = soft(1660, 1200, 90, 6).on(mattress, 'top', 0, -300, 20).color('blue')
return { legs, frame, mattress, head, pillows, blanket }
`
	},
	{
		id: 'sofa',
		label: { en: 'Sofa', ru: 'Диван' },
		code: `const seats = 3, seat = 620
const width = seats * seat
const feet = cyl(20, 100).grid(2, 2, width + 160, 760).color('black')
const base = box(width + 300, 880, 220, 30).at(0, 0, 100).color('gray')
const arm = soft(170, 880, 460, 6).at(width / 2 + 90, 0, 100).both().color('gray')
const back = soft(width, 200, 560, 6).at(0, 360, 200).color('gray')
const cushion = soft(seat - 10, 720, 180, 7).on(base, 'top', -seat, -40, 40).color('dark')
const sit = cushion.row(seats, seat).x(seat)
const rest = soft(seat - 10, 180, 420, 5).rot(-12, 0, 0).on(sit, 'top', -seat, 290, 30).row(seats, seat).x(seat).color('dark')
return { feet, base, arm, back, sit, rest }
`
	},
	{
		id: 'chair',
		label: { en: 'Chair', ru: 'Стул' },
		code: `const seat = soft(460, 440, 70, 5).at(0, 0, 420).color('wood')
const leg = cone(22, 16, 430).rot(4, 4, 0).at(190, 170, 0).color('wood')
const legs = group(leg, leg.flip('y').y(-340)).both()
const back = box(420, 28, 320, 14).rot(-8, 0, 0).on(seat, 'top', 0, 200, 16).color('wood').cut(box(300, 60, 120, 20).mid(0, 225, 700))
return { seat, legs, back }
`
	},
	{
		id: 'lamp',
		label: { en: 'Lamp', ru: 'Лампа' },
		code: `const foot = lathe([[0, 0], [86, 0], [90, 4], [90, 12], [84, 18], [20, 22], [14, 30], [0, 30]]).color('dark')
const button = cyl(9, 5).round(1.5, 'top').on(foot, 'top', 0, -56, 7).color('brass')
const stem = cyl(6, 262).at(0, 0, 26).color('brass')
const arm = rod([0, 0, 290], [0, -146, 372], 5).color('brass')
const joint = cyl(13, 24).round(2).rot(0, 90, 0)
const joints = group(joint.mid(0, 0, 290), joint.mid(0, -146, 372)).color('dark')
const knobs = cyl(9, 8).rot(0, 90, 0).cut(cyl(1.2, 12).rot(0, 90, 0).mid(0, 9, 0).around(10, 'x', [0, 0, 0])).mid(16, 0, 290).color('brass')
// the shade opens downwards, over the bulb
const shade = lathe([[0, 88], [20, 88], [24, 82], [28, 62], [86, 0], [83.5, 0], [25.5, 60], [21, 80], [0, 84]]).at(0, -146, 272).color('white')
const vents = cyl(2.5, 80).rot(0, 90, 0).mid(0, 0, 73)
const top = shade.cut(vents.row(1).at(0, -146, 343), vents.rot(0, 0, 90).at(0, -146, 343))
const socket = cyl(13, 28).at(0, -146, 328).color('dark')
const bulb = lathe([[0, 0], [15, 4], [22, 15], [22, 24], [13, 42], [11, 50], [0, 50]], true).at(0, -146, 280).color('yellow')
return { foot, button, stem, arm, joints, knobs, shade: top, socket, bulb }
`
	},
	{
		id: 'teapot',
		label: { en: 'Teapot', ru: 'Чайник' },
		code: `const pot = lathe([[0, 0], [48, 0], [74, 26], [82, 58], [70, 92], [44, 108], [30, 112], [0, 112]], true).color('cream')
const lid = lathe([[0, 0], [34, 0], [28, 10], [8, 16], [10, 26], [0, 30]], true).on(pot, 'top', 0, 0, 2).color('cream')
const spout = bar([[66, 0, 50], [100, 0, 70], [116, 0, 104], [132, 0, 118]], 9).color('cream')
const handle = bar([[-66, 0, 86], [-112, 0, 90], [-124, 0, 58], [-96, 0, 30], [-74, 0, 34]], 6).color('cream')
return { teapot: group(pot, spout, handle), lid }
`
	},
	{
		id: 'car',
		label: { en: 'Car', ru: 'Машина' },
		code: `const lower = loft('y', [[-225, 130, 34, 4, 0, 48], [-200, 165, 44, 5, 0, 52], [-100, 178, 56, 5, 0, 56], [100, 178, 58, 5, 0, 58], [200, 168, 54, 5, 0, 60], [225, 140, 40, 4, 0, 62]]).color('red')
const cabin = loft('y', [[-80, 130, 14, 3, 0, 84], [-50, 150, 44, 3, 0, 96], [20, 150, 66, 4, 0, 104], [90, 146, 56, 4, 0, 100], [150, 130, 16, 3, 0, 86]]).color('red')
const arch = cyl(38, 240).rot(0, 90, 0)
const wheelsAt = [-135, 135]
const shell = lower.add(cabin).cut(...wheelsAt.map((y) => arch.mid(0, y, 32)))
const glassBand = box(240, 240, 30).at(0, 40, 92)
const body = shell.patch(glassBand, .6, 'glass')
const wheels = group(...wheelsAt.map((y) => wheel(32, 26).at(82, y, 0).both()))
const lamp = soft(36, 8, 12, 3).on(lower, 'front', 56, 8, 3).both().color('white')
const tail = soft(40, 6, 10, 3).on(lower, 'back', 56, 10, 2).both().color('red')
return { body, wheels, lamp, tail }
`
	},
	{
		id: 'helicopter',
		label: { en: 'Helicopter', ru: 'Вертолёт' },
		code: `const hull = loft('y', [[-160, 8, 10, 2, 0, 70], [-140, 70, 80, 2.4, 0, 68], [-80, 106, 118, 3, 0, 72], [40, 104, 116, 3.4, 0, 78], [110, 56, 60, 2.6, 0, 104], [300, 16, 22, 2, 0, 116]]).color('red')
const glass = hull.patch(box(200, 90, 60).at(0, -120, 84), .8, 'glass')
const band = glass.patch(box(200, 200, 14).at(0, 0, 40), .7, 'white')
const doorWin = soft(2, 30, 26, 4).on(hull, 'right', -20, 8, 1).both('x').color('glass')
const engine = soft(70, 120, 30, 5).on(hull, 'top', 0, 10, 8).color('red')
const exhaust = pipe(7, 1.2, 16).rot(90, 0, 0).mid(22, 74, 120).both('x').color('steel')
const mast = cyl(8, 20).on(engine, 'top', 0, -16, 2).color('dark')
const hub = cyl(14, 8).on(mast).color('steel')
const blades = rotor(5, 230, 18, { hub: 10, pitch: 8, twist: -8 }).on(hub, 'top', 0, 0, 4).color('dark')
const shroud = torus(26, 6).rot(0, 90, 0).mid(0, 306, 132).color('red')
const fenestron = rotor(8, 22, 5).rot(0, 90, 0).mid(0, 306, 132).color('dark')
const fin = wing(50, 40, 26, { sweep: 22, thick: .1 }).rot(0, -90, 0).mid(0, 310, 176).color('red')
const stab = wing(36, 22, 14, { sweep: 6, thick: .1 }).move(10, 262, 112).both().color('red')
const skid = bar([[54, -120, 22], [54, -104, 6], [54, 86, 6], [54, 100, 14]], 3.4).both().color('dark')
const strut = rod([54, -60, 6], [30, -60, 40], 2.6).both().color('dark')
const struts = group(strut, strut.y(110))
const winch = box(10, 30, 8, 2).on(hull, 'top', 44, -30, 2).both('x').color('dark')
const light = lathe([[0, 0], [9, 0], [10, 6], [7, 12], [0, 12]], true).rot(180, 0, 0).mid(0, -110, 16).color('steel')
const cross = group(box(26, 8, 1), box(8, 26, 1)).on(hull, 'right', 30, 0, 0.6).both('x').color('white')
return { band, doorWin, engine, exhaust, mast, hub, blades, shroud, fenestron, fin, stab, skid, struts, winch, light, cross }
`
	},
	{
		id: 'plane',
		label: { en: 'Plane', ru: 'Самолёт' },
		code: `const L = 640
const body = loft('y', [[-320, 6, 8, 2, 0, 74], [-300, 40, 44, 2, 0, 72], [-262, 64, 70, 2, 0, 70], [-200, 76, 80, 2, 0, 70], [170, 76, 80, 2, 0, 70], [260, 44, 56, 2, 0, 86], [320, 10, 14, 2, 0, 104]]).color('white')
const belly = body.patch(box(80, 520, 30).at(0, -20, 30), .4, '#c8ccd2')
const cockpit = belly.patch(box(60, 26, 16).at(0, -290, 80), .5, 'glass')
const stripe = cockpit.patch(box(90, 440, 4).at(0, -30, 78), .45, 'navy')
const window = cyl(2.4, .8).rot(0, 90, 0).on(body, 'right', -170, 8).row(40, 0, 9, 0).y(176).both('x').color('dark')
const door = box(.8, 10, 18, 2).on(body, 'right', -240, 2).both('x').color('#c8ccd2')
const wings = wing(300, 150, 38, { sweep: 150, rise: 26, twist: -2, thick: .12 }).move(36, -70, 50).both().color('white')
const winglet = wing(36, 34, 14, { sweep: 26, thick: .1 }).rot(0, -80, 0).mid(334, 74, 92).both().color('navy')
const pylon = box(8, 46, 16, 2).mid(118, -60, 46).both().color('white')
const nacelle = lathe([[0, 0], [21, 2], [24, 14], [24, 40], [20, 62], [14, 70], [0, 72]], true).rot(90, 0, 0).mid(118, -78, 30).both().color('#d7dade')
const intake = pipe(18, 2.4, 4).rot(90, 0, 0).mid(118, -114, 30).both().color('steel')
const fan = rotor(18, 17, 4, { hub: 6, pitch: 30 }).rot(90, 0, 0).mid(118, -110, 30).both().color('dark')
const tailplane = wing(120, 64, 26, { sweep: 50, rise: 10, thick: .1 }).move(8, 254, 96).both().color('white')
const fin = wing(130, 96, 40, { sweep: 90, thick: .1 }).rot(0, -90, 0).mid(0, 280, 168).color('navy')
const gearLeg = rod([0, 0, 0], [0, 0, 36], 2.6)
const noseGear = gearLeg.at(0, -240, 10).color('steel')
const noseWheel = wheel(9, 6, { axis: 'x' }).at(0, -240, 0).color('dark')
const mainGear = gearLeg.at(46, 10, 10).both().color('steel')
const mainWheel = wheel(12, 8, { axis: 'x' }).at(46, 4, 0).row(2, 0, 26, 0).both().color('dark')
return { stripe, window, door, wings, winglet, pylon, nacelle, intake, fan, tailplane, fin, noseGear, noseWheel, mainGear, mainWheel }
`
	},
	{
		id: 'rocket',
		label: { en: 'Rocket', ru: 'Ракета' },
		code: `const stage1 = cyl(40, 400).at(0, 0, 40).color('white')
const skirt = lathe([[0, 22], [41, 22], [42, 26], [42, 62], [40, 66], [0, 66]]).color('dark')
const joint = cyl(40.4, 44).cut(box(3, 8, 30).at(0, 40, 7).around(36)).at(0, 0, 440).color('dark')
const stage2 = cyl(40, 96).at(0, 0, 484).color('white')
// the fairing is wider than the stages and comes to a round point
const fairing = lathe([[0, 0], [40, 0], [50, 18], [50, 92], [47, 118], [39, 146], [26, 170], [12, 184], [0, 188]]).at(0, 0, 580).color('white')
const seam = fairing.patch(box(1.2, 120, 260).mid(0, 0, 680), .4, 'gray')
const bands = group(...[140, 250, 360, 530].map((z) => pipe(40.5, 1.5, 3).at(0, 0, z))).color('gray')
const stripe = stage1.patch(box(120, 120, 16).at(0, 0, 404), .5, 'red')
// nine engines: a bell opens downwards
const bell = lathe([[4, 34], [5, 24], [9, 9], [11, 0], [9.8, 0], [7.8, 9], [3.8, 24], [2.5, 34]])
const engines = bell.x(27).around(8).add(bell).z(-4).color('steel')
const fins = profile('x', [[0, 0], [0, 110], [18, 92], [46, 22], [46, 0]], 4, 1).mid(0, 60, 82).around(4).turn(45, 'z', [0, 0, 0]).color('red')
const grid = box(36, 4, 30).cut(box(5, 9, 5).grid(4, 1, 8, 1).z(3), box(5, 9, 5).grid(4, 1, 8, 1).z(11), box(5, 9, 5).grid(4, 1, 8, 1).z(19))
const grids = grid.rot(0, 0, 90).mid(0, 0, 0).rot(0, 90, 0).mid(0, 58, 424).around(4).color('steel')
const ducts = box(7, 6, 330, 2).at(0, 41, 84).both('y').color('gray')
return { stage1, skirt, joint, stage2, fairing, seam, bands, stripe, engines, fins, grids, ducts }
`
	},
	{
		id: 'drone',
		label: { en: 'Drone', ru: 'Дрон' },
		code: `const body = soft(90, 150, 44, 3).at(0, 0, 60).color('white')
const camera = ball(16).to(body, 'front', 0, -18, 10).color('black')
const arm = bar([[30, 40, 84], [130, 130, 96]], 7, false).color('dark')
const arms = arm.both('x').both('y')
const motors = cyl(14, 22).mid(130, 130, 104).both('x').both('y').color('steel')
const props = rotor(2, 76, 12).mid(130, 130, 118).both('x').both('y').color('black')
const skid = bar([[60, -60, 8], [60, 60, 8]], 3).both().color('dark')
const legs = rod([60, 0, 8], [30, 0, 66], 2.5).both().color('dark')
return { body, camera, arms, motors, props, skid, legs }
`
	},
	{
		id: 'tank',
		label: { en: 'Tank', ru: 'Танк' },
		code: `const hull = poly([[-90, -220], [90, -220], [110, -150], [110, 180], [90, 220], [-90, 220], [-110, 180], [-110, -150]], 60, 6).at(0, 0, 50).color('green')
const turret = lathe([[0, 0], [86, 0], [74, 34], [0, 40]]).on(hull, 'top', 0, 20).color('green')
const barrel = cyl(7, 240).rot(90, 0, 0).to(turret, 'front', 0, -6, 12).color('green')
const tracks = track([[-200, 36, 34], [200, 36, 34], [160, 86, 16], [-160, 86, 16]], 44).x(135).both()
const hatch = cyl(20, 6).on(turret, 'top', 20, 6).color('green')
return { hull, turret, barrel, tracks, hatch }
`
	},
	{
		id: 'gearbox',
		label: { en: 'Gears', ru: 'Шестерни' },
		code: `const big = gear(32, 3, 12, 10).at(0, 0, 8).color('steel')
const small = gear(16, 3, 12, 8).at(72, 0, 8).color('brass')
const plate = box(190, 130, 8, 4).mid(30, 0, 4).color('dark')
const holes = plate.hole(5, plate.corners(10))
const shafts = group(cyl(4.9, 30).at(0, 0, 4), cyl(3.9, 30).at(72, 0, 4)).color('steel')
const logo = text('MAKER', 12, 1).on(plate, 'top', 30, -48).color('white')
return { holes, big, small, shafts, logo }
`
	},
	{
		id: 'hook',
		label: { en: 'Wall hook', ru: 'Крючок на стену' },
		code: `const plate = box(40, 4, 110, 2).color('steel')
const screws = plate.hole(4.5, [[0, 38], [0, -38]], undefined, 'front')
const arm = bar([[0, 0, 40], [0, -36, 34], [0, -46, 14], [0, -36, 2], [0, -24, 8]], 5).color('steel')
return { wall: screws.add(arm) }
`
	},
	{
		id: 'holder',
		label: { en: 'Phone holder', ru: 'Держатель телефона' },
		code: `const w = param('phone', 80, 60, 110), t = param('thick', 12, 8, 20)
const base = box(w + 20, 90, 8, 3)
const cradle = box(w + 10, t + 8, 60, 3).rot(16, 0, 0).on(base, 'top', 0, 4, 2).cut(box(w, t, 70).rot(16, 0, 0).at(0, 4, 18))
const cable = box(16, 30, 12).at(0, 0, -2)
return { holder: base.add(cradle).cut(cable).color('orange') }
`
	}
];
