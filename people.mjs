let session, runtime, busy=false, last=0, failed=false
const surface=document.createElement('canvas')
surface.width=surface.height=640
const layer=()=>document.querySelector('#people')
let previous=null, poseDetector, poseLoading=false, poseFailed=false, poseTime=0
export function resetWaves(){previous=null;poseTime=0}
export async function loadPose(base){
  if(poseDetector || poseLoading || poseFailed)return
  poseLoading=true
  try{
    const {FilesetResolver,PoseLandmarker}=await import(base+'/+esm')
    poseDetector=await PoseLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(base+'/wasm'),{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'},runningMode:'VIDEO',numPoses:3})
  }catch(error){poseFailed=true;document.querySelector('#yolo-status').textContent='Deteksi lambaian tidak tersedia.'}
  finally{poseLoading=false}
}
export function wave(video,now){
  if(!poseDetector || now-poseTime<100)return
  poseTime=now
  const poses=poseDetector.detectForVideo(video,now).landmarks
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
        box.textContent='KANDIDAT SOS · LAMBAIAN'
        box.style.border='3px solid #ff5559'
        box.style.color='#fff'
        box.style.textShadow='0 1px 4px black'
        box.style.background='linear-gradient(#9d2029 0 20px,transparent 20px)'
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
    for(let offset=0;offset<values.length;offset+=6){
      const [left,top,right,bottom,score,label]=values.subarray(offset,offset+6)
      if(label!==0 || score<.45)continue
      const box=document.createElement('span')
      Object.assign(box.dataset,{left:left/width,top:top/height,width:(right-left)/width,height:(bottom-top)/height,time:performance.now()})
      box.textContent='Orang '+Math.round(score*100)+'%'
      Object.assign(box.style,{position:'absolute',border:'1px solid #dac6a5',color:'#ffe2aa',fontSize:'12px',left:left/width*100+'%',top:top/height*100+'%',width:(right-left)/width*100+'%',height:(bottom-top)/height*100+'%'})
      boxes.push(box)
    }
    layer().replaceChildren(...boxes)
  }catch(error){failed=true;document.querySelector('#yolo-status').textContent='Deteksi orang tidak tersedia. Muat ulang untuk mencoba lagi.';console.warn(error)}
  finally{busy=false;last=performance.now()}
}
