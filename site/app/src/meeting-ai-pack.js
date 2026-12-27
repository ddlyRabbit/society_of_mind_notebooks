// The web app has no AI. Meetings are recorded here; the installed apps write
// the transcript and summary.
export const RECORDS_ONLY=Object.freeze({ready:true,available:true,recordsOnly:true,textAvailable:false,textState:'app',modelIds:[],downloadRequired:false});
export const getMeetingAIStatus=async()=>RECORDS_ONLY;
const none=async()=>{throw Error('Use the Notebooks app for this.');};
export {none as installMeetingAI,none as withMeetingText,none as installSpeech,none as summarizeMeetingAI};
export const speechState=async()=>({possible:false,reason:''}),probeText=async()=>({available:false,reason:''});
