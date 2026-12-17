const baseDelta = 1000 / 60
const positionIterations = 10
const velocityIterations = 8
const restingThreshold = 2
const restingThresholdTangent = Math.sqrt(6)
const positionDampen = 0.9
const positionWarming = 0.8
const frictionNormalMultiplier = 5
const slop = 0.05
const frictionStatic = 0.5
const wallSmoothing = 0.06
const sweepStep = 2
const heldStrength = 10

function polygonArea(vertices) {
  let area = 0
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    area += (vertices[j].x - vertices[i].x) * (vertices[j].y + vertices[i].y)
  }
  return area / 2
}

function polygonCentre(vertices, area) {
  let x = 0
  let y = 0
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i]
    const b = vertices[(i + 1) % vertices.length]
    const cross = a.x * b.y - a.y * b.x
    x += (a.x + b.x) * cross
    y += (a.y + b.y) * cross
  }
  return { x: x / (6 * area), y: y / (6 * area) }
}

function polygonInertia(vertices, centre, mass) {
  let numerator = 0
  let denominator = 0
  for (let i = 0; i < vertices.length; i++) {
    const ax = vertices[(i + 1) % vertices.length].x - centre.x
    const ay = vertices[(i + 1) % vertices.length].y - centre.y
    const bx = vertices[i].x - centre.x
    const by = vertices[i].y - centre.y
    const cross = Math.abs(ax * by - ay * bx)
    numerator +=
      cross * (ax * ax + ay * ay + ax * bx + ay * by + bx * bx + by * by)
    denominator += cross
  }
  return (mass / 6) * (numerator / denominator)
}

function edgeAxes(vertices) {
  const axes = []
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i]
    const b = vertices[(i + 1) % vertices.length]
    const length = Math.hypot(b.y - a.y, a.x - b.x)
    if (length === 0) continue
    const axis = { x: (b.y - a.y) / length, y: (a.x - b.x) / length }
    if (
      !axes.some(
        (other) => Math.abs(other.x * axis.y - other.y * axis.x) < 1e-9
      )
    ) {
      axes.push(axis)
    }
  }
  return axes
}

function contains(vertices, point) {
  let previous = vertices[vertices.length - 1]
  for (const vertex of vertices) {
    if (
      (point.x - previous.x) * (vertex.y - previous.y) +
        (point.y - previous.y) * (previous.x - vertex.x) >
      0
    ) {
      return false
    }
    previous = vertex
  }
  return true
}

function moveVertices(body, dx, dy, angle = 0) {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const { x: px, y: py } = body.position
  for (const vertex of body.vertices) {
    vertex.x += dx
    vertex.y += dy
    if (angle !== 0) {
      const rx = vertex.x - px
      const ry = vertex.y - py
      vertex.x = px + rx * cos - ry * sin
      vertex.y = py + rx * sin + ry * cos
    }
  }
  if (angle !== 0) {
    for (const axis of body.axes) {
      const x = axis.x * cos - axis.y * sin
      axis.y = axis.x * sin + axis.y * cos
      axis.x = x
    }
  }
  updateBounds(body)
}

function updateBounds(body) {
  const { min, max } = body.bounds
  min.x = min.y = Infinity
  max.x = max.y = -Infinity
  for (const { x, y } of body.vertices) {
    if (x < min.x) min.x = x
    if (x > max.x) max.x = x
    if (y < min.y) min.y = y
    if (y > max.y) max.y = y
  }
  const { x, y } = body.velocity
  if (x > 0) max.x += x
  else min.x += x
  if (y > 0) max.y += y
  else min.y += y
}

function project(vertices, axis) {
  let min = Infinity
  let max = -Infinity
  for (const vertex of vertices) {
    const dot = vertex.x * axis.x + vertex.y * axis.y
    if (dot < min) min = dot
    if (dot > max) max = dot
  }
  return [min, max]
}

