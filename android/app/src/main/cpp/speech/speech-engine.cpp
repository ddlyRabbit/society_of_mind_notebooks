#include "speech-engine.h"
#include "whisper.h"
#include "ggml-backend.h"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <sstream>
#include <stdexcept>
namespace som_speech {
namespace {
void quiet_log(enum ggml_log_level, const char*, void*) {} // Never log recording text or tokens.
bool abort_work(void* data) { return static_cast<Engine*>(data)->cancelled(); }
std::string quoted(const std::string& s) {
  std::string result = "\"";
  const char hex[] = "0123456789abcdef";
  for(unsigned char c:s) {
    if(c=='"' || c=='\\') { result+='\\'; result+=static_cast<char>(c); }
    else if(c<32) { result+="\\u00"; result+=hex[c>>4]; result+=hex[c&15]; }
    else result+=static_cast<char>(c);
  }
  return result+'"';
}
}
bool gpu_compiled(){
#ifdef SOM_SPEECH_VULKAN
  return true;
#else
  return false;
#endif
}
Engine::Engine(const std::string& path,int threads,bool request_gpu)
  : threads_(std::clamp(threads,1,6)), gpu_(request_gpu && gpu_compiled()) {
  whisper_log_set(quiet_log,nullptr);
  if(gpu_) {
    bool found=false;
    for(size_t i=0;i<ggml_backend_dev_count();++i) {
      auto type=ggml_backend_dev_type(ggml_backend_dev_get(i));
      if(type==GGML_BACKEND_DEVICE_TYPE_GPU || type==GGML_BACKEND_DEVICE_TYPE_IGPU) { found=true; break; }
    }
    gpu_=found;
  }
  auto cfg=whisper_context_default_params();
  cfg.use_gpu=gpu_;
  cfg.flash_attn=false; // Preserve baseline behavior until hardware accuracy tests pass.
  context_=whisper_init_from_file_with_params(path.c_str(),cfg);
  if(!context_ && gpu_) {
    gpu_=false;
    cfg.use_gpu=false;
    context_=whisper_init_from_file_with_params(path.c_str(),cfg);
  }
  if(!context_) throw std::runtime_error("Native speech model could not be loaded");
  if(whisper_model_n_audio_layer(context_)==12&&whisper_model_n_text_layer(context_)==12&&whisper_model_n_mels(context_)==80)
    model_label_="whisper.cpp small q5_1";
  else if(whisper_model_n_audio_layer(context_)==32&&whisper_model_n_text_layer(context_)==4&&whisper_model_n_mels(context_)==128)
    model_label_="whisper.cpp large-v3-turbo q5_0";
  else {whisper_free(context_);context_=nullptr;throw std::runtime_error("Unsupported native speech model architecture");}
}
Engine::~Engine(){if(context_) whisper_free(context_);}
std::string Engine::transcribe(const std::vector<float>& pcm,const std::string& language){
  if(cancelled()) throw std::runtime_error("Native speech cancelled");
  if(pcm.empty()||pcm.size()>25*16000) throw std::invalid_argument("Invalid native speech clip size");
  double sum=0,peak=0;
  for(float value:pcm) {
    if(!std::isfinite(value)||std::abs(value)>1.01f) throw std::invalid_argument("Invalid PCM sample");
    sum+=double(value)*value;peak=std::max(peak,double(std::abs(value)));
  }
  const std::string prefix=std::string("{\"engine\":")+quoted(model_label_)+",\"backend\":\""+(gpu_?"vulkan-requested-unverified":"native-cpu")+"\"";
  if(std::sqrt(sum/pcm.size())<.002||peak<.015) return prefix+",\"silence\":true,\"segments\":[]}";
  if(language!="auto"&&whisper_lang_id(language.c_str())<0) throw std::invalid_argument("Unsupported transcription language");
  auto args=whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
  args.n_threads=threads_;
  args.translate=false;
  args.no_context=true;
  args.no_timestamps=false;
  args.print_progress=args.print_realtime=args.print_timestamps=args.print_special=false;
  args.language=language.c_str();
  args.detect_language=false; // auto language hint does not mean language-detection-only.
  args.suppress_nst=true;
  args.abort_callback=abort_work;
  args.abort_callback_user_data=this;
  if(whisper_full(context_,args,pcm.data(),static_cast<int>(pcm.size()))!=0 || cancelled())
    throw std::runtime_error("Native speech failed or cancelled");
  std::ostringstream out;
  out.imbue(std::locale::classic());
  out<<prefix<<",\"silence\":false,\"segments\":[";
  bool comma=false;
  const double duration=pcm.size()/16000.0;
  int count=whisper_full_n_segments(context_);
  if(count<0||count>250) throw std::runtime_error("Invalid native transcript size");
  for(int i=0;i<count;++i){
    const char* text=whisper_full_get_segment_text(context_,i);
    if(!text||!*text)continue;
    std::string part(text);
    if(part.size()>8192) throw std::runtime_error("Native transcript segment too large");
    double start=std::clamp(whisper_full_get_segment_t0(context_,i)*.01,0.0,duration);
    double end=std::clamp(whisper_full_get_segment_t1(context_,i)*.01,start,duration);
    if(comma) out<<',';
    comma=true;
    out<<"{\"text\":"<<quoted(part)<<",\"start\":"<<start<<",\"end\":"<<end<<"}";
  }
  out<<"]}";
  return out.str();
}
}
