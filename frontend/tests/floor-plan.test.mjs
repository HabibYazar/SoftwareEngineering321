import assert from 'node:assert/strict'
import test from 'node:test'
import { constrainAngle, contains, nearestEdge, polygonArea, polygonContains, polygonProblem, snapPoint } from '../src/facility/geometry.ts'
import { carriedBy, commit, freeBedSpot, inDrawingOrder, layoutProblems, moveElements, redo, resizeElement, roomOf, roomsInZone,
  startHistory, toDraft, toPolygon, undo, wardAt, withPoints } from '../src/facility/mapLayout.ts'
import { createHttpFacilityService } from '../src/facility/httpFacilityService.ts'
import { WorkflowError } from '../src/sprintWorkflows/http.ts'

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const signal = () => new AbortController().signal
const north = id(901), south = id(902)
const names = { ward: wardId => wardId === north ? 'North' : 'South', bed: bedId => 'B' + bedId.slice(-2) }
// L biçimli oda: 16 × 6 üst kol ve 8 × 6 sol alt kol; alan 144.
const lShape = [{ x: 4, y: 4 }, { x: 20, y: 4 }, { x: 20, y: 10 }, { x: 12, y: 10 }, { x: 12, y: 16 }, { x: 4, y: 16 }]
const room = (n, extra = {}) => ({ id: id(n), type: 'ROOM', shape: 'RECTANGLE', label: 'R' + n, wardId: north, x: 0, y: 0, width: 10, height: 10, ...extra })
const bed = (n, extra = {}) => ({ id: id(n), type: 'BED', shape: 'RECTANGLE', bedId: id(500 + n), wardId: north, x: 2, y: 2, width: 3, height: 4, ...extra })
const grid = { width: 64, height: 36 }

test('polygon geometry measures area, rejects invalid outlines and finds edges', () => {
  assert.equal(polygonArea(lShape), 144)
  assert.equal(polygonProblem(lShape), null)
  assert.equal(polygonProblem(lShape.slice(0, 2)), 'few')
  assert.equal(polygonProblem(Array.from({ length: 201 }, (_, i) => ({ x: Math.cos(i) * 10 + 20, y: Math.sin(i) * 10 + 20 }))), 'many')
  assert.equal(polygonProblem([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 6 }]), 'crossing')
  assert.equal(polygonProblem([{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0, y: 0.5 }]), 'small')
  const edge = nearestEdge(lShape, { x: 10, y: 3 })
  assert.equal(edge.index, 0)
  assert.deepEqual(edge.at, { x: 10, y: 4 })
  const level = constrainAngle({ x: 0, y: 0 }, { x: 10, y: 1 })
  assert.equal(level.y, 0, 'Shift keeps the edge horizontal')
  assert.ok(Math.abs(level.x - Math.hypot(10, 1)) < 0.01, 'and keeps its length')
})

test('containment uses the real outline: L-shaped rooms, ellipses and the boundary', () => {
  assert.equal(polygonContains(lShape, { x: 6, y: 14 }), true)
  assert.equal(polygonContains(lShape, { x: 16, y: 14 }), false, 'the notch of the L is outside')
  assert.equal(polygonContains(lShape, { x: 4, y: 10 }), true, 'a point on the boundary counts as inside')
  const ellipse = { shape: 'ELLIPSE', x: 0, y: 0, width: 10, height: 10 }
  assert.equal(contains(ellipse, { x: 5, y: 5 }), true)
  assert.equal(contains(ellipse, { x: 0.5, y: 0.5 }), false)
  const polygonRoom = withPoints(room(1), lShape)
  assert.deepEqual([polygonRoom.x, polygonRoom.y, polygonRoom.width, polygonRoom.height], [4, 4, 16, 12])
  assert.equal(roomOf([polygonRoom], { x: 5, y: 12, width: 3, height: 4 })?.id, id(1))
  assert.equal(roomOf([polygonRoom], { x: 14, y: 12, width: 3, height: 4 }), undefined)
})

