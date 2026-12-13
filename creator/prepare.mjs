import {FaceLandmarker,ImageSegmenter,FilesetResolver} from '../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs'
let face,segmenter
const url=s=>new URL('../'+s,import.meta.url).href
export async function prepare(file){
 if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>20*1024*1024)throw Error('Use a PNG, JPEG or WebP under 20 MB.')
 const img=new Image(),src=URL.createObjectURL(file)
 try{img.src=src;await img.decode()}finally{URL.revokeObjectURL(src)}
 if(img.height/img.width>2.5||img.width/img.height>2.5)throw Error('Crop your portrait closer to the face.')
 const w=540,h=Math.round(img.height*w/img.width),T=window.TAS
 const runtime=await FilesetResolver.forVisionTasks(url('node_modules/@mediapipe/tasks-vision/wasm'))
 face??=await FaceLandmarker.createFromOptions(runtime,{baseOptions:{modelAssetPath:url('.cache/face.task')},runningMode:'IMAGE',numFaces:2})
 const faces=face.detect(img).faceLandmarks
 if(faces.length!==1)throw Error('Use a clear, front-facing photo of one person.')
 const pts=T.rig.fromMesh(faces[0],w,h),ext=pts.ext
 const {ring}=T.lips.refine(img,w,h,ext.lipInner,ext.lipOuter)
 ext.lipInner=ring;pts.mouthTop=ring[5];pts.mouthBot=ring[15]
 let cut
 if(T.matte.hasAlpha(img)){
  cut=document.createElement('canvas')
  const scale=Math.min(1,1400/Math.max(img.width,img.height))
  cut.width=img.width*scale;cut.height=img.height*scale
  cut.getContext('2d').drawImage(img,0,0,cut.width,cut.height)
 }else{
  segmenter??=await ImageSegmenter.createFromOptions(runtime,{baseOptions:{modelAssetPath:url('.cache/person.tflite')},runningMode:'IMAGE',outputConfidenceMasks:true})
  const result=segmenter.segment(img)
  try{
   const bg=result.confidenceMasks[0],geo=T.rig.derive(pts,1)
   cut=T.matte.cut(img,{w:bg.width,h:bg.height,data:bg.getAsFloat32Array().map(x=>1-x)},{x:geo.midEye.x/w,y:geo.midEye.y/h})
  }finally{result.close()}
 }
 return {pts,h,png:cut.toDataURL().split(',')[1]}
}
