let session, runtime, busy=false, last=0, failed=false
const surface=document.createElement('canvas')
surface.width=surface.height=640
const layer=()=>document.querySelector('#people')
let nextId = 1
let activeLevel = []
export function personAt(point, now) {
  const matches = [...layer().children].filter(box => {
    const [left, top, width, height, time] = geometry(box)
    return now-time <= 1800 && point.x >= left-width*.08 && point.x <= left+width*1.08 &&
      point.y >= top-height*.08 && point.y <= top+height*1.08
  })
  return matches.sort((first, second) => first.dataset.width*first.dataset.height-second.dataset.width*second.dataset.height)[0]?.dataset.id
}
function geometry(box) {
  return ['left','top','width','height','time'].map(key => Number(box.dataset[key]))
}
function overlap(first, second) {
  const [left,top,width,height] = geometry(first)
  const [otherLeft,otherTop,otherWidth,otherHeight] = geometry(second)
  const intersection = Math.max(0,Math.min(left+width,otherLeft+otherWidth)-Math.max(left,otherLeft)) *
    Math.max(0,Math.min(top+height,otherTop+otherHeight)-Math.max(top,otherTop))
  return intersection/(width*height+otherWidth*otherHeight-intersection)
}
export function renderLevels(personId, level, label) {
  activeLevel = [personId, level, label]
  for (const box of layer().children) {
    const matched = personId === box.dataset.id
    const highlighted = matched && level >= 2
    const waving = Number(box.dataset.waveUntil) > performance.now()
    box.classList.toggle('candidate', highlighted || waving)
    box.textContent = 'ID '+box.dataset.id+' · Orang '+box.dataset.score+'%' +
      (highlighted ? ' · '+label : waving ? ' · L2 KANDIDAT SOS · LAMBAIAN' : '')
  }
}
let previous=null, poseDetector, poseLoading=false, poseFailed=false, poseTime=0
export function resetWaves(){previous=null;poseTime=0;activeLevel=[]}
export async function loadPose(base){
  if(poseDetector || poseLoading || poseFailed)return
  poseLoading=true
  try{
    const {FilesetResolver,PoseLandmarker}=await import(base+'/+esm')
    poseDetector=await PoseLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(base+'/wasm'),{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'},runningMode:'VIDEO',numPoses:3})
  }catch(error){poseFailed=true;document.querySelector('#pose-status').textContent='Deteksi lambaian tidak tersedia.'}
  finally{poseLoading=false}
}
export function wave(video,now){
  if(!poseDetector || now-poseTime<100)return
  poseTime=now
  let poses
  try {
    poses=poseDetector.detectForVideo(video,now).landmarks
  } catch (error) {
    poseDetector=null
    poseFailed=true
    document.querySelector('#pose-status').textContent='Deteksi lambaian terhenti.'
    console.warn(error)
    return
  }
  const boxes=[...layer().children]
  let next=null
  for(const box of boxes){
    const {left,top,width,height}=box.dataset
    if(now-Number(box.dataset.time)>1800)continue
    const inside=point=>point.x>=+left && point.x<=+left+(+width) && point.y>=+top && point.y<=+top+(+height)
    const matches=poses.filter(points=>inside(points[11]) && inside(points[12]))
    if(matches.length!==1)continue
    const points=matches[0]
    for(const [shoulder,wrist] of [[11,15],[12,16]]){
      const arm=points[shoulder],hand=points[wrist]
      if(Math.min(arm.visibility,hand.visibility)<.55 || hand.y>=arm.y-height*.035)continue
      const pos=(hand.x-arm.x)/width
      const same=previous && previous.wrist===wrist && now-previous.time<500 && Math.abs(previous.left-left)<width*.2 && Math.abs(previous.top-top)<height*.15
      const state=same?previous:{anchor:pos,direction:0,turns:0,start:now,until:0}
      if(now-state.start>2400){state.turns=0;state.direction=0;state.anchor=pos;state.start=now}
      const delta=pos-state.anchor
      if(Math.abs(delta)>.13){
        const direction=Math.sign(delta)
        if(state.direction && state.direction!==direction)state.turns++
        state.direction=direction;state.anchor=pos
        if(state.turns>=2)state.until=now+1100
      }
      if(state.until>now){
        box.dataset.waveUntil = state.until
      }
      next=Object.assign(state,{left:+left,top:+top,wrist,time:now})
      break
    }
    if(next)break
  }
  previous=next
}
export async function people(video,stream){
  if(busy || failed || performance.now()-last<450) return
  busy=true
  try {
    if(!session){
      document.querySelector('#yolo-status').textContent='YOLO sedang memuat model orang…'
      runtime=await import('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.mjs')
      runtime.env.wasm.numThreads=1
      runtime.env.wasm.wasmPaths='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/'
      session=await runtime.InferenceSession.create('https://huggingface.co/onnx-community/yolov10n/resolve/main/onnx/model.onnx',{executionProviders:['wasm']})
    }
    if(video.srcObject!==stream)return
    const scale=640/Math.max(video.videoWidth,video.videoHeight)
    const width=Math.max(1,Math.round(video.videoWidth*scale)),height=Math.max(1,Math.round(video.videoHeight*scale))
    const ctx=surface.getContext('2d',{willReadFrequently:true})
    ctx.fillStyle='black'
    ctx.fillRect(0,0,640,640)
    ctx.drawImage(video,0,0,width,height)
    const pixels=ctx.getImageData(0,0,640,640).data
    const area=640*640, input=new Float32Array(area*3)
    for(let pixel=0;pixel<area;pixel++)for(let channel=0;channel<3;channel++)input[channel*area+pixel]=pixels[pixel*4+channel]/255
    const result=await session.run({images:new runtime.Tensor('float32',input,[1,3,640,640])})
    if(video.srcObject!==stream)return
    const values=result.output0.data
    const boxes=[]
    const available = new Set([...layer().children].filter(box => performance.now()-geometry(box)[4] <= 1800))
    for(let offset=0;offset<values.length;offset+=6){
      const [left,top,right,bottom,score,label]=values.subarray(offset,offset+6)
      if(label!==0 || score<.45 || right<=left || bottom<=top)continue
      const box=document.createElement('span')
      Object.assign(box.dataset,{left:left/width,top:top/height,width:(right-left)/width,height:(bottom-top)/height,time:performance.now()})
      const match = [...available].map(previous => ({previous, score:overlap(previous,box)}))
        .filter(candidate => candidate.score >= .35).sort((first,second) => second.score-first.score)[0]?.previous
      if (match) available.delete(match)
      box.dataset.id = match?.dataset.id ?? nextId++
      box.dataset.waveUntil = match?.dataset.waveUntil ?? 0
      box.dataset.score = Math.round(score*100)
      Object.assign(box.style,{left:left/width*100+'%',top:top/height*100+'%',width:(right-left)/width*100+'%',height:(bottom-top)/height*100+'%'})
      boxes.push(box)
    }
    layer().replaceChildren(...boxes)
    renderLevels(...activeLevel)
    document.querySelector('#yolo-status').textContent='YOLO aktif · '+boxes.length+' orang'
  }catch(error){failed=true;document.querySelector('#yolo-status').textContent='Deteksi orang tidak tersedia. Muat ulang untuk mencoba lagi.';console.warn(error)}
  finally{busy=false;last=performance.now()}
}
