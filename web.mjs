import means from './pose-model.mjs'
import {people,wave,loadPose,resetWaves} from './people.mjs'
const preview = document.querySelector('#preview')
const status = document.querySelector('#status')
const toggle = document.querySelector('#toggle')
const base = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304'
let detector, stream, animation, lastSeen, lastTime, candidate, repeats, stable, sequence, cycles, side
const labels = ['Terbuka','Terkepal','Transisi']
const box = document.querySelector('#box')
function reset() {
  candidate = stable = side = ''
  repeats = sequence = 0
  cycles = []
}
function stop() {
  resetWaves()
  preview.classList.remove('live')
  box.hidden = true
  document.querySelector('#people').replaceChildren()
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
      void people(preview,stream)
      wave(preview,now)
      const result = detector.detectForVideo(preview, now)
      const points = result.worldLandmarks[0]
      if (now - lastSeen > 650) reset()
      if (points) {
        const hand = result.handedness[0]?.[0]?.categoryName
        if (side && side !== hand) reset()
        side = hand
        lastSeen = now
        const coords = result.landmarks[0]
        const radius = index => Math.hypot((coords[index].x-coords[0].x)*preview.videoWidth,(coords[index].y-coords[0].y)*preview.videoHeight)
        const features = [4,8,12,16,20].map(index=>radius(index)/Math.max(.001,radius(index-2)))
        const scores = means.map(mean=>Math.hypot(...mean.map((value,index)=>value-features[index])))
        const pose = labels[scores.indexOf(Math.min(...scores))] || 'Transisi'
        const xs = coords.map(point=>point.x), ys = coords.map(point=>point.y)
        const left = Math.max(0,Math.min(...xs)-.015), top = Math.max(0,Math.min(...ys)-.015)
        Object.assign(box.style,{left:left*100+'%',top:top*100+'%',width:(Math.min(1,Math.max(...xs)+.015)-left)*100+'%',height:(Math.min(1,Math.max(...ys)+.015)-top)*100+'%'})
        box.hidden = false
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
        box.classList.toggle('alert', cycles.length >= 5)
      } else { box.hidden = true; status.textContent = 'Mencari tangan' }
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
    void loadPose(base)
    preview.classList.add('live')
    reset()
    lastTime = -1
    lastSeen = 0
    toggle.textContent = 'Matikan kamera'
    tick()
  } catch (error) { stop(); status.textContent = 'Gagal membuka kamera · ' + error.message }
  finally { toggle.disabled = false }
}
window.addEventListener('pagehide', stop)
