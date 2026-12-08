const preview = document.querySelector('#preview')
const status = document.querySelector('#status')
const toggle = document.querySelector('#toggle')
const base = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304'
let detector, stream, animation, lastSeen, lastTime, candidate, repeats, stable, sequence, cycles, side
let cameraRequest = 0
let tracking, means
let handOwner, lastAlert = -Infinity
const banner = document.querySelector('#sos-alert')
const levelLabels = ['L0 NORMAL','L1 OBSERVASI','L2 KANDIDAT SOS','L3 POLA TERKONFIRMASI','L4 SOS ALERT']
function gestureLevel(now) {
  const count = windowMs => cycles.filter(time => now-time <= windowMs).length
  return count(10000)>=5 ? 4 : count(10000)>=3 ? 3 : count(8000)>=2 ? 2 : count(6000)>=1 ? 1 : 0
}
const labels = ['Terbuka','Terkepal','Transisi']
const box = document.querySelector('#box')
function reset() {
  candidate = stable = side = ''
  repeats = sequence = 0
  cycles = []
  handOwner = undefined
}
function stop() {
  cameraRequest++
  toggle.disabled = false
  tracking?.resetWaves()
  preview.classList.remove('live')
  box.hidden = true
  banner.hidden = true
  lastAlert = -Infinity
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
      void tracking?.people(preview,stream)
      tracking?.wave(preview,now)
      if (!detector || !means) {
        tracking?.renderLevels()
        animation = requestAnimationFrame(tick)
        return
      }
      const result = detector.detectForVideo(preview, now)
      const points = result.worldLandmarks[0]
      if (now - lastSeen > 650) reset()
      let level = 0
      if (points) {
        const coords = result.landmarks[0]
        const owner = tracking?.personAt(coords[0],now)
        const hand = result.handedness[0]?.[0]?.categoryName
        if (owner !== handOwner || (side && side !== hand)) reset()
        handOwner = owner
        side = hand
        lastSeen = now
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
        level = gestureLevel(now)
        status.textContent = levelLabels[level] + ' · ' + (stable || 'Membaca tangan') + ' · ' + cycles.length + '/5 siklus'
        box.classList.toggle('alert', level >= 2)
        if (level === 4 && now-lastAlert >= 60000) lastAlert = now
      } else { box.hidden = true; status.textContent = 'Mencari tangan' }
      tracking?.renderLevels(handOwner,level,levelLabels[level])
      banner.hidden = now-lastAlert > 3000
    }
    animation = requestAnimationFrame(tick)
  } catch (error) { stop(); status.textContent = 'Deteksi terhenti · ' + error.message }
}
function cameraError(error) {
  switch (error.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Izin kamera belum diberikan. Buka pengaturan situs di browser, pilih Izinkan untuk Kamera, lalu tekan Buka kamera lagi.'
    case 'NotFoundError':
      return 'Kamera tidak ditemukan. Sambungkan kamera atau coba perangkat lain.'
    case 'NotReadableError':
    case 'AbortError':
      return 'Kamera tidak bisa digunakan. Tutup aplikasi lain yang memakai kamera dan periksa izin kamera di pengaturan perangkat.'
    default:
      return 'Gagal membuka kamera. Tekan Buka kamera untuk mencoba lagi.'
  }
}

toggle.onclick = async () => {
  if (stream) return stop()
  const request = ++cameraRequest
  toggle.disabled = true
  status.textContent = 'Menunggu izin kamera dari browser…'
  let loadingModel = false
  try {
    if (location.protocol === 'file:' || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      status.textContent = 'Buka SOS Watch lewat alamat HTTPS atau localhost di browser untuk memakai kamera.'
      return
    }
    const policy = document.permissionsPolicy ?? document.featurePolicy
    if (policy?.allowsFeature('camera') === false) {
      status.textContent = 'Halaman ini memblokir kamera. Buka alamat SOS Watch langsung di tab browser.'
      return
    }
    const grantedStream = await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}})
    if (request !== cameraRequest) {
      grantedStream.getTracks().forEach(track => track.stop())
      return
    }
    stream = grantedStream
    stream.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
      if (stream !== grantedStream) return
      stop()
      status.textContent = 'Akses kamera terputus. Periksa izin, lalu buka kamera lagi.'
    }, {once:true}))
    preview.srcObject = stream
    preview.muted = true
    await preview.play()
    if (request !== cameraRequest) return
    preview.classList.add('live')
    toggle.disabled = false
    toggle.textContent = 'Matikan kamera'
    loadingModel = true
    status.textContent = 'Kamera aktif. Memuat model deteksi…'
    reset()
    lastTime = -1
    lastSeen = 0
    void import('./people.mjs?v=phase4').then(module => {
      if (request !== cameraRequest) return
      tracking = module
      void tracking.loadPose(base)
    }).catch(error => {
      if (request === cameraRequest) document.querySelector('#yolo-status').textContent = 'Skrip YOLO gagal dimuat. Muat ulang halaman untuk mencoba lagi.'
      console.warn(error)
    })
    tick()
    if (!means) means = (await import('./pose-model.mjs')).default
    if (request !== cameraRequest) return
    if (!detector) {
      const {FilesetResolver, HandLandmarker} = await import(base + '/+esm')
      detector = await HandLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(base + '/wasm'), {
        baseOptions:{modelAssetPath:'./models/hand_landmarker.task'}, runningMode:'VIDEO', numHands:1
      })
    }
  } catch (error) {
    if (request !== cameraRequest) return
    if (loadingModel) {
      status.textContent = 'Kamera aktif. Deteksi jari gagal dimuat.'
      console.warn(error)
      return
    }
    stop()
    status.textContent = cameraError(error)
  } finally {
    if (request === cameraRequest) toggle.disabled = false
  }
}
window.addEventListener('pagehide', stop)
