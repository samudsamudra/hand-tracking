let session, runtime, busy=false, last=0, failed=false
const surface=document.createElement('canvas')
surface.width=surface.height=640
const layer=()=>document.querySelector('#people')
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
      box.textContent='Orang '+Math.round(score*100)+'%'
      Object.assign(box.style,{position:'absolute',border:'1px solid #dac6a5',color:'#ffe2aa',fontSize:'12px',left:left/width*100+'%',top:top/height*100+'%',width:(right-left)/width*100+'%',height:(bottom-top)/height*100+'%'})
      boxes.push(box)
    }
    layer().replaceChildren(...boxes)
  }catch(error){failed=true;document.querySelector('#yolo-status').textContent='Deteksi orang tidak tersedia. Muat ulang untuk mencoba lagi.';console.warn(error)}
  finally{busy=false;last=performance.now()}
}
