// When an open window looks for what other devices did. Every half minute while someone is there, and every five minutes
// once nobody has touched it for a while and nothing has come in. All people share one allowance at Google.
// A look by the clock begins with one small question, and only a yes leads to a look at the whole workspace.
// APART is a little under two rounds, or a look would just miss its minute and wait for the round after.
export const OFTEN=30000,APART=55000,AWAY=3*60000,SELDOM=5*60000;
export class DriveNews{
 // ask(account): false when nobody else changed anything.
 constructor({ask,now=()=>Date.now()}){this.ask=ask;this.now=now;this.looked=this.asked=-Infinity;this.touched=now();}
 /** Someone used this window. True when they had been away, so that it looks at once. */
 touch(){const back=this.away;this.touched=this.now();return back;}
 get away(){return this.now()-this.touched>=AWAY;}
 /** A whole look begins. */
 look(){this.looked=this.now();}
 /** Something came from another device: whoever watches it arrive here wants the next bit soon too. */
 came(){this.touched=this.now();}
 /** Is a whole look due? ticking: by the clock, and not because someone came back to the window. */
 async due(account,{ticking=false}={}){
  if(ticking&&this.away&&this.now()-this.asked<SELDOM)return false;this.asked=this.now();
  if(account)try{if(await this.ask(account)===false)return false;}catch{/* the whole look finds out what is wrong, and says so */}
  return !ticking||this.now()-this.looked>=APART;
 }
}
