// A password for a folder. It hides the folder's notebooks everywhere in the app
// until the password is typed; it is a door, not encryption, so the files in the
// person's own Drive stay readable to whoever can open that Drive. Only a salted,
// slow hash is stored, never the password.
const ROUNDS=600000,hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join(''),bytes=h=>Uint8Array.from(h.match(/../g),x=>parseInt(x,16));
async function derive(password,salt,rounds){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password.normalize('NFKC')),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytes(salt),iterations:rounds},key,256));}
export function cleanLock(lock){if(lock===null)return null;if(!lock||!/^[a-f0-9]{32}$/.test(lock.salt)||!/^[a-f0-9]{64}$/.test(lock.hash)||!Number.isSafeInteger(lock.rounds)||lock.rounds<100000||lock.rounds>5000000)throw Error('Invalid folder password record');return {salt:lock.salt,rounds:lock.rounds,hash:lock.hash};}
export async function makeLock(password,rounds=ROUNDS){if(typeof password!=='string'||password.length<4)throw Error('Use at least 4 characters.');const salt=hex(crypto.getRandomValues(new Uint8Array(16)));return {salt,rounds,hash:await derive(password,salt,rounds)};}
/** Which locked folders are open right now. Forgotten when the app closes. */
export class FolderLocks{
 constructor(){this.locks=new Map();this.gone=new Map();this.open=new Map();}
 /** A folder made before signing in stands in two lists. Where the account's, the later one, has it deleted with a password, that password counts. */
 update(folders){this.gone=new Map(folders.filter(f=>f.lock&&f.deleted).map(f=>[f.id,f]));const last=new Map(folders.map(f=>[f.id,f]));this.locks=new Map(folders.filter(f=>f.lock&&!f.deleted&&last.get(f.id)!==this.gone.get(f.id)).map(f=>[f.id,f.lock]));}
 /** The deleted folder that still shuts this notebook in Trash, or null. */
 shutInTrash(doc){const f=doc?.trashed?this.gone.get(doc.folderId):null;return f&&this.open.get(f.id)!==f.lock.hash?f:null;}
 locked(id){const lock=this.locks.get(id);return !!lock&&this.open.get(id)!==lock.hash;}
 async check(id,password){const lock=this.locks.get(id)||this.gone.get(id)?.lock;return !!lock&&await derive(password,lock.salt,lock.rounds)===lock.hash;}
 async unlock(id,password){if(!await this.check(id,password))return false;this.open.set(id,(this.locks.get(id)||this.gone.get(id).lock).hash);return true;}
 opened(id,lock){this.locks.set(id,lock);this.open.set(id,lock.hash);}
 close(id){this.open.delete(id);}
}