test('snapping prefers vertices, then alignment guides, then the grid', () => {
  const targets = [{ x: 10, y: 10 }, { x: 30, y: 5 }]
  assert.deepEqual(snapPoint({ x: 10.3, y: 9.8 }, { step: 1, targets, threshold: 0.5 }),
    { point: { x: 10, y: 10 }, guides: { x: 10, y: 10 }, vertex: true })
  const aligned = snapPoint({ x: 20.4, y: 5.3 }, { step: 1, targets, threshold: 0.5 })
  assert.deepEqual(aligned.point, { x: 20, y: 5 })
  assert.deepEqual(aligned.guides, { y: 5 })
  assert.deepEqual(snapPoint({ x: 20.4, y: 20.6 }, { step: 1, targets, threshold: 0.5 }).point, { x: 20, y: 21 })
  assert.deepEqual(snapPoint({ x: 20.437, y: 20.6 }, { step: 0, targets: [], threshold: 0.5 }).point, { x: 20.44, y: 20.6 },
    'snapping off keeps the exact position')
})

test('layout validation enforces the bed, room and zone rules before saving', () => {
  const valid = [
    { id: id(1), type: 'ZONE', shape: 'RECTANGLE', category: 'WARD', wardId: north, x: 0, y: 0, width: 30, height: 20 },
    { id: id(2), type: 'SPACE', shape: 'RECTANGLE', category: 'CORRIDOR', x: 0, y: 22, width: 30, height: 4 },
    room(3), bed(4),
  ]
  assert.deepEqual(layoutProblems({ grid, elements: valid }, names), [])
  const messages = layoutProblems({ grid, elements: [
    { id: id(1), type: 'ZONE', shape: 'RECTANGLE', category: 'WARD', x: 0, y: 0, width: 30, height: 20 },
    { id: id(2), type: 'SPACE', shape: 'RECTANGLE', x: 0, y: 22, width: 30, height: 4 },
    room(3, { label: '' }),
    room(5, { label: 'A', wardId: south, x: 12 }), room(6, { label: 'a', x: 30 }),
    bed(7, { x: 50, y: 30 }),
    bed(8, { x: 14, y: 2 }),
    bed(9, { bedId: id(504) }), bed(10, { bedId: id(504), x: 5 }),
    withPoints(room(11, { label: 'X', x: 40 }), [{ x: 40, y: 0 }, { x: 50, y: 10 }, { x: 50, y: 0 }, { x: 40, y: 6 }]),
  ] }, names).map(problem => problem.message)
  for (const expected of ['Choose the ward of the ward zone.', 'Choose what kind of space this is.', 'Enter a room number.',
    'Room number a is used twice on this floor.', 'Bed B07 must stand inside a room.', 'Bed B08 belongs to North, but room A belongs to South.',
    'Bed B04 is on the map twice.', 'X: The boundary must not cross itself.']) {
    assert.ok(messages.some(message => message.startsWith(expected.split('.')[0])), 'missing: ' + expected + ' in ' + messages.join(' | '))
  }
})

test('moving a room carries its beds; a zone is logical and carries nothing', () => {
  const zone = { id: id(1), type: 'ZONE', shape: 'RECTANGLE', category: 'OTHER', label: 'Z', x: 0, y: 0, width: 30, height: 20 }
  const polygonRoom = withPoints(room(2), lShape)
  const inside = bed(3, { x: 5, y: 11 }), outside = bed(4, { x: 40, y: 2 })
  const elements = [zone, polygonRoom, inside, outside]
  assert.deepEqual([...carriedBy(elements, [id(2)])].sort(), [id(2), id(3)])
  assert.deepEqual([...carriedBy(elements, [id(1)])], [id(1)])
  const moved = moveElements({ grid, elements }, [id(2)], 2.4, -1.2)
  assert.deepEqual(moved.find(item => item.id === id(2)).points[0], { x: 6, y: 3 }, 'moves are whole grid units')
  assert.deepEqual([moved.find(item => item.id === id(3)).x, moved.find(item => item.id === id(3)).y], [7, 10])
  assert.equal(moved.find(item => item.id === id(4)), outside)
  const clamped = moveElements({ grid, elements }, [id(2)], -100, 0)
  assert.equal(clamped.find(item => item.id === id(2)).x, 0, 'the group stops at the floor edge')
  assert.deepEqual(roomsInZone(elements, zone).map(item => item.id), [id(2)])
  assert.equal(wardAt([{ ...zone, category: 'WARD', wardId: south }], { x: 3, y: 3 }), south)
})

