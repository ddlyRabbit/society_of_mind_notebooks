#include "SomQwen.h"
#include "llama.h"
#ifdef SOM_QWEN_PICTURES
#include "mtmd.h"
#include "mtmd-helper.h"
#endif
#include <algorithm>
#include <cmath>
#include <cstring>
#include <cstdlib>
#include <fstream>
#include <memory>
#include <mutex>
#include <string>
#include <vector>
#ifdef __APPLE__
#include <TargetConditionals.h>
#endif

namespace {
std::mutex engine;llama_model *cached=nullptr;std::string cachedPath;bool cachedMetal=false,backendInitialized=false,observedMetal=false;int cachedLayers=0;ggml_backend_dev_t cachedDevice=nullptr;
#ifdef SOM_QWEN_PICTURES
// Gemma's own picture part, a second file beside the model.
mtmd_context *eyes=nullptr;std::string eyesPath;
#endif
struct Request {som_qwen_cancel cancel;void *context;bool metal=false;int offloaded=0;};
// Phones keep four threads. The desktop worker says how many it may use.
int threads(){const char *s=std::getenv("SOM_TEXT_THREADS");const int n=s?std::atoi(s):4;return n>=1&&n<=16?n:4;}
bool cancelled(Request *r){return r->cancel && r->cancel(r->context)!=0;}
bool aborted(void *raw){return cancelled(static_cast<Request*>(raw));}
bool progress(float,void *raw){return !cancelled(static_cast<Request*>(raw));}
void observe(enum ggml_log_level,const char *text,void *raw){
 if(!text||!raw)return;auto *r=static_cast<Request*>(raw);
 // Native engine's own actual successful offload record, never a capability
 // probe or assumed all-operator acceleration.
 const std::string s(text);if((s.find("Metal")!=std::string::npos||s.find("Vulkan")!=std::string::npos||s.find("OpenCL")!=std::string::npos) && (s.find("backend")!=std::string::npos||s.find("device")!=std::string::npos))r->metal=true;
 const auto p=s.find("offloaded ");if(p!=std::string::npos){char *end=nullptr;const long n=std::strtol(s.c_str()+p+10,&end,10);if(end && *end=='/' && n>0 && n<1000)r->offloaded=static_cast<int>(n);}
}
void discard(enum ggml_log_level,const char *,void *){}
#ifndef __APPLE__
int wantedCard=-1;
// The chip that was asked for, and how much of the model it has room for: everything (-1), or some
// layers, of which Gemma has 42 and its largest part, the word tables, stays in ordinary memory.
// 1.4 GB is kept for the question, the picture part and the work itself.
ggml_backend_dev_t askedCard(const char *model,int &layers){
 std::ifstream file(model,std::ios::binary|std::ios::ate);const long long size=file?(long long)file.tellg():-1;if(size<=0)return nullptr;
 int here=0;
 for(size_t i=0;i<ggml_backend_dev_count();i++){
  ggml_backend_dev_t d=ggml_backend_dev_get(i);const auto type=ggml_backend_dev_type(d);if(type!=GGML_BACKEND_DEVICE_TYPE_GPU&&type!=GGML_BACKEND_DEVICE_TYPE_IGPU)continue;if(here++!=wantedCard)continue;
  size_t unused=0,total=0;ggml_backend_dev_memory(d,&unused,&total);const size_t needs=size_t(size)/4*3,rest=size_t(1400)<<20;
  if(unused>=needs+(size_t(600)<<20)){layers=-1;return d;}
  if(unused<rest)return nullptr;layers=int((unused-rest)/(needs/42));return layers>=8?d:nullptr;
 }
 return nullptr;
}
// A separate graphics card with room for the model, or nothing. Gemma keeps a
// third of its file (word tables) in ordinary memory: 4.6 GB needs 3.4 GB here. Shared
// (integrated) graphics are no faster than the processor for this.
ggml_backend_dev_t graphicsCard(const char *model){
 std::ifstream file(model,std::ios::binary|std::ios::ate);const long long size=file?(long long)file.tellg():-1;if(size<=0)return nullptr;
 ggml_backend_dev_t best=nullptr;size_t most=0;
 for(size_t i=0;i<ggml_backend_dev_count();i++){
  ggml_backend_dev_t d=ggml_backend_dev_get(i);if(ggml_backend_dev_type(d)!=GGML_BACKEND_DEVICE_TYPE_GPU)continue;
  size_t unused=0,total=0;ggml_backend_dev_memory(d,&unused,&total);
  if(unused>=size_t(size)/4*3+(size_t(600)<<20)&&unused>most){best=d;most=unused;}
 }
 return best;
}
#endif
#ifdef __APPLE__
// A Mac inside another computer has a graphics chip without the arithmetic these models need.
// It would take minutes for a word, so the processor answers there.
bool borrowedChip(){
 for(size_t i=0;i<ggml_backend_dev_count();i++){ggml_backend_dev_t d=ggml_backend_dev_get(i);const char *name=ggml_backend_dev_description(d);if(ggml_backend_dev_type(d)!=GGML_BACKEND_DEVICE_TYPE_CPU&&name&&std::strstr(name,"Paravirtual"))return true;}
 return false;
}
#if TARGET_OS_OSX
// The graphics chip is given one stretch of the model's file, from its first weight there to its last,
// and all of it stays in memory. Three small weights stand before Gemma's largest word table, which only
// the processor reads: 1.5 GB held for nothing. On the chip but in a place of their own, they leave the
// table in the file, where macOS keeps just the parts that are used. A Mac with 8 GB needs that.
const llama_model_tensor_buft_override *smallOnesApart(){
 static llama_model_tensor_buft_override list[2]={{nullptr,nullptr},{nullptr,nullptr}};if(list[0].pattern)return list;
 ggml_backend_dev_t chip=ggml_backend_dev_by_type(GGML_BACKEND_DEVICE_TYPE_GPU);if(!chip)chip=ggml_backend_dev_by_type(GGML_BACKEND_DEVICE_TYPE_IGPU);if(!chip)return nullptr;
 // ggml names this kind of place only through a buffer of it.
 const size_t page=16384;void *spot=std::aligned_alloc(page,page);if(!spot)return nullptr;
 ggml_backend_buffer_t b=ggml_backend_dev_buffer_from_host_ptr(chip,spot,page,page);if(b){list[0]={"^(per_layer_model_proj|per_layer_proj_norm|output_norm)\\.",ggml_backend_buffer_get_type(b)};ggml_backend_buffer_free(b);}
 std::free(spot);return b?list:nullptr;
}
#endif
#endif
struct LogReset{~LogReset(){llama_log_set(discard,nullptr);}};
void release(){
#ifdef SOM_QWEN_PICTURES
 if(eyes){mtmd_free(eyes);eyes=nullptr;}eyesPath.clear();
#endif
 if(cached){llama_model_free(cached);cached=nullptr;}cachedPath.clear();cachedMetal=false;observedMetal=false;cachedLayers=0;if(backendInitialized){llama_backend_free();backendInitialized=false;}}
/** Loads the model, or keeps the one that is loaded. Below 0 is a failure. */
int32_t load(const char *model,bool metal,Request &r){
  if(!cached||cachedPath!=model||cachedMetal!=metal){
   release();llama_backend_init();backendInitialized=true;
   auto mp=llama_model_default_params();mp.n_gpu_layers=metal?-1:0;mp.progress_callback=progress;mp.progress_callback_user_data=&r;mp.check_tensors=true;mp.load_mtp=false;
#ifdef __APPLE__
   // The app has compared the file's checksum. Reading it all again would push other apps out of a
   // small Mac's memory, and Gemma's word tables, a third of the file, are only needed in part.
   mp.check_tensors=false;
#endif
#ifdef __APPLE__
   if(metal&&borrowedChip()){release();return -12;}
#if TARGET_OS_OSX
   if(metal&&!std::getenv("SOM_GEMMA_WHOLE"))mp.tensor_buft_overrides=smallOnesApart();
#endif
#else
   ggml_backend_dev_t chosen[2]={nullptr,nullptr};
   if(metal){int layers=-1;chosen[0]=wantedCard<0?graphicsCard(model):askedCard(model,layers);mp.n_gpu_layers=layers;if(!chosen[0]){release();return -12;}mp.devices=chosen;mp.split_mode=LLAMA_SPLIT_MODE_NONE;r.metal=true;}cachedDevice=chosen[0];
#endif
   cached=llama_model_load_from_file(model,mp);if(!cached||cancelled(&r)){release();return -3;}
   cachedPath=model;cachedMetal=metal;observedMetal=r.metal;cachedLayers=r.offloaded;
  }else{r.metal=observedMetal;r.offloaded=cachedLayers;}
 return 0;
}
/** Writes the answer, one word after another, only as the grammar allows. feed puts the
 * question into the context first. */
template<class Feed> int32_t answer(llama_context *c,const llama_vocab *v,const char *grammar,int outputLimit,bool metal,Request &r,char *output,size_t capacity,int32_t *backend,Feed feed){
  std::unique_ptr<llama_sampler,decltype(&llama_sampler_free)> constraint(llama_sampler_init_grammar(v,grammar,"root"),llama_sampler_free);if(!constraint)return -7;
  const int words=llama_vocab_n_tokens(v);std::vector<llama_token_data> all;
  // The most likely word the grammar allows. Nearly always the most likely word is
  // allowed, so it is tried alone first; testing the whole vocabulary is slow.
  auto pick=[&](){
   const float *logits=llama_get_logits_ith(c,-1);if(!logits)return llama_token(-1);
   const llama_token top=llama_token(std::max_element(logits,logits+words)-logits);llama_token_data one{top,logits[top],0};llama_token_data_array single{&one,1,-1,false};
   llama_sampler_apply(constraint.get(),&single);llama_token token=top;
   if(!std::isfinite(one.logit)){
    all.resize(words);for(int i=0;i<words;i++)all[i]={llama_token(i),logits[i],0};llama_token_data_array list{all.data(),all.size(),-1,false};llama_sampler_apply(constraint.get(),&list);
    const auto best=std::max_element(all.begin(),all.end(),[](const llama_token_data &a,const llama_token_data &b){return a.logit<b.logit;});if(!std::isfinite(best->logit))return llama_token(-1);token=best->id;
   }
   llama_sampler_accept(constraint.get(),token);return token;
  };
  if(const int32_t bad=feed())return bad;
  std::string result;bool finished=false;
  for(int i=0;i<outputLimit;i++){
   if(cancelled(&r))return -2;
   llama_token token=pick();if(token<0)return -9;if(llama_vocab_is_eog(v,token)){finished=true;break;}
   char piece[512];int n=llama_token_to_piece(v,token,piece,sizeof(piece),0,false);if(n<0||n>int(sizeof(piece))||result.size()+size_t(n)>=capacity)return -9;
   result.append(piece,size_t(n));if(llama_decode(c,llama_batch_get_one(&token,1))!=0)return -8;
  }
  // Only a completed bounded grammar output is accepted by the Swift caller;
  // no partial text on cancellation/model failure.
  if(cancelled(&r)||!finished||result.empty())return -10;
  std::memcpy(output,result.data(),result.size());output[result.size()]='\0';
  *backend=metal && r.metal && r.offloaded>0 ? 2:1;return int32_t(result.size());
}
}
extern "C" SOM_QWEN_API int32_t som_qwen_select(const char *model,const char *prompt,const char *grammar,int32_t metal,som_qwen_cancel cancel,void *context,char *output,size_t capacity,int32_t *backend){
 if(!model||!prompt||!grammar||!output||!backend||capacity<2||capacity>16385||std::strlen(prompt)>16000||std::strlen(grammar)>24000)return -1;
 std::lock_guard<std::mutex> lock(engine);output[0]='\0';*backend=0;Request r{cancel,context};if(cancelled(&r))return -2;
 try{
  llama_log_set(observe,&r);LogReset reset;
  if(const int32_t bad=load(model,metal!=0,r))return bad;
  const llama_vocab *v=llama_model_get_vocab(cached);if(!v)return -4;
  // Room for three full lists of notes; the context is only as large as needed.
  constexpr int outputLimit=1024,contextLimit=8192,batchSize=256;
  std::vector<llama_token> tokens(contextLimit);const int count=llama_tokenize(v,prompt,int(std::strlen(prompt)),tokens.data(),int(tokens.size()),false,true);
  if(count<=0||count>contextLimit-outputLimit)return -5;tokens.resize(count);
  auto cp=llama_context_default_params();cp.n_ctx=std::min(contextLimit,((count+outputLimit)/512+1)*512);cp.n_batch=batchSize;cp.n_ubatch=batchSize;cp.n_threads=threads();cp.n_threads_batch=threads();cp.abort_callback=aborted;cp.abort_callback_data=&r;cp.no_perf=true;cp.offload_kqv=metal!=0;
  std::unique_ptr<llama_context,decltype(&llama_free)> c(llama_init_from_model(cached,cp),llama_free);if(!c||cancelled(&r))return -6;
  return answer(c.get(),v,grammar,outputLimit,metal!=0,r,output,capacity,backend,[&]()->int32_t{
   for(int start=0;start<count;start+=batchSize){if(cancelled(&r))return -2;const int n=std::min(batchSize,count-start);if(llama_decode(c.get(),llama_batch_get_one(tokens.data()+start,n))!=0)return -8;}
   return 0;
  });
 }catch(...){return -11;}
}

