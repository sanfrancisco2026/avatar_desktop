const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const run=(file,args)=>require('node:child_process').execFileSync(file,args,{stdio:'inherit',windowsHide:true})
if(process.platform!=='win32'||process.arch!=='x64')throw Error('Use Windows x64 and x64 Node.js')
process.chdir(__dirname)
fs.mkdirSync('.cache',{recursive:true})
function fetchAsset(name,url,sha){
 const file='.cache/'+name
 const valid=()=>fs.existsSync(file)&&crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')===sha
 if(valid())return
 console.log('Fetching '+name)
 run('curl.exe',['-fsSL','--retry','3',url,'-o',file])
 if(!valid())throw Error('Unexpected checksum for '+name)
}
// The Creator prepares these once. Only custom-voice players include them.
const openvoice='https://huggingface.co/moonbox-dev/OpenVoiceV2-ONNX/resolve/1be2e319a10a88ff2d268eb1ec2977740df729f2/int8/'
fetchAsset('openvoice-ref_encoder.onnx',openvoice+'ref_encoder.onnx','2e8b8b34c880b6f5759b31e7a8ee4ac0a5eeeca2362ec5d1270c10793703ad02')
fetchAsset('openvoice-converter.onnx',openvoice+'converter.onnx','17c254cb33ca437f192d80e3bdc9cfdde39620aeb995a472345352e393955b64')
fetchAsset('OpenVoice-LICENSE.txt','https://raw.githubusercontent.com/myshell-ai/OpenVoice/74a1d14/LICENSE','bb3541f421e6273d3a3e3dd5bdba2bd3b79a3c2eadca65cde9c62c2467903ac0')
// Match the Studio's local recognizer. Only the Creator downloads assets.
fetchAsset('whisper.zip','https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip','ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b')
fetchAsset('ggml-base-q5_1.bin','https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin','422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898')
const stt='.cache/stt'
fs.mkdirSync(stt,{recursive:true})
const files=require('fflate').unzipSync(fs.readFileSync('.cache/whisper.zip'),{
 filter:entry=>/^Release\/(whisper-cli\.exe|whisper\.dll|ggml(?:-[\w-]+)?\.dll)$/.test(entry.name)
})
for(const [name,bytes] of Object.entries(files)){
 const target=path.join(stt,path.basename(name))
 if(!fs.existsSync(target)||!fs.readFileSync(target).equals(bytes))fs.writeFileSync(target,bytes)
}
for(const dll of ['msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll','vcomp140.dll']){
 const src=path.join(process.env.SystemRoot,'System32',dll)
 if(!fs.existsSync(src))throw Error('Install the Microsoft Visual C++ x64 Redistributable, then reopen the Creator.')
 fs.copyFileSync(src,path.join(stt,dll))
}
const models='https://storage.googleapis.com/mediapipe-models/'
const ranker='https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2/resolve/a09144355adeed5f58c8ed011d209bf8ee5a1fec/'
fetchAsset('reranker.onnx',ranker+'onnx/model_quantized.onnx','e9d8ebf845c413e981c175bfe49a3bfa9b3dcce2a3ba54875ee5df5a58639fbe')
fetchAsset('reranker-vocab.txt',ranker+'vocab.txt','07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3')
fetchAsset('qa.onnx','https://huggingface.co/onnx-community/bert-base-uncased-squad2-ONNX/resolve/f48ba2156677a06eed56b16137d9260419aca6a8/onnx/model_quantized.onnx','a5ef0bd44e751508342913416cf0d221510671ae591223c4fafd0524c846f51e')
fetchAsset('MiniLM-LICENSE.txt','https://www.apache.org/licenses/LICENSE-2.0.txt','cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30')
const runtime='https://raw.githubusercontent.com/microsoft/onnxruntime/v1.22.0/'
fetchAsset('ORT-LICENSE.txt',runtime+'LICENSE','2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c')
fetchAsset('ORT-ThirdPartyNotices.txt',runtime+'ThirdPartyNotices.txt','e9e90971a8e75a9a8ac0c6412e29c1202d079998389915aa485f46c816c3b4cc')
fetchAsset('face.task',models+'face_landmarker/face_landmarker/float16/1/face_landmarker.task','64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff')
fetchAsset('person.tflite',models+'image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite','c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0')
fetchAsset('nsis.7z','https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis-3.0.4.1/nsis-3.0.4.1.7z','9877df902530f96357d13a7a31ae2b9df67f48b11ffc9a1700a7c961574ec5fa')
if(!fs.existsSync('.cache/nsis/Bin/makensis.exe'))run(require('7zip-bin').path7za,['x','-y','.cache/nsis.7z','-o.cache/nsis'])
const net=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319')
run(path.join(net,'csc.exe'),['/nologo','/out:.cache/Speech.exe','/reference:'+path.join(net,'WPF/System.Speech.dll'),'Speech.cs'])
require('electron')

// Only the creator needs Python. Never ship the crawler in a player.
fetchAsset('python.zip','https://www.python.org/ftp/python/3.13.12/python-3.13.12-embed-amd64.zip','76f238f606250c87c6beac75dccd35ee99070a13490555936abb6cb64ecce3d0')
if(!fs.existsSync('.cache/web-python/python.exe'))run(require('7zip-bin').path7za,['x','-y','.cache/python.zip','-o.cache/web-python'])
fs.writeFileSync('.cache/web-roots.pem',require('node:tls').rootCertificates.join('\n'))
