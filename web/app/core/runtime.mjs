import * as ort from '../vendor/ort/ort.wasm.min.mjs'
ort.env.wasm.wasmPaths = new URL('../vendor/ort/',import.meta.url).href
ort.env.wasm.numThreads = 1
ort.env.wasm.proxy = false
export {ort}
export async function session(name,options={executionProviders:['wasm']}){
 const r=await fetch(new URL('../models/'+name,import.meta.url))
 if(!r.ok)throw Error('Offline model missing: '+name)
 return ort.InferenceSession.create(new Uint8Array(await r.arrayBuffer()),options)
}