#ifndef __APPLE__
extern "C" SOM_QWEN_API void som_qwen_use_card(int32_t index){std::lock_guard<std::mutex> lock(engine);wantedCard=index;}
extern "C" SOM_QWEN_API uint64_t som_qwen_card(char *name,size_t capacity){
 std::lock_guard<std::mutex> lock(engine);uint64_t most=0;if(name&&capacity)name[0]='\0';
 try{llama_log_set(discard,nullptr);
  for(size_t i=0;i<ggml_backend_dev_count();i++){
   ggml_backend_dev_t d=ggml_backend_dev_get(i);if(ggml_backend_dev_type(d)!=GGML_BACKEND_DEVICE_TYPE_GPU)continue;
   size_t unused=0,total=0;ggml_backend_dev_memory(d,&unused,&total);if(total<=most)continue;most=total;
   const char *text=ggml_backend_dev_description(d);if(name&&capacity&&text){std::strncpy(name,text,capacity-1);name[capacity-1]='\0';}
  }
 }catch(...){return 0;}
 return most;
}
#endif

#ifdef SOM_QWEN_PICTURES
/** Reads one PNG or JPEG. The prompt holds one <__media__> where the picture belongs. */
extern "C" SOM_QWEN_API int32_t som_qwen_read(const char *model,const char *projector,const char *prompt,const char *grammar,const unsigned char *picture,size_t bytes,int32_t metal,som_qwen_cancel cancel,void *context,char *output,size_t capacity,int32_t *backend){
 if(!model||!projector||!prompt||!grammar||!picture||!bytes||bytes>(size_t(4)<<20)||!output||!backend||capacity<2||capacity>16385||std::strlen(prompt)>16000||std::strlen(grammar)>24000)return -1;
 std::lock_guard<std::mutex> lock(engine);output[0]='\0';*backend=0;Request r{cancel,context};if(cancelled(&r))return -2;
 try{
  llama_log_set(observe,&r);LogReset reset;if(const int32_t bad=load(model,metal!=0,r))return bad;
  constexpr int outputLimit=1024,batchSize=1152;
  if(!eyes||eyesPath!=projector){
   if(eyes){mtmd_free(eyes);eyes=nullptr;}mtmd_helper_log_set(discard,nullptr);
   auto ep=mtmd_context_params_default();ep.use_gpu=metal!=0;ep.device=cachedDevice;ep.print_timings=false;ep.n_threads=threads();ep.warmup=false;ep.image_max_tokens=560;
   eyes=mtmd_init_from_file(projector,cached,ep);if(!eyes||!mtmd_support_vision(eyes)||cancelled(&r))return -3;eyesPath=projector;
  }
  std::unique_ptr<mtmd_bitmap,decltype(&mtmd_bitmap_free)> bitmap(mtmd_helper_bitmap_init_from_buf(eyes,picture,bytes,false,mtmd_helper_init_opt_default()).bitmap,mtmd_bitmap_free);if(!bitmap||mtmd_bitmap_is_audio(bitmap.get()))return -5;
  std::unique_ptr<mtmd_input_chunks,decltype(&mtmd_input_chunks_free)> chunks(mtmd_input_chunks_init(),mtmd_input_chunks_free);
  const mtmd_input_text text{prompt,std::strlen(prompt),false,true};const mtmd_bitmap *one=bitmap.get();if(mtmd_tokenize(eyes,chunks.get(),&text,&one,1)!=0)return -5;
  const int count=int(mtmd_helper_get_n_tokens(chunks.get()));if(count<=0||count>4096)return -5;
  auto cp=llama_context_default_params();cp.n_ctx=((count+outputLimit)/512+1)*512;cp.n_batch=batchSize;cp.n_ubatch=batchSize;cp.n_threads=threads();cp.n_threads_batch=threads();cp.abort_callback=aborted;cp.abort_callback_data=&r;cp.no_perf=true;cp.offload_kqv=metal!=0;
  std::unique_ptr<llama_context,decltype(&llama_free)> c(llama_init_from_model(cached,cp),llama_free);if(!c||cancelled(&r))return -6;
  return answer(c.get(),llama_model_get_vocab(cached),grammar,outputLimit,metal!=0,r,output,capacity,backend,[&]()->int32_t{
   llama_pos at=0;return mtmd_helper_eval_chunks(eyes,c.get(),chunks.get(),0,0,batchSize,true,&at)==0?0:cancelled(&r)?-2:-8;
  });
 }catch(...){return -11;}
}
#endif

extern "C" SOM_QWEN_API void som_qwen_release(void){std::lock_guard<std::mutex> lock(engine);llama_log_set(discard,nullptr);release();}
