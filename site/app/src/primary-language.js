// What the languages that meetings are held in are called, and the one that every transcript and summary is written in:
// English, whatever is spoken and on every device.
const NAMES=Object.freeze({en:'English',hi:'Hindi',es:'Spanish',fr:'French',de:'German',pt:'Portuguese',it:'Italian',nl:'Dutch',ru:'Russian',ar:'Arabic',tr:'Turkish',id:'Indonesian',ja:'Japanese',ko:'Korean',zh:'Chinese'});
export const NOTES_LANGUAGE='en';
export const languageName=code=>NAMES[code]||'English';
/** Earlier versions asked for a language at the start. Whoever chose one was here before the welcome was. */
export const usedBeforeWelcome=()=>{try{return localStorage.getItem('som-primary-language')!==null;}catch{return false;}};
