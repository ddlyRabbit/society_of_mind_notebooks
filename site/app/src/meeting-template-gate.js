// UI prerequisite only. Capability and verified public model bytes belong to
// meeting-ai-pack.js; no model selection, download or notebook mutation here.
const TYPES=new Set(['meeting','voice','lecture','interview']);
import {isTextModel} from './text-models.js';
export const requiresMeetingAI=type=>TYPES.has(type);
export function packIsReady(status){return status?.available===true&&status.ready===true&&Array.isArray(status.modelIds)&&status.modelIds.length===2&&status.modelIds.every(id=>typeof id==='string'&&id.length>0)&&new Set(status.modelIds).size===2&&status.modelIds.some(isTextModel)&&status.modelIds.some(id=>id==='web-thewhisper-turbo-q5_0'||id==='native-thewhisper-turbo-q5_0')&&Array.isArray(status.requiredModelIds)&&status.requiredModelIds.length===2&&status.requiredModelIds.includes('thewhisper-turbo')&&status.requiredModelIds.some(id=>isTextModel(id)&&status.modelIds.includes(id))&&Array.isArray(status.verifiedModelIds)&&status.verifiedModelIds.length===2&&status.modelIds.every(id=>status.verifiedModelIds.includes(id));}
export class MeetingTemplateGate {
 constructor({load=()=>import('./meeting-ai-pack.js'),authorize=async()=>{},signal}={}){this.load=load;this.authorize=authorize;this.signal=signal;this.active=null;this.module=null;}
 async assert(){if(this.signal?.aborted)throw new DOMException('Meeting template selection cancelled','AbortError');await this.authorize();if(this.signal?.aborted)throw new DOMException('Meeting template selection cancelled','AbortError');}
 async api(){await this.assert();if(!this.module)this.module=await this.load();await this.assert();return this.module;}
 async status(){const api=await this.api(),result=await api.getMeetingAIStatus({signal:this.signal});await this.assert();return result;}
 async install(onProgress=()=>{}){if(this.active)throw Error('Meeting AI download already in progress');const run=(async()=>{const api=await this.api();const before=await this.status();if(packIsReady(before))return before;if(!before?.available||!before.downloadRequired)throw Error(before?.reason||'Meeting AI is not available on this device.');const result=await api.installMeetingAI({signal:this.signal,onProgress:p=>{if(!this.signal?.aborted)onProgress(p);}});await this.assert();if(!packIsReady(result))throw Error(result?.reason||'Both verified meeting AI models are required.');return this.verify();})();this.active=run;try{return await run;}finally{if(this.active===run)this.active=null;}}
 async verify(){const result=await this.status();if(!packIsReady(result))throw Error(result?.reason||'Both verified meeting AI models are not ready.');return result;}
}