function leastOverlap(bodyA, bodyB, axes, best) {
  for (const axis of axes) {
    const [minA, maxA] = project(bodyA.vertices, axis)
    const [minB, maxB] = project(bodyB.vertices, axis)
    const overlap = Math.min(maxA - minB, maxB - minA)
    if (overlap < best.depth) {
      best.depth = overlap
      best.axis = axis
      if (overlap <= 0) return false
    }
  }
  return true
}

function supportPair(body, other, nx, ny) {
  const vertices = body.vertices
  const n = vertices.length
  const distance = (v) =>
    nx * (other.position.x - v.x) + ny * (other.position.y - v.y)
  let nearest = 0
  for (let i = 1; i < n; i++) {
    if (distance(vertices[i]) < distance(vertices[nearest])) nearest = i
  }
  const previous = vertices[(nearest + n - 1) % n]
  const next = vertices[(nearest + 1) % n]
  return [
    vertices[nearest],
    distance(next) < distance(previous) ? next : previous,
  ]
}

function collidePolygons(bodyA, bodyB) {
  const best = { depth: Infinity, axis: null }
  if (!leastOverlap(bodyA, bodyB, bodyA.axes, best)) return null
  if (!leastOverlap(bodyA, bodyB, bodyB.axes, best)) return null
  let nx = best.axis.x
  let ny = best.axis.y
  if (
    nx * (bodyB.position.x - bodyA.position.x) +
      ny * (bodyB.position.y - bodyA.position.y) >=
    0
  ) {
    nx = -nx
    ny = -ny
  }
  const supports = []
  for (const vertex of supportPair(bodyB, bodyA, nx, ny)) {
    if (contains(bodyA.vertices, vertex)) supports.push(vertex)
  }
  if (supports.length < 2) {
    for (const vertex of supportPair(bodyA, bodyB, -nx, -ny)) {
      if (supports.length < 2 && contains(bodyB.vertices, vertex))
        supports.push(vertex)
    }
  }
  if (!supports.length) supports.push(supportPair(bodyB, bodyA, nx, ny)[0])
  return { depth: best.depth, nx, ny, supports }
}

function collideWall(body, wall) {
  const { nx, ny } = wall
  let deepest = -Infinity
  let index = 0
  const vertices = body.vertices
  const penetration = (v) =>
    (wall.position.x - v.x) * nx + (wall.position.y - v.y) * ny
  for (let i = 0; i < vertices.length; i++) {
    const depth = penetration(vertices[i])
    if (depth > deepest) {
      deepest = depth
      index = i
    }
  }
  if (deepest <= 0) return null
  const n = vertices.length
  const previous = vertices[(index + n - 1) % n]
  const next = vertices[(index + 1) % n]
  const neighbour = penetration(next) > penetration(previous) ? next : previous
  const supports = [vertices[index]]
  if (penetration(neighbour) > 0) supports.push(neighbour)
  return { depth: deepest, nx, ny, supports }
}

function makeWall(nx, ny) {
  return {
    isWall: true,
    nx,
    ny,
    target: 0,
    offset: 0,
    speed: 0,
    position: { x: 0, y: 0 },
    positionPrev: { x: 0, y: 0 },
    angle: 0,
    anglePrev: 0,
    inverseMass: 0,
    inverseInertia: 0,
    friction: 1,
    restitution: 0,
  }
}

