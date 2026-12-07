const preview = document.querySelector('#preview')
const status = document.querySelector('#status')
const toggle = document.querySelector('#toggle')
const base = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304'
let detector, stream, animation, lastSeen, lastTime, candidate, repeats, stable, sequence, cycles, side
function reset() {
  candidate = stable = side = ''
  repeats = sequence = 0
  cycles = []
}
function stop() {
  cancelAnimationFrame(animation)
  stream?.getTracks().forEach(track => track.stop())
  stream = preview.srcObject = null
  toggle.textContent = 'Buka kamera'
  status.textContent = 'Kamera mati'
  reset()
}
function tick() {
  if (!stream) return
  try {
    if (preview.readyState >= 2 && lastTime !== preview.currentTime) {
      lastTime = preview.currentTime
      const now = performance.now()
      const result = detector.detectForVideo(preview, now)
      const points = result.worldLandmarks[0]
      if (now - lastSeen > 650) reset()
      if (points) {
        const hand = result.handedness[0]?.[0]?.categoryName
        if (side && side !== hand) reset()
        side = hand
        lastSeen = now
        const distance = index => Math.hypot(...['x','y','z'].map(axis => points[index][axis] - points[0][axis]))
        const extended = [8,12,16,20].filter(index => distance(index) > 1.18 * distance(index-2)).length
        const pose = extended === 4 ? 'Terbuka' : extended <= 1 ? 'Terkepal' : 'Transisi'
        repeats = candidate === pose ? repeats + 1 : 1
        candidate = pose
        cycles = cycles.filter(time => now-time <= 10000)
        if (repeats >= 3 && pose !== stable) {
          stable = pose
          if (pose === 'Terkepal') {
            if (sequence === 2) cycles.push(now)
            sequence = 1
          } else if (pose === 'Terbuka' && sequence === 1) sequence = 2
        }
        status.textContent = cycles.length >= 5 ? 'SOS terdeteksi · periksa situasi' : (stable || 'Membaca tangan') + ' · ' + cycles.length + '/5 siklus'
      } else status.textContent = 'Mencari tangan'
    }
    animation = requestAnimationFrame(tick)
  } catch (error) { stop(); status.textContent = 'Deteksi terhenti · ' + error.message }
}
toggle.onclick = async () => {
  if (stream) return stop()
  toggle.disabled = true
  status.textContent = 'Memuat detektor dan meminta akses kamera…'
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Error('Buka melalui HTTPS atau localhost.')
    if (!detector) {
      const {FilesetResolver, HandLandmarker} = await import(base + '/+esm')
      detector = await HandLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(base + '/wasm'), {
        baseOptions:{modelAssetPath:'./models/hand_landmarker.task'}, runningMode:'VIDEO', numHands:1
      })
    }
    stream = await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}})
    preview.srcObject = stream
    await preview.play()
    reset()
    lastTime = -1
    lastSeen = 0
    toggle.textContent = 'Matikan kamera'
    tick()
  } catch (error) { stop(); status.textContent = 'Gagal membuka kamera · ' + error.message }
  finally { toggle.disabled = false }
}
window.addEventListener('pagehide', stop)
