import {FaceLandmarker,ImageSegmenter,FilesetResolver} from '../vendor/mp/vision_bundle.mjs'
let face,segmenter,fileset
const url=s=>new URL('../'+s,import.meta.url).href
const runtime=()=>fileset??=FilesetResolver.forVisionTasks(url('vendor/mp/wasm'))
const cpu=name=>({modelAssetPath:url('models/'+name),delegate:'CPU'})
export async function cutPortrait(img,pts,h){
 const T=window.TAS
 if(!segmenter)segmenter=await ImageSegmenter.createFromOptions(await runtime(),{baseOptions:cpu('person.tflite'),runningMode:'IMAGE',outputConfidenceMasks:true})
 // Bound inference and mask memory even for full-resolution phone photos.
 const source=document.createElement('canvas')
 const k=Math.min(1,1400/Math.max(img.width,img.height))
 source.width=Math.round(img.width*k);source.height=Math.round(img.height*k)
 const ctx=source.getContext('2d',{alpha:true,willReadFrequently:true})
 ctx.imageSmoothingQuality='high'
 ctx.drawImage(img,0,0,source.width,source.height)
 const result=segmenter.segment(source)
 try{
  const bg=result.confidenceMasks[0],geo=T.rig.derive(pts,1)
  const cut=T.matte.cut(source,{w:bg.width,h:bg.height,data:bg.getAsFloat32Array().map(x=>1-x)},{x:geo.midEye.x/540,y:geo.midEye.y/h})
  if(!T.matte.hasAlpha(cut))throw Error('The person could not be isolated. Choose a portrait with some space around the head and shoulders.')
  return {pts,h,png:cut.toDataURL('image/png').split(',')[1],matte:1}
 }finally{result.close()}
}
export async function prepare(file){
 if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>20*1024*1024)throw Error('Use a PNG, JPEG or WebP under 20 MB.')
 const img=new Image(),src=URL.createObjectURL(file)
 try{img.src=src;await img.decode()}finally{URL.revokeObjectURL(src)}
 if(img.height/img.width>2.5||img.width/img.height>2.5)throw Error('Crop your portrait closer to the face.')
 const w=540,h=Math.round(img.height*w/img.width),T=window.TAS
 if(!face)face=await FaceLandmarker.createFromOptions(await runtime(),{baseOptions:cpu('face.task'),runningMode:'IMAGE',numFaces:2})
 const faces=face.detect(img).faceLandmarks
 if(faces.length!==1)throw Error('Use a clear, front-facing photo of one person.')
 const pts=T.rig.fromMesh(faces[0],w,h),ext=pts.ext
 const {ring}=T.lips.refine(img,w,h,ext.lipInner,ext.lipOuter)
 ext.lipInner=ring;pts.mouthTop=ring[5];pts.mouthBot=ring[15]
 return cutPortrait(img,pts,h)
}
