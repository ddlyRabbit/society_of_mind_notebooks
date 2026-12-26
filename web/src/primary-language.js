// One device-wide language for meeting transcripts and summaries.
export const LANGUAGES=Object.freeze([
 ['en','English','English'],['hi','Hindi','हिन्दी'],['es','Spanish','Español'],['fr','French','Français'],
 ['de','German','Deutsch'],['pt','Portuguese','Português'],['it','Italian','Italiano'],['nl','Dutch','Nederlands'],
 ['ru','Russian','Русский'],['ar','Arabic','العربية'],['tr','Turkish','Türkçe'],['id','Indonesian','Bahasa Indonesia'],
 ['ja','Japanese','日本語'],['ko','Korean','한국어'],['zh','Chinese','中文']
].map(([code,name,label])=>Object.freeze({code,name,label})));
const KEY='som-primary-language';
const known=code=>LANGUAGES.some(l=>l.code===code);
export const languageName=code=>LANGUAGES.find(l=>l.code===code)?.name||'English';
const stored=()=>{try{const v=localStorage.getItem(KEY);return known(v)?v:null;}catch{return null;}};
export const hasPrimaryLanguage=()=>stored()!==null;
export const suggestedLanguage=()=>{const code=String(globalThis.navigator?.language||'en').slice(0,2).toLowerCase();return known(code)?code:'en';};
export const primaryLanguage=()=>stored()||suggestedLanguage();
export function setPrimaryLanguage(code){if(!known(code))throw Error('Unsupported language');localStorage.setItem(KEY,code);return code;}