test('resizing scales polygon corners and beds are placed fully inside the room outline', () => {
  const polygonRoom = withPoints(room(2), lShape)
  const resized = resizeElement(polygonRoom, 'se', 36, 28, grid)
  assert.deepEqual([resized.x, resized.y, resized.width, resized.height], [4, 4, 32, 24])
  assert.deepEqual(resized.points[2], { x: 36, y: 16 })
  const spot = freeBedSpot([polygonRoom], polygonRoom)
  assert.ok(spot)
  for (const corner of [{ x: spot.x, y: spot.y }, { x: spot.x + spot.width, y: spot.y + spot.height }]) assert.ok(contains(polygonRoom, corner))
  const small = room(5, { width: 4, height: 5 })
  assert.equal(freeBedSpot([small, bed(6, { x: 1, y: 1 })], small), null, 'a full room offers no spot')
  assert.equal(toPolygon(room(7)).points.length, 4)
})

test('undo and redo walk the editing history; a new change clears redo', () => {
  let history = startHistory({ n: 0 })
  history = commit(history, { n: 1 })
  history = commit(history, { n: 2 })
  history = undo(history)
  assert.equal(history.present.n, 1)
  history = redo(history)
  assert.equal(history.present.n, 2)
  history = commit(undo(history), { n: 3 })
  assert.deepEqual(history.future, [])
  assert.equal(undo(startHistory({ n: 0 })).present.n, 0)
  for (let i = 0; i < 200; i++) history = commit(history, { n: i })
  assert.equal(history.past.length, 150, 'history is bounded')
})

test('drafts keep identity and geometry but drop names the server derives', () => {
  const [zone, ward, roomDraft, bedDraft] = toDraft([
    { id: id(1), type: 'ZONE', shape: 'POLYGON', label: 'North', category: 'WARD', wardId: north, wardName: 'North', x: 4, y: 4, width: 16, height: 12, points: lShape, rotation: 0 },
    { id: id(2), type: 'ZONE', shape: 'RECTANGLE', label: 'Quiet area', category: 'OTHER', color: '#2b9a4a', x: 0, y: 0, width: 3, height: 3, rotation: 0 },
    { id: id(3), type: 'ROOM', shape: 'RECTANGLE', label: '101', wardId: north, wardName: 'North', roomId: id(30), x: 0, y: 0, width: 9, height: 9, rotation: 0 },
    { id: id(4), type: 'BED', shape: 'RECTANGLE', label: 'K-01', bedId: id(40), wardId: north, x: 1, y: 1, width: 3, height: 4, rotation: 90 },
  ])
  assert.equal(zone.label, undefined)
  assert.deepEqual(zone.points, lShape)
  assert.equal(ward.label, 'Quiet area')
  assert.equal(ward.color, '#2b9a4a')
  assert.equal(roomDraft.label, '101')
  assert.equal(bedDraft.label, undefined)
  assert.equal(bedDraft.rotation, 90)
  assert.deepEqual(inDrawingOrder([bedDraft, roomDraft, zone]).map(item => item.type), ['ZONE', 'ROOM', 'BED'])
  assert.deepEqual(inDrawingOrder([bedDraft, roomDraft, zone], true).map(item => item.type), ['ROOM', 'BED', 'ZONE'])
})

const building = { id: id(100), name: 'Main', sortOrder: 0, floorCount: 1, version: 0 }
const floor = { id: id(200), buildingId: id(100), building: 'Main', name: 'Ground', level: 0, gridWidth: 64, gridHeight: 36, elementCount: 1, version: 3,
  updatedAt: '2026-12-21T10:00:00Z' }