export function createEngine({
  stiffness = 0.1,
  pageFriction = 0,
  timeScale = 1,
} = {}) {
  const gravity = { x: 0, y: 1, into: 0 }
  const page = { turn: 0, x: 0, y: 0 }
  const bodies = []
  const pairs = new Map()
  const walls = {
    floor: makeWall(0, -1),
    left: makeWall(1, 0),
    right: makeWall(-1, 0),
  }
  const pointer = {
    x: 0,
    y: 0,
    down: false,
    body: null,
    offset: null,
    angle: 0,
  }
  const sorted = []
  let stepCount = 0
  let accumulator = 0

  function addBody(points, options = {}) {
    const vertices = points.map(({ x, y }) => ({ x, y }))
    if (polygonArea(vertices) < 0) vertices.reverse()
    const area = polygonArea(vertices)
    const position = polygonCentre(vertices, area)
    const density = options.density ?? 0.001
    const mass = density * area
    const inertia = 4 * polygonInertia(vertices, position, mass)
    const body = {
      id: bodies.length,
      vertices,
      axes: edgeAxes(vertices),
      bounds: { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } },
      position,
      positionPrev: { ...position },
      render: { x: position.x, y: position.y, angle: 0 },
      renderFrom: { x: position.x, y: position.y, angle: 0 },
      velocity: { x: 0, y: 0 },
      angle: 0,
      anglePrev: 0,
      inverseMass: 1 / mass,
      inverseInertia: 1 / inertia,
      restitution: options.restitution ?? 0,
      friction: options.friction ?? 0.1,
      frictionAir: options.frictionAir ?? 0.01,
      positionImpulse: { x: 0, y: 0 },
      pull: { x: 0, y: 0, angle: 0 },
      totalContacts: 0,
    }
    updateBounds(body)
    bodies.push(body)
    sorted.push(body)
    return body
  }

  function setWalls({ left, right, floor, ceiling }, immediate = false) {
    walls.left.target = left
    walls.right.target = right
    walls.floor.target = floor
    if (ceiling == null) {
      delete walls.ceiling
    } else {
      if (!walls.ceiling) {
        walls.ceiling = makeWall(0, 1)
        walls.ceiling.offset = ceiling
        placeWall(walls.ceiling, 0)
      }
      walls.ceiling.target = ceiling
    }
    if (immediate) {
      for (const wall of Object.values(walls)) {
        wall.offset = wall.target
        wall.speed = 0
        placeWall(wall, 0)
      }
    }
  }

  function placeWall(wall, moved) {
    wall.position.x = wall.nx !== 0 ? wall.offset : 0
    wall.position.y = wall.ny !== 0 ? wall.offset : 0
    wall.positionPrev.x = wall.position.x - (wall.nx !== 0 ? moved : 0)
    wall.positionPrev.y = wall.position.y - (wall.ny !== 0 ? moved : 0)
  }

  function moveWalls() {
    const seconds = baseDelta / 1000
    const omega = 2 / wallSmoothing
    for (const wall of Object.values(walls)) {
      const before = wall.offset
      wall.speed +=
        (omega * omega * (wall.target - wall.offset) - 2 * omega * wall.speed) *
        seconds
      wall.offset += wall.speed * seconds
      placeWall(wall, wall.offset - before)
    }
  }

  function setPointer(point, down) {
    pointer.x = point.x
    pointer.y = point.y
    pointer.down = down
    if (!down) pointer.body = null
  }

  function updatePointer() {
    if (!pointer.down || pointer.body) return
    for (const body of bodies) {
      const { min, max } = body.bounds
      if (
        pointer.x >= min.x &&
        pointer.x <= max.x &&
        pointer.y >= min.y &&
        pointer.y <= max.y &&
        contains(body.vertices, pointer)
      ) {
        pointer.body = body
        pointer.offset = {
          x: pointer.x - body.position.x,
          y: pointer.y - body.position.y,
        }
        pointer.angle = body.angle
      }
    }
  }

  function solvePointer() {
    for (const body of bodies) {
      body.position.x += body.pull.x
      body.position.y += body.pull.y
      body.angle += body.pull.angle
    }
    const body = pointer.body
    if (body) {
      for (let i = 0; i < 2; i++) {
        const turn = body.angle - pointer.angle
        const cos = Math.cos(turn)
        const sin = Math.sin(turn)
        const ox = pointer.offset.x
        pointer.offset.x = ox * cos - pointer.offset.y * sin
        pointer.offset.y = ox * sin + pointer.offset.y * cos
        pointer.angle = body.angle
        const { x: rx, y: ry } = pointer.offset
        const dx = pointer.x - (body.position.x + rx)
        const dy = pointer.y - (body.position.y + ry)
        const length = Math.max(Math.hypot(dx, dy), 0.000001)
        const pull = ((length - 0.01) / length) * stiffness
        const m = body.inverseMass
        const n = body.inverseInertia
        const k11 = m + n * ry * ry
        const k12 = -n * rx * ry
        const k22 = m + n * rx * rx
        const determinant = k11 * k22 - k12 * k12
        const lx = ((k22 * dx - k12 * dy) * pull) / determinant
        const ly = ((k11 * dy - k12 * dx) * pull) / determinant
        const twist = n * (rx * ly - ry * lx)
        body.pull.x += m * lx
        body.pull.y += m * ly
        body.pull.angle += twist
        body.position.x += m * lx
        body.position.y += m * ly
        body.angle += twist
      }
    }
    for (const body of bodies) {
      const { pull } = body
      if (pull.x === 0 && pull.y === 0 && pull.angle === 0) continue
      moveVertices(body, pull.x, pull.y, pull.angle)
      pull.x *= 0.4
      pull.y *= 0.4
      pull.angle *= 0.4
    }
  }

  function pairFor(key, bodyA, bodyB) {
    let pair = pairs.get(key)
    if (!pair) {
      pair = {
        bodyA,
        bodyB,
        friction: Math.min(bodyA.friction, bodyB.friction),
        restitution: Math.max(bodyA.restitution, bodyB.restitution),
        contacts: [
          { vertex: null, normalImpulse: 0, tangentImpulse: 0 },
          { vertex: null, normalImpulse: 0, tangentImpulse: 0 },
        ],
      }
      pairs.set(key, pair)
    }
    return pair
  }

  function recordCollision(key, bodyA, bodyB, collision) {
    const pair = pairFor(key, bodyA, bodyB)
    pair.step = stepCount
    pair.depth = pair.separation = collision.depth
    pair.nx = collision.nx
    pair.ny = collision.ny
    pair.contactCount = collision.supports.length
    const [a, b] = collision.supports
    const contacts = pair.contacts
    if (contacts[1].vertex === a || contacts[0].vertex === b) contacts.reverse()
    contacts[0].vertex = a
    contacts[1].vertex = b ?? null
  }

  function detectCollisions() {
    sorted.sort((a, b) => a.bounds.min.x - b.bounds.min.x)
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i]
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j]
        if (b.bounds.min.x > a.bounds.max.x) break
        if (a.bounds.max.y < b.bounds.min.y || a.bounds.min.y > b.bounds.max.y)
          continue
        const [first, second] = a.id < b.id ? [a, b] : [b, a]
        const collision = collidePolygons(first, second)
        if (collision)
          recordCollision(
            first.id * 65536 + second.id,
            first,
            second,
            collision
          )
      }
      const reaches = {
        floor: a.bounds.max.y > walls.floor.position.y,
        left: a.bounds.min.x < walls.left.position.x,
        right: a.bounds.max.x > walls.right.position.x,
        ceiling: walls.ceiling && a.bounds.min.y < walls.ceiling.position.y,
      }
      for (const [name, wall] of Object.entries(walls)) {
        if (!reaches[name]) continue
        const collision = collideWall(a, wall)
        if (collision) recordCollision(`${name}:${a.id}`, a, wall, collision)
      }
    }
    for (const [key, pair] of pairs) {
      if (pair.step !== stepCount) pairs.delete(key)
    }
  }

  function weight(body, other) {
    if (body.isWall) return 0
    if (body !== pointer.body || other.isWall) return 1
    return Math.min(1, other.inverseMass / (heldStrength * body.inverseMass))
  }

  function shares(bodyA, bodyB) {
    if (bodyB.isWall) return [2, 0]
    if (bodyA !== pointer.body && bodyB !== pointer.body) return [1, 1]
    const a = weight(bodyA, bodyB) * bodyA.inverseMass
    const b = weight(bodyB, bodyA) * bodyB.inverseMass
    return [(2 * a) / (a + b), (2 * b) / (a + b)]
  }

  function moveBody(body, dx, dy) {
    body.position.x += dx
    body.position.y += dy
    moveVertices(body, dx, dy)
  }

  function overlaps(a, b) {
    return (
      a.bounds.min.x < b.bounds.max.x &&
      a.bounds.max.x > b.bounds.min.x &&
      a.bounds.min.y < b.bounds.max.y &&
      a.bounds.max.y > b.bounds.min.y
    )
  }

  function sweep(from) {
    const held = pointer.body
    if (!held) return
    const dx = held.position.x - from.x
    const dy = held.position.y - from.y
    const count = Math.ceil(Math.hypot(dx, dy) / sweepStep)
    moveBody(held, -dx, -dy)
    for (let i = 0; i < count; i++) {
      moveBody(held, dx / count, dy / count)
      for (const body of bodies) {
        if (body === held || !overlaps(held, body)) continue
        const collision = collidePolygons(held, body)
        if (!collision) continue
        const [back, ahead] = shares(held, body)
        const { nx, ny, depth } = collision
        moveBody(held, (nx * depth * back) / 2, (ny * depth * back) / 2)
        moveBody(body, (-nx * depth * ahead) / 2, (-ny * depth * ahead) / 2)
      }
    }
  }

  function solvePositions() {
    for (const pair of pairs.values()) {
      pair.bodyA.totalContacts += pair.contactCount
      if (!pair.bodyB.isWall) pair.bodyB.totalContacts += pair.contactCount
    }
    for (let iteration = 0; iteration < positionIterations; iteration++) {
      for (const pair of pairs.values()) {
        const { bodyA, bodyB } = pair
        const impulseB = bodyB.isWall ? { x: 0, y: 0 } : bodyB.positionImpulse
        pair.separation =
          pair.depth +
          pair.nx * (impulseB.x - bodyA.positionImpulse.x) +
          pair.ny * (impulseB.y - bodyA.positionImpulse.y)
      }
      for (const pair of pairs.values()) {
        const { bodyA, bodyB } = pair
        const [moveA, moveB] = shares(bodyA, bodyB)
        const impulse = pair.separation - slop
        const shareA = (positionDampen / bodyA.totalContacts) * moveA
        bodyA.positionImpulse.x += pair.nx * impulse * shareA
        bodyA.positionImpulse.y += pair.ny * impulse * shareA
        if (moveB) {
          const shareB = (positionDampen / bodyB.totalContacts) * moveB
          bodyB.positionImpulse.x -= pair.nx * impulse * shareB
          bodyB.positionImpulse.y -= pair.ny * impulse * shareB
        }
      }
    }
    for (const body of bodies) {
      const impulse = body.positionImpulse
      body.totalContacts = 0
      if (impulse.x === 0 && impulse.y === 0) continue
      body.position.x += impulse.x
      body.position.y += impulse.y
      body.positionPrev.x += impulse.x
      body.positionPrev.y += impulse.y
      moveVertices(body, impulse.x, impulse.y)
      const warming =
        impulse.x * body.velocity.x + impulse.y * body.velocity.y < 0
          ? 0
          : positionWarming
      impulse.x *= warming
      impulse.y *= warming
    }
  }

  function applyImpulse(body, vertex, ix, iy, sign) {
    if (body.isWall) return
    body.positionPrev.x += sign * ix * body.inverseMass
    body.positionPrev.y += sign * iy * body.inverseMass
    body.anglePrev +=
      sign *
      ((vertex.x - body.position.x) * iy - (vertex.y - body.position.y) * ix) *
      body.inverseInertia
  }

  function solveVelocities() {
    for (const pair of pairs.values()) {
      const { bodyA, bodyB, nx, ny } = pair
      const a = weight(bodyA, bodyB)
      const b = weight(bodyB, bodyA)
      for (let j = 0; j < pair.contactCount; j++) {
        const { vertex, normalImpulse: n, tangentImpulse: t } = pair.contacts[j]
        if (n === 0 && t === 0) continue
        const ix = nx * n - ny * t
        const iy = ny * n + nx * t
        applyImpulse(bodyA, vertex, ix, iy, a)
        applyImpulse(bodyB, vertex, ix, iy, -b)
      }
    }
    for (let iteration = 0; iteration < velocityIterations; iteration++) {
      for (const pair of pairs.values()) {
        const { bodyA, bodyB, nx, ny } = pair
        const a = weight(bodyA, bodyB)
        const b = weight(bodyB, bodyA)
        const tx = -ny
        const ty = nx
        const friction =
          pair.friction * frictionStatic * frictionNormalMultiplier
        const share = 1 / pair.contactCount
        const vax = bodyA.position.x - bodyA.positionPrev.x
        const vay = bodyA.position.y - bodyA.positionPrev.y
        const wa = bodyA.angle - bodyA.anglePrev
        const vbx = bodyB.position.x - bodyB.positionPrev.x
        const vby = bodyB.position.y - bodyB.positionPrev.y
        const wb = bodyB.angle - bodyB.anglePrev
        for (let j = 0; j < pair.contactCount; j++) {
          const contact = pair.contacts[j]
          const { x, y } = contact.vertex
          const oax = x - bodyA.position.x
          const oay = y - bodyA.position.y
          const obx = x - bodyB.position.x
          const oby = y - bodyB.position.y
          const rvx = vax - oay * wa - (vbx - oby * wb)
          const rvy = vay + oax * wa - (vby + obx * wb)
          const normalVelocity = nx * rvx + ny * rvy
          const tangentVelocity = tx * rvx + ty * rvy

          const overlap = pair.separation + normalVelocity
          const frictionLimit =
            (overlap < 0 ? 0 : Math.min(overlap, 1)) * friction
          let tangentImpulse
          let maxFriction = Infinity
          if (Math.abs(tangentVelocity) > frictionLimit) {
            maxFriction = Math.abs(tangentVelocity)
            tangentImpulse =
              Math.sign(tangentVelocity) * Math.min(pair.friction, maxFriction)
          } else {
            tangentImpulse = tangentVelocity
          }

          const ra = oax * ny - oay * nx
          const rb = obx * ny - oby * nx
          const mass =
            share /
            (a * bodyA.inverseMass +
              b * bodyB.inverseMass +
              a * bodyA.inverseInertia * ra * ra +
              b * bodyB.inverseInertia * rb * rb)
          let normalImpulse = (1 + pair.restitution) * normalVelocity * mass
          tangentImpulse *= mass

          if (normalVelocity < -restingThreshold) {
            contact.normalImpulse = 0
          } else {
            const previous = contact.normalImpulse
            contact.normalImpulse = Math.min(previous + normalImpulse, 0)
            normalImpulse = contact.normalImpulse - previous
          }
          if (Math.abs(tangentVelocity) > restingThresholdTangent) {
            contact.tangentImpulse = 0
          } else {
            const previous = contact.tangentImpulse
            contact.tangentImpulse = Math.max(
              -maxFriction,
              Math.min(previous + tangentImpulse, maxFriction)
            )
            tangentImpulse = contact.tangentImpulse - previous
          }

          const ix = nx * normalImpulse + tx * tangentImpulse
          const iy = ny * normalImpulse + ty * tangentImpulse
          applyImpulse(bodyA, contact.vertex, ix, iy, a)
          applyImpulse(bodyB, contact.vertex, ix, iy, -b)
        }
      }
    }
  }

  function setTimeScale(next) {
    const ratio = timeScale / next
    for (const body of bodies) {
      const { position, positionPrev } = body
      positionPrev.x = position.x - (position.x - positionPrev.x) * ratio
      positionPrev.y = position.y - (position.y - positionPrev.y) * ratio
      body.anglePrev = body.angle - (body.angle - body.anglePrev) * ratio
    }
    for (const wall of Object.values(walls)) wall.speed *= ratio
    accumulator /= ratio
    timeScale = next
  }

  function setTurn(rate, x, y) {
    page.turn = rate
    page.x = x
    page.y = y
  }

  function turned(point, turn) {
    const cos = Math.cos(turn)
    const sin = Math.sin(turn)
    const dx = point.x - page.x
    const dy = point.y - page.y
    return { x: page.x + dx * cos + dy * sin, y: page.y - dx * sin + dy * cos }
  }

  function turnBody(body, turn) {
    const next = turned(body.position, turn)
    const dx = next.x - body.position.x
    const dy = next.y - body.position.y
    const previous = turned(body.positionPrev, turn)
    body.position.x = next.x
    body.position.y = next.y
    body.positionPrev.x = previous.x
    body.positionPrev.y = previous.y
    body.angle -= turn
    body.anglePrev -= turn
    moveVertices(body, dx, dy, -turn)
  }

  function setGravity(x, y, into) {
    gravity.x = x
    gravity.y = y
    gravity.into = Math.abs(into)
  }

  function integrate(body, turn) {
    const air = 1 - body.frictionAir
    const scale = 0.001 * baseDelta * baseDelta
    let vx = (body.position.x - body.positionPrev.x) * air + gravity.x * scale
    let vy = (body.position.y - body.positionPrev.y) * air + gravity.y * scale
    let spin = (body.angle - body.anglePrev) * air
    const grip = pageFriction * gravity.into * scale
    if (grip) {
      const to = turn ? turned(body.position, -turn) : body.position
      const pageX = to.x - body.position.x
      const pageY = to.y - body.position.y
      const slipX = vx - pageX
      const slipY = vy - pageY
      const speed = Math.hypot(slipX, slipY)
      const kept = speed > grip ? (speed - grip) / speed : 0
      vx = pageX + slipX * kept
      vy = pageY + slipY * kept
      const slipSpin = spin - turn
      const limit = grip / Math.sqrt(body.inverseMass / body.inverseInertia)
      spin =
        turn + Math.sign(slipSpin) * Math.max(Math.abs(slipSpin) - limit, 0)
    }
    body.positionPrev.x = body.position.x
    body.positionPrev.y = body.position.y
    body.anglePrev = body.angle
    body.position.x += vx
    body.position.y += vy
    body.angle += spin
    body.velocity.x = vx
    body.velocity.y = vy
    moveVertices(body, vx, vy, spin)
  }

  function update() {
    stepCount++
    moveWalls()
    updatePointer()
    const start = pointer.body && { ...pointer.body.position }
    const turn = page.turn * (baseDelta / 1000)
    if (turn) for (const body of bodies) turnBody(body, turn)
    for (const body of bodies) integrate(body, turn)
    solvePointer()
    sweep(start)
    detectCollisions()
    solvePositions()
    const middle = pointer.body && { ...pointer.body.position }
    solvePointer()
    sweep(middle)
    solveVelocities()
    for (const body of bodies) {
      body.velocity.x = body.position.x - body.positionPrev.x
      body.velocity.y = body.position.y - body.positionPrev.y
    }
  }

  function step(elapsed) {
    accumulator += Math.min(Math.max(elapsed, 0), 100) * timeScale
    while (accumulator >= baseDelta) {
      for (const body of bodies) {
        body.renderFrom.x = body.position.x
        body.renderFrom.y = body.position.y
        body.renderFrom.angle = body.angle
      }
      update()
      accumulator -= baseDelta
    }
    const alpha = accumulator / baseDelta
    for (const body of bodies) {
      const from = body.renderFrom
      body.render.x = from.x + (body.position.x - from.x) * alpha
      body.render.y = from.y + (body.position.y - from.y) * alpha
      body.render.angle = from.angle + (body.angle - from.angle) * alpha
    }
  }

  return {
    addBody,
    setWalls,
    setPointer,
    setGravity,
    setTimeScale,
    setTurn,
    step,
  }
}
