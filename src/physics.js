import { createEngine } from '/lib/physics-engine.js'

export function start(motionPermission, options = {}) {
  const config = {
    shape: 'hull',
    buffer: 1,
    contentSelector: 'html',
    stiffness: 0.1,
    objectRestitution: 0.6,
    objectFriction: 0.05,
    objectFrictionAir: 0.01,
    objectDensity: 0.001,
    gravityScale: 1,
    motionTimeScale: 1.5,
    pageFriction: 0.1,
    pixelsPerMeter: 5000,
    inertia: 0.4,
    motionThreshold: 2,
    rotationThreshold: 45,
    ...options,
  }

  if (document.body.classList.contains('physics-effect-active')) return
  const contentElement = document.querySelector(config.contentSelector)
  if (!contentElement) {
    console.error(`No element matches ${config.contentSelector}`)
    return
  }
  const graphemes = Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : {
        *segment(text) {
          let index = 0
          for (const segment of text) {
            yield { segment, index }
            index += segment.length
          }
        },
      }
  const inkCanvas = document.createElement('canvas')
  const inkContext = inkCanvas.getContext('2d', { willReadFrequently: true })
  window.stopStatusUpdate = true
  document.body.classList.add('physics-effect-active')

  let physicsObjects = []
  const nodesToReplace = []
  const pseudoStyles = [
    '[data-physics-hide-before]::before, [data-physics-hide-after]::after { content: none !important; }',
  ]
  const walker = document.createTreeWalker(
    contentElement,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
  )
  let node
  while ((node = walker.nextNode())) {
    const parent = node.parentNode
    if (
      !(parent instanceof HTMLElement) ||
      parent.tagName === 'SCRIPT' ||
      parent.tagName === 'STYLE' ||
      !parent.getClientRects().length ||
      parent.classList.contains('physics-object') ||
      parent.classList.contains('physics-placeholder')
    ) {
      continue
    }

    if (node instanceof Element) {
      for (const pseudo of ['before', 'after']) {
        const style = getComputedStyle(node, `::${pseudo}`)
        if (['none', 'normal'].includes(style.content)) continue
        const id = physicsObjects.length
        const declarations = [...style]
          .filter((property) => property !== 'content')
          .map(
            (property) => `${property}: ${style.getPropertyValue(property)};`
          )
        pseudoStyles.push(
          `:where([data-physics-pseudo="${id}"]) { ${declarations.join(' ')} }`
        )
        const copy = document.createElement('span')
        copy.dataset.physicsPseudo = id
        copy.classList.add('physics-placeholder')
        node.setAttribute(`data-physics-hide-${pseudo}`, '')
        node[pseudo === 'before' ? 'prepend' : 'append'](copy)
        physicsObjects.push({ element: copy })
      }
    }

    if (node instanceof HTMLButtonElement || node instanceof HTMLImageElement) {
      node.classList.add('physics-placeholder')
      physicsObjects.push({ element: node })
      continue
    }
    if (!(node instanceof Text)) continue

    const fragment = document.createDocumentFragment()
    let previous = null
    for (const part of node.data.split(/(\s+)/)) {
      if (!part) continue
      if (!part.trim()) {
        fragment.append(part)
        continue
      }
      const span = document.createElement('span')
      span.textContent = part
      span.classList.add('physics-placeholder')
      fragment.append(span)
      previous = { element: span, previous }
      physicsObjects.push(previous)
    }
    if (previous) nodesToReplace.push({ node, fragment })
  }

  const pseudoStyleElement = document.createElement('style')
  pseudoStyleElement.textContent = pseudoStyles.join('\n')
  document.head.append(pseudoStyleElement)
  for (const { node, fragment } of nodesToReplace) node.replaceWith(fragment)

  for (const item of physicsObjects) {
    item.initialRect = item.element.getClientRects()[0]
  }
  for (const item of physicsObjects) {
    const { previous, initialRect } = item
    if (!previous || !item.element.closest('a')) continue
    const gap = initialRect.left - previous.initialRect.right
    if (gap <= 0 || initialRect.top !== previous.initialRect.top) continue
    previous.spaceAfter = gap / 2
    item.spaceBefore = gap / 2
  }

  for (const item of physicsObjects) {
    const { element } = item
    const placeholder = element.cloneNode(true)
    placeholder.removeAttribute('id')
    element.before(placeholder)

    const before = item.spaceBefore ?? 0
    const after = item.spaceAfter ?? 0
    if (before || after) {
      element.textContent = `${before ? ' ' : ''}${element.textContent}${after ? ' ' : ''}`
      element.style.whiteSpace = 'pre'
      element.style.wordSpacing = `${-(before || after)}px`
      const { left, top, width, height } = item.initialRect
      item.initialRect = new DOMRect(
        left - before,
        top,
        width + before + after,
        height
      )
    }

    element.classList.remove('physics-placeholder')
    element.classList.add('physics-object')
    element.style.left = `${item.initialRect.left}px`
    element.style.top = `${item.initialRect.top}px`
    element.style.width = `${item.initialRect.width}px`
    element.style.height = `${item.initialRect.height}px`
  }

  const engine = createEngine({
    stiffness: config.stiffness,
    pageFriction: config.pageFriction,
  })
  engine.setGravity(0, config.gravityScale, 0)

  // webkit reports devicemotion with the opposite sign from the spec
  const sign = navigator.vendor === 'Apple Computer, Inc.' ? -1 : 1
  let baseline = null
  let following = false
  const vector = (reading) =>
    [reading?.x, reading?.y, reading?.z].map((value) => (value ?? 0) * sign)
  const followMotion = (event) => {
    if (event.accelerationIncludingGravity?.x == null) return
    const total = vector(event.accelerationIncludingGravity)
    const motion = vector(event.acceleration)
    const { alpha, beta, gamma } = event.rotationRate ?? {}
    baseline ??= total
    if (!following) {
      following =
        Math.hypot(...total.map((value, i) => value - baseline[i])) >
          config.motionThreshold ||
        Math.hypot(alpha ?? 0, beta ?? 0, gamma ?? 0) > config.rotationThreshold
      if (!following) return
      engine.setTimeScale(config.motionTimeScale)
    }
    const time = config.motionTimeScale
    const gravityScale = config.gravityScale / 9.81
    const motionScale =
      (config.pixelsPerMeter * config.inertia) / (1000 * time * time)
    const [x, y] = total.map(
      (value, i) => (motion[i] - value) * gravityScale - motion[i] * motionScale
    )
    const angle =
      ((screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI) / 180
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    engine.setGravity(
      x * cos - y * sin,
      -x * sin - y * cos,
      (motion[2] - total[2]) * gravityScale
    )
    const centre = windowToScreen({
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    })
    engine.setTurn(-((gamma ?? 0) * Math.PI) / 180 / time, centre.x, centre.y)
  }
  Promise.resolve(motionPermission ?? 'granted')
    .then((state) => {
      if (state === 'granted') {
        window.addEventListener('devicemotion', followMotion)
      }
    })
    .catch(() => {})

  const updateWalls = (immediate = false) =>
    engine.setWalls(
      {
        left: window.screenX,
        right: window.screenX + window.innerWidth,
        floor: window.screenY + window.innerHeight,
        ceiling: following ? window.screenY : null,
      },
      immediate
    )
  updateWalls(true)

  physicsObjects = physicsObjects.filter(({ element, initialRect }) => {
    if (initialRect?.width && initialRect.height) return true
    element.style.display = 'none'
    return false
  })
  for (const item of physicsObjects) {
    const { element, initialRect } = item
    const centre = windowToScreen({
      x: initialRect.left + initialRect.width / 2,
      y: initialRect.top + initialRect.height / 2,
    })
    const body = engine.addBody(
      (config.shape === 'hull' && inkOutline(element)) ||
        boxOutline(element, initialRect),
      {
        restitution: config.objectRestitution,
        friction: config.objectFriction,
        frictionAir: config.objectFrictionAir,
        density: config.objectDensity,
      }
    )
    item.offset = {
      x: centre.x - body.position.x,
      y: centre.y - body.position.y,
    }
    item.body = body
  }

  function boxOutline(element, rect) {
    const style = getComputedStyle(element)
    const size = (value, length) =>
      value.endsWith('%')
        ? (parseFloat(value) / 100) * length
        : parseFloat(value)
    const radii = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(
      (corner) => {
        const [x, y = x] = style[`border${corner}Radius`].split(' ')
        return [size(x, rect.width), size(y, rect.height)]
      }
    )
    const [topLeft, topRight, bottomRight, bottomLeft] = radii
    const scale = Math.min(
      1,
      rect.width / (topLeft[0] + topRight[0]),
      rect.width / (bottomLeft[0] + bottomRight[0]),
      rect.height / (topLeft[1] + bottomLeft[1]),
      rect.height / (topRight[1] + bottomRight[1])
    )
    const points = []
    radii.forEach(([rx, ry], corner) => {
      rx *= scale
      ry *= scale
      const right = corner === 1 || corner === 2
      const bottom = corner >= 2
      const x = right ? rect.right - rx : rect.left + rx
      const y = bottom ? rect.bottom - ry : rect.top + ry
      const steps = rx && ry ? 4 : 0
      for (let step = 0; step <= steps; step++) {
        const angle = Math.PI * (1 + corner / 2 + step / 8)
        points.push(
          windowToScreen({
            x: x + rx * Math.cos(angle),
            y: y + ry * Math.sin(angle),
          })
        )
      }
    })
    return points
  }

  function inkOutline(element) {
    const text = element.firstChild
    if (!(text instanceof Text) || element instanceof HTMLButtonElement) {
      return null
    }
    const style = getComputedStyle(element)
    const pad = parseFloat(style.fontSize)
    const scale = 2
    const word = element.getBoundingClientRect()
    const width = Math.ceil((word.width + pad * 2) * scale)
    const height = Math.ceil((word.height + pad * 2) * scale)
    if (inkCanvas.width < width) inkCanvas.width = width
    if (inkCanvas.height < height) inkCanvas.height = height
    inkContext.setTransform(scale, 0, 0, scale, 0, 0)
    inkContext.clearRect(0, 0, width / scale, height / scale)
    inkContext.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const ascent = inkContext.measureText('').fontBoundingBoxAscent
    const range = document.createRange()
    for (const { segment, index } of graphemes.segment(text.data)) {
      range.setStart(text, index)
      range.setEnd(text, index + segment.length)
      const box = range.getBoundingClientRect()
      inkContext.fillText(
        segment,
        box.left - word.left + pad,
        box.top - word.top + pad + ascent
      )
    }
    if (style.textDecorationLine.includes('underline')) {
      inkContext.fillRect(
        pad + config.buffer,
        pad + ascent + parseFloat(style.textUnderlineOffset),
        word.width - config.buffer * 2,
        parseFloat(style.textDecorationThickness)
      )
    }
    const { data } = inkContext.getImageData(0, 0, width, height)
    const points = []
    for (let y = 0; y < height; y++) {
      let first = -1
      let last = -1
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] < 64) continue
        if (first < 0) first = x
        last = x
      }
      if (first < 0) continue
      for (const x of [first, last + 1]) {
        for (const dy of [0, 1]) {
          points.push(
            windowToScreen({
              x: word.left - pad + x / scale,
              y: word.top - pad + (y + dy) / scale,
            })
          )
        }
      }
    }
    return points.length ? expandHull(convexHull(points), config.buffer) : null
  }

  let down = false
  const updatePointer = (event, isDown = down) => {
    const point = event.changedTouches?.[0] ?? event
    down = isDown
    engine.setPointer(
      windowToScreen({ x: point.clientX, y: point.clientY }),
      down
    )
  }
  const touch = (isDown) => (event) => {
    event.preventDefault()
    updatePointer(event, isDown)
  }
  const target = document.documentElement
  const notPassive = { passive: false }
  target.addEventListener('mousedown', (event) =>
    updatePointer(event, event.button === 0)
  )
  target.addEventListener('mousemove', (event) => updatePointer(event))
  target.addEventListener('mouseup', (event) => updatePointer(event, false))
  target.addEventListener('touchstart', touch(true), notPassive)
  target.addEventListener('touchmove', touch(true), notPassive)
  target.addEventListener('touchend', touch(false), notPassive)
  target.addEventListener(
    'wheel',
    (event) => event.preventDefault(),
    notPassive
  )

  let lastFrameTime = null
  const render = (time) => {
    updateWalls()
    if (lastFrameTime !== null) engine.step(time - lastFrameTime)
    lastFrameTime = time
    for (const { element, body, initialRect, offset } of physicsObjects) {
      const { x, y, angle } = body.render
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const centre = screenToWindow({
        x: x + offset.x * cos - offset.y * sin,
        y: y + offset.x * sin + offset.y * cos,
      })
      const dx = centre.x - initialRect.width / 2 - initialRect.left
      const dy = centre.y - initialRect.height / 2 - initialRect.top
      element.style.transform = `translate(${dx}px, ${dy}px) rotate(${angle}rad)`
    }
    requestAnimationFrame(render)
  }
  requestAnimationFrame(render)
}

