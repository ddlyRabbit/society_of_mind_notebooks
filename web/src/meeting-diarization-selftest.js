import {exclusiveSpeaker} from './meeting-diarization-assignment.js';
import {decodePCM16,GGML_SELFTEST} from './meeting-ggml-selftest.js';
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
export async function getDiarSelftest(signal,fetchPublic=globalThis.fetch.bind(globalThis)){const r=await fetchPublic(new URL('../vendor/meeting-asr/diar-selftest-en.pcm',import.meta.url),{credentials:'omit',referrerPolicy:'no-referrer',signal});if(!r.ok)throw Error('Local speaker selftest sample unavailable');const b=new Uint8Array(await r.arrayBuffer());if(b.length!==GGML_SELFTEST.bytes||hex(new Uint8Array(await crypto.subtle.digest('SHA-256',b)))!==GGML_SELFTEST.sha256)throw Error('Local speaker selftest sample integrity failed');return decodePCM16(b);}
export async function runDiarSelftest(model,speech){const quiet=await model.run(new Float32Array(16000));if(quiet.length)throw Error('Local speaker selftest silently assigned non-speech');const actual=await model.run(speech);let supported=false;
 for(const a of actual){if(a.endMs-a.startMs>=1000&&exclusiveSpeaker(actual,a.startMs,a.endMs)===a.slot){supported=true;break;}}
 if(!supported)throw Error('Local speaker selftest did not identify a genuinely supported single activity interval');
 return {selftest:true,quietIntervals:quiet.length,speechIntervals:actual.length};
}
