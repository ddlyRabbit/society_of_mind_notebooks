#include "SomQwen.h"
#include "llama.h"
#include <algorithm>
#include <cstring>
#include <cstdlib>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

namespace {
std::mutex engine;llama_model *cached=nullptr;std::string cachedPath;bool cachedMetal=false,backendInitialized=false,observedMetal=false;int cachedLayers=0;
struct Request {som_qwen_cancel cancel;void *context;bool metal=false;int offloaded=0;};
bool cancelled(Request *r){return r->cancel && r->cancel(r->context)!=0;}
bool aborted(void *raw){return cancelled(static_cast<Request*>(raw));}
bool progress(float,void *raw){return !cancelled(static_cast<Request*>(raw));}
void observe(enum ggml_log_level,const char *text,void *raw){
 if(!text||!raw)return;auto *r=static_cast<Request*>(raw);
 // Native engine's own actual successful offload record, never a capability
 // probe or assumed all-operator acceleration.
 const std::string s(text);if(s.find("Metal")!=std::string::npos && (s.find("backend")!=std::string::npos||s.find("device")!=std::string::npos))r->metal=true;
 const auto p=s.find("offloaded ");if(p!=std::string::npos){char *end=nullptr;const long n=std::strtol(s.c_str()+p+10,&end,10);if(end && *end=='/' && n>0 && n<1000)r->offloaded=static_cast<int>(n);}
}
void discard(enum ggml_log_level,const char *,void *){}
struct LogReset{~LogReset(){llama_log_set(discard,nullptr);}};
void release(){if(cached){llama_model_free(cached);cached=nullptr;}cachedPath.clear();cachedMetal=false;observedMetal=false;cachedLayers=0;if(backendInitialized){llama_backend_free();backendInitialized=false;}}

}
extern "C" SOM_QWEN_API int32_t som_qwen_select(const char *model,const char *prompt,const char *grammar,int32_t metal,som_qwen_cancel cancel,void *context,char *output,size_t capacity,int32_t *backend){
 if(!model||!prompt||!grammar||!output||!backend||capacity<2||capacity>16385||std::strlen(prompt)>16000||std::strlen(grammar)>24000)return -1;
 std::lock_guard<std::mutex> lock(engine);output[0]='\0';*backend=0;Request r{cancel,context};if(cancelled(&r))return -2;
 try{
  llama_log_set(observe,&r);LogReset reset;
  if(!cached||cachedPath!=model||cachedMetal!=(metal!=0)){
   release();llama_backend_init();backendInitialized=true;
   auto mp=llama_model_default_params();mp.n_gpu_layers=metal?-1:0;mp.progress_callback=progress;mp.progress_callback_user_data=&r;mp.check_tensors=true;mp.load_mtp=false;
   cached=llama_model_load_from_file(model,mp);if(!cached||cancelled(&r)){release();return -3;}
   cachedPath=model;cachedMetal=metal!=0;observedMetal=r.metal;cachedLayers=r.offloaded;
  }else{r.metal=observedMetal;r.offloaded=cachedLayers;}
  const llama_vocab *v=llama_model_get_vocab(cached);if(!v)return -4;
  std::vector<llama_token> tokens(4096);const int count=llama_tokenize(v,prompt,int(std::strlen(prompt)),tokens.data(),int(tokens.size()),false,true);
  constexpr int outputLimit=256,contextLimit=4096,batchSize=256;
  if(count<=0||count>contextLimit-outputLimit)return -5;tokens.resize(count);
  auto cp=llama_context_default_params();cp.n_ctx=contextLimit;cp.n_batch=batchSize;cp.n_ubatch=batchSize;cp.n_threads=4;cp.n_threads_batch=4;cp.abort_callback=aborted;cp.abort_callback_data=&r;cp.no_perf=true;cp.offload_kqv=metal!=0;
  std::unique_ptr<llama_context,decltype(&llama_free)> c(llama_init_from_model(cached,cp),llama_free);if(!c||cancelled(&r))return -6;
  auto sc=llama_sampler_chain_default_params();sc.no_perf=true;
  std::unique_ptr<llama_sampler,decltype(&llama_sampler_free)> sampler(llama_sampler_chain_init(sc),llama_sampler_free);
  auto *constraint=llama_sampler_init_grammar(v,grammar,"root");if(!sampler||!constraint){if(constraint)llama_sampler_free(constraint);return -7;}
  llama_sampler_chain_add(sampler.get(),constraint);llama_sampler_chain_add(sampler.get(),llama_sampler_init_greedy());
  for(int start=0;start<count;start+=batchSize){if(cancelled(&r))return -2;const int n=std::min(batchSize,count-start);if(llama_decode(c.get(),llama_batch_get_one(tokens.data()+start,n))!=0)return -8;}
  std::string result;bool finished=false;
  for(int i=0;i<outputLimit;i++){
   if(cancelled(&r))return -2;
   llama_token token=llama_sampler_sample(sampler.get(),c.get(),-1);if(llama_vocab_is_eog(v,token)){finished=true;break;}
   char piece[512];int n=llama_token_to_piece(v,token,piece,sizeof(piece),0,false);if(n<0||n>int(sizeof(piece))||result.size()+size_t(n)>=capacity)return -9;
   result.append(piece,size_t(n));if(llama_decode(c.get(),llama_batch_get_one(&token,1))!=0)return -8;
  }
  // Only a completed bounded grammar output is accepted by the Swift caller;
  // no partial text on cancellation/model failure.
  if(cancelled(&r)||!finished||result.empty())return -10;
  std::memcpy(output,result.data(),result.size());output[result.size()]='\0';
  *backend=metal && r.metal && r.offloaded>0 ? 2:1;return int32_t(result.size());
 }catch(...){return -11;}
}

extern "C" SOM_QWEN_API void som_qwen_release(void){std::lock_guard<std::mutex> lock(engine);llama_log_set(discard,nullptr);release();}
