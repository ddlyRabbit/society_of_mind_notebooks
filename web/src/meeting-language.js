// Local language-neutral utterance boundaries. No language model or network
// is used here; each resulting clip is independently transcribed with auto
// language detection. This improves inter-utterance changes but does not
// promise perfect within-sentence code-switching.
export function splitSpeechUtterances(samples,{sampleRate=16000,maxSeconds=12,minQuietSeconds=.48,padSeconds=.12,overlapSeconds=.28}={}){
 if(!(samples instanceof Float32Array)||!Number.isInteger(sampleRate)||sampleRate<8000||sampleRate>48000||!samples.length||samples.length>sampleRate*301)throw Error('Invalid bounded speech clip');
 const frame=Math.max(1,Math.round(sampleRate*.02)),powers=[];
 for(let i=0;i<samples.length;i+=frame){let power=0,n=0;for(let j=i;j<Math.min(i+frame,samples.length);j++){const v=samples[j];if(!Number.isFinite(v))throw Error('Invalid PCM speech sample');power+=v*v;n++;}powers.push(Math.sqrt(power/n));}
 const sorted=[...powers].sort((a,b)=>a-b),noise=sorted[Math.floor(sorted.length*.15)]??0,threshold=Math.max(.0035,Math.min(.018,noise*2.5));
 const quietFrames=Math.ceil(minQuietSeconds*sampleRate/frame),pad=Math.round(padSeconds*sampleRate),max=Math.floor(maxSeconds*sampleRate),overlap=Math.round(overlapSeconds*sampleRate);
 const voiced=[];let start=-1,last=-1;
 for(let i=0;i<powers.length;i++){if(powers[i]>=threshold){if(start<0)start=i;last=i;}else if(start>=0&&i-last>=quietFrames){voiced.push([start*frame,Math.min(samples.length,(last+1)*frame)]);start=-1;last=-1;}}
 if(start>=0)voiced.push([start*frame,Math.min(samples.length,(last+1)*frame)]);
 // A very quiet recording may still be real speech; preserve its input and
 // let recognizer silence logic decide rather than dropping it on a VAD guess.
 if(!voiced.length)voiced.push([0,samples.length]);
 const result=[];
 function add(a,b){if(b<=a)return;result.push({offsetSamples:a,samples:samples.subarray(a,b)});}
 for(const [a,b] of voiced){let left=Math.max(0,a-pad),right=Math.min(samples.length,b+pad);
  while(right-left>max){let cut=left+max,best=cut,bestPower=Infinity; // prefer quiet boundary near the limit
   const from=Math.max(left+Math.floor(max*.72),cut-Math.round(sampleRate*.6));
   for(let i=Math.floor(from/frame);i<Math.floor(cut/frame);i++){if(powers[i]<bestPower){bestPower=powers[i];best=i*frame;}}
   if(bestPower<threshold&&best>left+sampleRate*.5)cut=best;
   add(left,cut);left=Math.max(left+1,cut-overlap);
  }add(left,right);
 }
 return result;
}
const sameText=(a,b)=>String(a||'').normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'')===String(b||'').normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');
export function mergeUtteranceSegments(existing,fresh,offsetSeconds=0,durationSeconds=Infinity){
 if(!Array.isArray(existing)||!Array.isArray(fresh)||!Number.isFinite(offsetSeconds)||offsetSeconds<0)throw Error('Invalid utterance timeline');
 const out=[...existing];
 for(const row of fresh){const text=String(row.text||'').trim(),start=Number(row.start),end=Number(row.end);if(!text||!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<start)continue;
  const next={...row,text,start:offsetSeconds+Math.min(durationSeconds,start),end:offsetSeconds+Math.min(durationSeconds,end)};
  if(next.end<=next.start)continue;
  const overlapping=out.filter(old=>next.start<old.end&&next.end>old.start);
  // Exact duplicated content in overlapped windows is suppressed only if the
  // timing actually overlaps; genuine repeated statements later are retained.
  if(overlapping.some(old=>sameText(old.text,next.text)))continue;
  if(overlapping.length){next.overlapUncertain=true;for(const old of overlapping){const i=out.indexOf(old);out[i]={...old,overlapUncertain:true};}}
  out.push(next);
 }
 return out.sort((a,b)=>a.start-b.start||a.end-b.end);
}

