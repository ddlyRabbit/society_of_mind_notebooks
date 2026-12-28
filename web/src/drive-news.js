// Is there anything new in the person's Drive? Every half minute one small question, and a look at the whole workspace,
// which takes six, only when the answer is yes. All people share one allowance at Google, so this carries many more of them.
// APART is a little under two rounds, or a look would just miss its minute and wait for the round after.
export const OFTEN=30000,APART=55000,ANYWAY=30*60000;
export class DriveNews{
 // ask(mark,account): {news,mark}. Without a mark it only gives one, for how the Drive is right now.
 constructor({ask,now=()=>Date.now()}){this.ask=ask;this.now=now;this.account=null;this.mark=null;this.looked=-Infinity;}
 /**
  * Before a whole look. The mark is from before it, so what arrives meanwhile counts as new the next time. Call what this
  * returns with true once the look went well and Drive was all there was to look at.
  */
 async before(account){
  this.looked=this.now();const at=this.looked;let mark=null;if(account)try{mark=(await this.ask(null,account))?.mark||null;}catch{/* then the next look is a whole one again */}
  return good=>{if(at!==this.looked)return;this.account=good&&mark?account:null;this.mark=this.account?mark:null;};
 }
 /** Is a whole look due? ticking: by the clock, and not because someone came back to the window. */
 async due(account,{ticking=false}={}){
  const since=this.now()-this.looked;
  if(this.mark&&account&&this.account===account&&since<ANYWAY){
   try{const r=await this.ask(this.mark,account);if(r?.news===false){if(r.mark)this.mark=r.mark;return false;}}catch{/* the whole look finds out what is wrong, and says so */}
  }
  // A Drive that is busy with other things never makes this ask for more than it did before.
  return !ticking||since>=APART;
 }
}