function convexHull(points) {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  const cross = (o, a, b) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const half = (list) => {
    const hull = []
    for (const point of list) {
      while (
        hull.length >= 2 &&
        cross(hull[hull.length - 2], hull[hull.length - 1], point) <= 0
      ) {
        hull.pop()
      }
      hull.push(point)
    }
    hull.pop()
    return hull
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

function expandHull(hull, distance) {
  if (!distance) return hull
  let centreX = 0
  let centreY = 0
  for (const point of hull) {
    centreX += point.x / hull.length
    centreY += point.y / hull.length
  }
  const normal = (a, b) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const n = { x: (b.y - a.y) / length, y: -(b.x - a.x) / length }
    const outward =
      n.x * ((a.x + b.x) / 2 - centreX) + n.y * ((a.y + b.y) / 2 - centreY)
    return outward < 0 ? { x: -n.x, y: -n.y } : n
  }
  return hull.map((point, i) => {
    const a = normal(hull[(i + hull.length - 1) % hull.length], point)
    const b = normal(point, hull[(i + 1) % hull.length])
    const length = Math.hypot(a.x + b.x, a.y + b.y) || 1
    const direction = { x: (a.x + b.x) / length, y: (a.y + b.y) / length }
    const miter =
      distance / Math.max(0.3, direction.x * a.x + direction.y * a.y)
    return {
      x: point.x + direction.x * miter,
      y: point.y + direction.y * miter,
    }
  })
}

function windowToScreen({ x, y }) {
  return { x: x + window.screenX, y: y + window.screenY }
}

function screenToWindow({ x, y }) {
  return { x: x - window.screenX, y: y - window.screenY }
}
