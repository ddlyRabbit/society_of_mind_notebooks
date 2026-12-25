// Per-section speaker roster. No voiceprint or cross-meeting identity.
// A stored legacy label is never silently promoted to a person.
import {normalizeText,validId} from './meeting-model.js';
export const SPEAKERS='meetingSpeakers';
export function speakerName(value){const name=normalizeText(value,40);if(!name||/^unknown(?: speaker)?$|^unassigned$/i.test(name))throw Error('Enter a speaker name or use Unassigned');return name;}
export function rosterEntries(records={}){return Object.entries(records[SPEAKERS]||{}).filter(([id,r])=>r?.speakerId===id&&typeof r.speakerName==='string'&&r.speakerName.trim()).map(([id,r])=>({...r,id})).sort((a,b)=>(a.createdAt||0)-(b.createdAt||0)||a.id.localeCompare(b.id));}
export function nextSpeakerName(records={}){const used=new Set(rosterEntries(records).map(r=>r.speakerName.toLocaleLowerCase()));let n=1;while(used.has('speaker '+n))n++;return 'Speaker '+n;}
export function rosterRecord(id,name,createdAt=Date.now()){return {speakerId:validId(id),speakerName:speakerName(name),createdAt};}
export function legacySpeakerLabel(segment){const name=normalizeText(segment?.speakerLabel||segment?.speakerName||segment?.speaker,40);return !segment?.speakerId&&name&&!/^unknown(?: speaker)?$|^unassigned$/i.test(name)?name:null;}
export function resolvedSpeaker(segment,records={}){if(segment?.speakerId){const row=records[SPEAKERS]?.[segment.speakerId];return row?.speakerId===segment.speakerId&&typeof row.speakerName==='string'&&row.speakerName.trim()?row.speakerName:'Unknown speaker';}return legacySpeakerLabel(segment)||'Unknown speaker';}
export function speakerEvidenceLabel(item,records={},recordingId){const seg=records.meetingTranscript?.[item?.id];if(!seg||seg.recordingId!==recordingId||item?.source&&item.source!=='transcript')return null;return resolvedSpeaker(seg,records);}
export const speakerIdentity=segment=>JSON.stringify([segment?.speakerId||null,legacySpeakerLabel(segment)]);
export function assignmentFor(segment,id,records){if(id&&!rosterEntries(records).some(r=>r.id===id))throw Error('Selected speaker is not in this meeting');const {speakerId,speakerLabel,speakerName,...rest}=segment;return {...rest,speaker:'Unknown speaker',speakerSuggested:false,...(id?{speakerId:validId(id)}:{})};}