const element = { id: id(300), type: 'ROOM', shape: 'POLYGON', label: '101', wardId: north, roomId: id(301), x: 4, y: 4, width: 16, height: 12,
  points: lShape, rotation: 0 }

function recorder(responses) {
  const calls = []
  const fetcher = async (url, init) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined })
    const next = responses.shift()
    return typeof next === 'function' ? next() : next === undefined ? new Response(null, { status: 204 }) : Response.json(next)
  }
  return { calls, fetcher }
}

test('the facility HTTP client uses the building, floor, duplicate and layout endpoints', async () => {
  const { calls, fetcher } = recorder([[building], building, building, [building], undefined, floor, floor,
    { floor: { ...floor, id: id(201) }, elements: [] }, { floor: { ...floor, version: 4 }, elements: [element] }])
  const service = createHttpFacilityService({ read: fetcher, bed: fetcher, manage: fetcher, departments: async () => [] })
  assert.deepEqual(await service.buildings(signal()), [building])
  await service.createBuilding('Main', signal())
  await service.renameBuilding({ id: id(100), name: 'Main', version: 0 }, signal())
  await service.reorderBuildings([id(100)], signal())
  await service.deleteBuilding(id(100), signal())
  await service.createFloor({ buildingId: id(100), name: 'Ground', level: 0 }, signal())
  await service.updateFloor({ id: id(200), version: 3, buildingId: id(100), name: 'Ground', level: 0 }, signal())
  const copy = await service.duplicateFloor(id(200), { buildingId: id(100), name: 'Copy', level: 1 }, signal())
  assert.equal(copy.floor.id, id(201))
  const saved = await service.save(floor, [{ id: id(300), type: 'ROOM', shape: 'POLYGON', label: '101', wardId: north, x: 4, y: 4, width: 16, height: 12, points: lShape }], signal())
  assert.deepEqual(saved.elements[0].points, lShape)
  assert.deepEqual(calls.map(call => call.method + ' ' + call.url), [
    'GET /api/v1/facility/buildings', 'POST /api/v1/facility/buildings', `PUT /api/v1/facility/buildings/${id(100)}`,
    'PUT /api/v1/facility/buildings/order', `DELETE /api/v1/facility/buildings/${id(100)}`, 'POST /api/v1/facility/floors',
    `PUT /api/v1/facility/floors/${id(200)}`, `POST /api/v1/facility/floors/${id(200)}/duplicate`, `PUT /api/v1/facility/floors/${id(200)}/map`,
  ])
  assert.deepEqual(calls[2].body, { name: 'Main', version: 0 })
  assert.deepEqual(calls[3].body, { buildingIds: [id(100)] })
  assert.deepEqual(calls[6].body, { version: 3, buildingId: id(100), name: 'Ground', level: 0 })
  assert.deepEqual(calls[8].body.version, 3, 'the layout is saved against the version that was read')
  assert.deepEqual(calls[8].body.elements[0].points, lShape)
})

test('the facility HTTP client rejects malformed data and reports a concurrent save as a conflict', async () => {
  const conflict = () => new Response(JSON.stringify({ status: 409, code: 'CONCURRENT_UPDATE' }), { status: 409, headers: { 'Content-Type': 'application/problem+json' } })
  const { fetcher } = recorder([[{ ...floor, buildingId: undefined }], { floor, elements: [{ ...element, points: [{ x: 'a', y: 1 }] }] }, conflict])
  const service = createHttpFacilityService({ read: fetcher, bed: fetcher, manage: fetcher, departments: async () => [] })
  await assert.rejects(service.floors(signal()), error => error instanceof WorkflowError && error.code === 'response')
  await assert.rejects(service.map(id(200), signal()), error => error instanceof WorkflowError && error.code === 'response')
  await assert.rejects(service.save(floor, [], signal()), error => error instanceof WorkflowError && error.code === 'CONCURRENT_UPDATE')
})