// Whisper's language token distribution is scored locally on the first decoder
// step. Never substitute a default English token if automatic detection fails.
export function chooseWhisperLanguage(logits,langToId){
 if(!(logits instanceof Float32Array||logits instanceof Float64Array)||!langToId||typeof langToId!=='object')throw Error('Automatic language detection unavailable');
 const list=[];for(const [tag,id] of Object.entries(langToId)){const match=/^<\|([a-z]{2,3})\|>$/.exec(tag);if(match&&Number.isSafeInteger(id)&&id>=0&&id<logits.length&&Number.isFinite(logits[id]))list.push({code:match[1],score:logits[id]});}
 if(!list.length)throw Error('Automatic language detection returned no supported language token');
 list.sort((a,b)=>b.score-a.score);const best=list[0],denominator=list.reduce((total,x)=>total+Math.exp(x.score-best.score),0);
 return {code:best.code,confidence:1/denominator,uncertain:1/denominator<.7};
}

export async function decodeWhisperUtterance(activePipeline,TensorClass,samples,pack){
 // Transformers.js 3.7.2 defaults to English when language is absent.
 // Explicitly score the exact multilingual Whisper model's language tokens,
 // using one encoder pass, then transcribe in that detected language.
 if(pack.languages==='English only')return {output:await activePipeline(samples,{return_timestamps:true}),language:null};
 const model=activePipeline.model,tokenizer=activePipeline.tokenizer,processor=activePipeline.processor,gen=model.generation_config||model.config;
 if(!TensorClass||typeof model._prepare_encoder_decoder_kwargs_for_generation!=='function'||!gen.lang_to_id)throw Error('Automatic language detection unavailable for the selected model');
 const features=await processor(samples),input=features.input_features;
 let encoderOutputs,decoder,ids,generated;
 try{
  const prepared=await model._prepare_encoder_decoder_kwargs_for_generation({inputs_tensor:input,model_inputs:{input_features:input},model_input_name:'input_features',generation_config:{guidance_scale:null}});
  encoderOutputs=prepared.encoder_outputs;if(!encoderOutputs)throw Error('Whisper encoder output missing');
  ids=new TensorClass('int64',BigInt64Array.from([BigInt(gen.decoder_start_token_id)]),[1,1]);
  decoder=await model({encoder_outputs:encoderOutputs,decoder_input_ids:ids});
  const logits=decoder.logits?.data;if(!logits)throw Error('Whisper language logits missing');
  const language=chooseWhisperLanguage(logits,gen.lang_to_id);
  // The first decoder logits can expose no-speech posterior. Missing token
  // metadata is unknown, never replaced with invented confidence.
  const ns=gen.no_speech_token_id;if(Number.isSafeInteger(ns)&&ns>=0&&ns<logits.length&&Number.isFinite(logits[ns])){let peak=-Infinity;for(const v of logits)if(Number.isFinite(v))peak=Math.max(peak,v);let denom=0;for(const v of logits)if(Number.isFinite(v))denom+=Math.exp(v-peak);if(denom>0)language.noSpeechProbability=Math.exp(logits[ns]-peak)/denom;}
  // Keep the original audio/script. Never use the translation task or a
  // language remembered from a different utterance.
  const cfg=processor.feature_extractor.config,duration=samples.length/cfg.sampling_rate;
  generated=await model.generate({inputs:input,encoder_outputs:encoderOutputs,language:language.code,task:'transcribe',return_timestamps:true,num_frames:Math.floor(samples.length/cfg.hop_length)});
  const tokens=generated[0].tolist(),timePrecision=cfg.chunk_length/model.config.max_source_positions;
  const [text,optional]=tokenizer._decode_asr([{tokens,stride:[duration,0,0],is_last:true}],{time_precision:timePrecision,return_timestamps:true,force_full_sequences:false});
  return {output:{text,...optional},language};
 }finally{
  // Temporary decoder state can be substantial with larger models.
  const free=x=>{try{x?.dispose?.();}catch{}};free(ids);for(const [name,value] of Object.entries(decoder||{})){if(name==='encoder_outputs'||name==='encoder_hidden_states')continue;if(name==='past_key_values'&&value&&typeof value==='object'){for(const v of Object.values(value))free(v);}else free(value);}free(generated);free(encoderOutputs);free(input);
 }
}

// The selected verified model preserves the entire recorded context. Typical
// capture/import clips are 15s, padded by its 30s feature processor. Only a
// longer legacy clip is safely segmented at the model context limit.
export function canonicalSpeechWindows(samples){
 if(!(samples instanceof Float32Array)||!samples.length||samples.length>16000*301)throw Error('Invalid bounded speech audio');
 const max=16000*30,overlap=1280,out=[];for(let start=0;start<samples.length;){const end=Math.min(samples.length,start+max);out.push({offsetSamples:start,samples:samples.subarray(start,end)});if(end===samples.length)break;start=end-overlap;}return out;
}
