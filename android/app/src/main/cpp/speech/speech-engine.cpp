#include "speech-engine.h"
#include "whisper.h"
#include "ggml-backend.h"
#ifdef SOM_SPEECH_LITERT
#include "speech-encoder.h"
#endif
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <mutex>
#include <memory>
#include <iomanip>
#include <set>
#include <sstream>
#include <stdexcept>
#include <tuple>
namespace som_speech {
namespace {
void quiet_log(enum ggml_log_level,const char*,void*) {} // Never log recording text/tokens.
struct LanguageObservation {std::mutex lock;std::string code;float posterior=-1;};
void observe_language(enum ggml_log_level,const char* message,void* raw){
 if(!message||!raw)return;const char* tag=std::strstr(message,"auto-detected language: ");if(!tag)return;
 char code[32]={};float p=0;
 if(std::sscanf(tag,"auto-detected language: %31s (p = %f)",code,&p)==2&&std::isfinite(p)&&p>=0&&p<=1){
  auto* observed=static_cast<LanguageObservation*>(raw);std::lock_guard<std::mutex> g(observed->lock);observed->code=code;observed->posterior=p;
 }
}
struct LogReset{~LogReset(){whisper_log_set(quiet_log,nullptr);}};
bool abort_work(void* data){return static_cast<Engine*>(data)->cancelled();}
bool utf8_valid(const std::string& s){
 for(size_t i=0;i<s.size();){unsigned char c=s[i++];if(c<0x80)continue;
  int n;unsigned code,min;
  if(c>=0xc2&&c<=0xdf){n=1;code=c&31;min=0x80;}
  else if(c>=0xe0&&c<=0xef){n=2;code=c&15;min=0x800;}
  else if(c>=0xf0&&c<=0xf4){n=3;code=c&7;min=0x10000;}
  else return false;
  if(i+n>s.size())return false;
  while(n--){unsigned char d=s[i++];if((d&0xc0)!=0x80)return false;code=(code<<6)|(d&63);}
  if(code<min||code>0x10ffff||(code>=0xd800&&code<=0xdfff))return false;
 }return true;
}
std::string quoted(const std::string& s){
 std::string result="\"";const char hex[]="0123456789abcdef";
 for(unsigned char c:s){if(c=='"'||c=='\\'){result+='\\';result+=static_cast<char>(c);}
  else if(c<32){result+="\\u00";result+=hex[c>>4];result+=hex[c&15];}else result+=static_cast<char>(c);}
 return result+'"';
}
struct VadResult {float maximum;int primary;std::vector<float> probabilities;};
VadResult vad_gate(whisper_vad_context* context,const std::vector<float>& pcm){
 if(!whisper_vad_detect_speech(context,pcm.data(),static_cast<int>(pcm.size())))throw std::runtime_error("Local VAD execution failed");
 int n=whisper_vad_n_probs(context);float* probabilities=whisper_vad_probs(context);
 if(n<=0||n>1000||!probabilities||static_cast<size_t>(n)!=(pcm.size()+511)/512)throw std::runtime_error("Invalid local VAD result");
 float maximum=0;
 for(int i=0;i<n;i++){float p=probabilities[i];if(!std::isfinite(p)||p<0||p>1)throw std::runtime_error("Invalid VAD probability");maximum=std::max(maximum,p);}
 auto params=whisper_vad_default_params();params.threshold=.5f;params.min_speech_duration_ms=120;params.min_silence_duration_ms=350;params.speech_pad_ms=180;params.max_speech_duration_s=15;params.samples_overlap=.12f;
 // Native Silero segment planner uses threshold - .15 hysteresis. Segments
 // are evidence only; never cut the voiced context into tiny utterances.
 std::unique_ptr<whisper_vad_segments,decltype(&whisper_vad_free_segments)> segments(whisper_vad_segments_from_probs(context,params),whisper_vad_free_segments);
 if(!segments)throw std::runtime_error("Local VAD segment analysis failed");
 int count=whisper_vad_segments_n_segments(segments.get());if(count<0||count>1000)throw std::runtime_error("Invalid local VAD segments");
 return {maximum,count,std::vector<float>(probabilities,probabilities+n)};
}
// Where the speech is, in parts short enough that each is most likely in one language: cut at every pause of a fifth of a
// second, and what goes on for longer than about three seconds in equal pieces. From and to, in steps of 20 ms.
std::vector<int> language_parts(const std::vector<float>& voice,size_t samples){
 constexpr double FRAME=512/16000.0,PAUSE=.2,LEAST=.25,LONG=3.2;const double duration=samples/16000.0;
 std::vector<std::pair<double,double>> runs;int start=-1,last=-1;
 for(int i=0;i<=static_cast<int>(voice.size());i++){
  const bool end=i==static_cast<int>(voice.size());
  if(!end&&voice[i]>=(start<0?.5f:.35f)){if(start<0)start=i;last=i;}
  else if(start>=0&&(end||(i-last)*FRAME>=PAUSE)){const double a=start*FRAME,b=std::min(duration,(last+1)*FRAME);if(b-a>=LEAST)runs.emplace_back(a,b);start=-1;}
 }
 std::vector<int> parts;
 for(const auto& [a,b]:runs){const int n=std::max(1,static_cast<int>(std::ceil((b-a)/LONG)));
  for(int k=0;k<n&&parts.size()<2*WHISPER_MAX_PARTS;k++){const int from=static_cast<int>((a+(b-a)*k/n)*50),to=std::min(1500,static_cast<int>(std::ceil((a+(b-a)*(k+1)/n)*50)));if(to>from){parts.push_back(from);parts.push_back(to);}}}
 return parts;
}
struct TokenQuality {double logSum=0;std::vector<int> tokens;bool valid=true;};
double repetition(const std::vector<int>& tokens){
 if(tokens.size()<6)return 0;
 std::set<std::tuple<int,int,int>> trigrams;size_t repeated=0;
 for(size_t i=2;i<tokens.size();i++)if(!trigrams.emplace(tokens[i-2],tokens[i-1],tokens[i]).second)repeated++;
 return double(repeated)/(tokens.size()-2);
}
TokenQuality confidence(whisper_context* c,int segment){
 TokenQuality result;int n=whisper_full_n_tokens(c,segment);if(n<0||n>4096)throw std::runtime_error("Invalid token count");
 for(int j=0;j<n;j++){int t=whisper_full_get_token_id(c,segment,j);if(t<0||t>=whisper_token_eot(c))continue;
  float p=whisper_full_get_token_p(c,segment,j);if(!std::isfinite(p)||p<0||p>1){result.valid=false;continue;}
  result.logSum+=std::log(std::clamp(double(p),1e-8,1.0));result.tokens.push_back(t);
 }return result;
}
}
bool gpu_compiled(){
#if defined(SOM_SPEECH_VULKAN)||defined(SOM_SPEECH_METAL)||defined(SOM_SPEECH_LITERT)
 return true;
#else
 return false;
#endif
}
// Where whisper's own list of graphics devices has the one to use, or -1. A
// separate card is preferred to one that shares the processor's memory. The
// model and its working space need about 1.1 GB.
static int graphics_chip(std::string& name){
 int index=0,best=-1;bool separate=false;
 for(size_t i=0;i<ggml_backend_dev_count();i++){
  auto* device=ggml_backend_dev_get(i);const auto type=ggml_backend_dev_type(device);
  if(type!=GGML_BACKEND_DEVICE_TYPE_GPU&&type!=GGML_BACKEND_DEVICE_TYPE_IGPU)continue;
  const int here=index++;size_t unused=0,total=0;ggml_backend_dev_memory(device,&unused,&total);
  if(unused<(size_t(1100)<<20))continue;
  const bool card=type==GGML_BACKEND_DEVICE_TYPE_GPU;
  if(best<0||(card&&!separate)){best=here;separate=card;name=ggml_backend_dev_description(device);}
 }
 return best;
}
void Engine::require_gpu(){
 if(!gpu_)throw std::runtime_error("This build has no graphics engine");
 load_model();if(!gpu_)throw std::runtime_error("No graphics chip with room for the model");
}
Engine::Engine(const std::string& path,const std::string& vadPath,int threads,bool request_gpu)
 :threads_(std::clamp(threads,1,16)),gpu_(request_gpu&&gpu_compiled()),model_path_(path){
 whisper_log_set(quiet_log,nullptr);
 auto params=whisper_vad_default_context_params();params.n_threads=1;params.use_gpu=false;
 vad_=whisper_vad_init_from_file_with_params(vadPath.c_str(),params);
 if(!vad_)throw std::runtime_error("Verified local Silero VAD could not load");
}
void Engine::load_model(){
 if(context_)return;if(cancelled())throw std::runtime_error("Native speech cancelled");
#ifdef SOM_SPEECH_LITERT
 // The largest part is on the graphics chip through LiteRT, or this library is of no use: the app has another for that.
 auto plain=whisper_context_default_params();plain.use_gpu=false;context_=whisper_init_from_file_with_params(model_path_.c_str(),plain);
 if(context_&&!encoder_loaded()){whisper_free(context_);context_=nullptr;throw std::runtime_error(encoder_problem());}
#else
 if(gpu_){const int chip=graphics_chip(gpu_name_);if(chip<0)gpu_=false;else graphics_index_=chip;}
 auto cfg=whisper_context_default_params();cfg.use_gpu=gpu_;cfg.gpu_device=graphics_index_;
#ifdef SOM_SPEECH_WEB_FLASH_ATTN
 // Browser SIMD path uses the already-benchmarked memory-bounded attention
 // kernel. Native builds do not define this and retain their existing behavior.
 cfg.flash_attn=true;
#else
 // Only a graphics chip that was tried with it on this computer, see speech-worker.cpp.
 cfg.flash_attn=fast_&&gpu_;
#endif
 context_=whisper_init_from_file_with_params(model_path_.c_str(),cfg);
 if(!context_&&gpu_){gpu_=false;cfg.use_gpu=false;context_=whisper_init_from_file_with_params(model_path_.c_str(),cfg);}
#endif
 if(!context_)throw std::runtime_error("Selected native speech model could not load");
 if(whisper_model_n_audio_layer(context_)!=32||whisper_model_n_text_layer(context_)!=4||whisper_model_n_mels(context_)!=128){whisper_free(context_);context_=nullptr;throw std::runtime_error("Unsupported selected speech architecture");}
}
Engine::~Engine(){if(context_)whisper_free(context_);if(vad_)whisper_vad_free(vad_);}
// Genuine independent 8 seconds of near-boundary audio, no text generation
// or language hint. Whisper's own language-token posterior distribution.
std::string Engine::probe_language(const std::vector<float>& pcm){
 if(cancelled())throw std::runtime_error("Native speech cancelled");
 if(pcm.size()!=8*16000)throw std::invalid_argument("Actual eight-second probe required");
 for(float value:pcm)if(!std::isfinite(value)||std::abs(value)>1.01f)throw std::invalid_argument("Invalid PCM sample");
 load_model();if(cancelled())throw std::runtime_error("Native speech cancelled");
 if(whisper_pcm_to_mel(context_,pcm.data(),static_cast<int>(pcm.size()),threads_)!=0||cancelled())throw std::runtime_error("Local probe feature extraction failed");
 int n=whisper_lang_max_id()+1;if(n<1||n>200)throw std::runtime_error("Invalid language posterior dimensions");
 std::vector<float> probabilities(n,-1.f);
 int id=whisper_lang_auto_detect(context_,0,threads_,probabilities.data());
 if(cancelled()||id<0||id>=n)throw std::runtime_error("Automatic language probe failed");
 const char* code=whisper_lang_str(id);float p=probabilities[id];
 if(!code||!std::isfinite(p)||p<0||p>1)throw std::runtime_error("Invalid real language posterior");
 std::ostringstream out;out.imbue(std::locale::classic());out<<std::setprecision(9)
  <<"{\"languageCode\":"<<quoted(code)<<",\"languageConfidence\":"<<p<<",\"probeSamples\":"<<pcm.size()<<"}";
 return out.str();
}
std::string Engine::transcribe(const std::vector<float>& pcm,const std::string& language){
 if(cancelled())throw std::runtime_error("Native speech cancelled");
 if(pcm.empty()||pcm.size()>30*16000)throw std::invalid_argument("Invalid native speech clip size");
 if(language!="auto")throw std::invalid_argument("Automatic language detection only");
 for(float value:pcm)if(!std::isfinite(value)||std::abs(value)>1.01f)throw std::invalid_argument("Invalid PCM sample");
 const auto v=vad_gate(vad_,pcm);
 if(cancelled())throw std::runtime_error("Native speech cancelled");
 // VAD must return actual primary segmentation AND maximum posterior.
 // Only this conservative conjunction permits silence. No RMS/peak heuristic.
 const bool silence=v.primary==0&&v.maximum<.2f;
 if(!silence)load_model();
 std::ostringstream out;out.imbue(std::locale::classic());out<<std::setprecision(9);
 out<<"{\"engine\":\"thewhisper.cpp turbo q5_0\",\"backend\":\""<<(gpu_?"native-gpu":"native-cpu")<<"\",\"chip\":"<<quoted(gpu_name_)<<",\"vadMax\":"<<v.maximum<<",\"vadSegments\":"<<v.primary<<",\"silence\":"<<(silence?"true":"false");
 out<<",\"vadProbabilities\":[";for(size_t i=0;i<v.probabilities.size();i++){if(i)out<<',';out<<v.probabilities[i];}out<<']';
 if(silence){out<<",\"segments\":[],\"qualityAvailable\":false}";return out.str();}
 auto args=whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
 args.n_threads=threads_;args.translate=false;args.no_context=true;args.no_timestamps=false;
 args.print_progress=args.print_realtime=args.print_timestamps=args.print_special=false;
 args.language="auto";args.detect_language=false;args.suppress_nst=true;args.audio_ctx=1500;args.temperature=0;args.temperature_inc=0;args.greedy.best_of=1;
 // Keep original full window and normal 30s model context, no VAD slicing.
 args.vad=false;args.abort_callback=abort_work;args.abort_callback_user_data=this;
 // The words are written in one language. Which one each part is in is asked as well, so that the app can have a
 // part in another language heard on its own.
 const auto parts=language_parts(v.probabilities,pcm.size());whisper_ask_languages(context_,parts.data(),static_cast<int>(parts.size()/2));
 LanguageObservation observed;int rc;
 {whisper_log_set(observe_language,&observed);LogReset reset;rc=whisper_full(context_,args,pcm.data(),static_cast<int>(pcm.size()));}
 if(rc!=0||cancelled())throw std::runtime_error("Native speech failed or cancelled");
 int detected=whisper_full_lang_id(context_);const char* lang=detected>=0?whisper_lang_str(detected):nullptr;
 float languageConfidence=-1;
 {std::lock_guard<std::mutex> guard(observed.lock);if(lang&&observed.code==lang)languageConfidence=observed.posterior;}
 if(lang)out<<",\"languageCode\":"<<quoted(lang);
 if(languageConfidence>=0)out<<",\"languageConfidence\":"<<languageConfidence;
 const double duration=pcm.size()/16000.0;
 out<<",\"parts\":[";
 for(int i=0,n=whisper_lang_max_id()+1,said=0;i<static_cast<int>(parts.size()/2);i++){
  int best=-1;float top=-1;for(int l=0;l<n;l++){const float p=whisper_part_language(context_,i,l);if(p>top){top=p;best=l;}}
  if(best<0||!std::isfinite(top)||top<0||top>1)continue;
  out<<(said++?",":"")<<"["<<parts[2*i]*.02<<","<<std::min(duration,parts[2*i+1]*.02)<<","<<quoted(whisper_lang_str(best))<<","<<top<<","<<std::clamp(whisper_part_language(context_,i,whisper_lang_id("en")),0.f,1.f)<<"]";
 }
 out<<']';
 out<<",\"segments\":[";
 bool comma=false,qualityValid=true;
 double aggregateLog=0,aggregateNoSpeech=0;std::vector<int> aggregateTokens;
 int count=whisper_full_n_segments(context_);if(count<0||count>250)throw std::runtime_error("Invalid native transcript size");
 for(int i=0;i<count;i++){
  const char* text=whisper_full_get_segment_text(context_,i);if(!text||!*text)continue;
  std::string part(text);if(part.size()>8192)throw std::runtime_error("Native transcript segment too large");
  double rawStart=whisper_full_get_segment_t0(context_,i)*.01,rawEnd=whisper_full_get_segment_t1(context_,i)*.01;
  double start=std::clamp(rawStart,0.0,duration),end=std::clamp(rawEnd,start,duration);
  bool timingValid=rawStart>=0&&rawEnd>rawStart&&rawStart<duration&&rawEnd<=duration+.02;
  auto tq=confidence(context_,i);double repeat=repetition(tq.tokens),mean=tq.tokens.empty()?0:std::exp(tq.logSum/tq.tokens.size());
  double noSpeech=whisper_full_get_segment_no_speech_prob(context_,i);
  bool rowValid=timingValid&&tq.valid&&!tq.tokens.empty()&&std::isfinite(noSpeech)&&noSpeech>=0&&noSpeech<=1&&utf8_valid(part);
  qualityValid=qualityValid&&rowValid;
  if(rowValid){aggregateTokens.insert(aggregateTokens.end(),tq.tokens.begin(),tq.tokens.end());aggregateLog+=tq.logSum;aggregateNoSpeech+=noSpeech*tq.tokens.size();}
  bool uncertain=!rowValid||v.primary==0||mean<.6||noSpeech>.55||repeat>.25||!lang||languageConfidence<.7;
  if(comma)out<<',';comma=true;
  out<<"{\"text\":"<<quoted(part)<<",\"start\":"<<start<<",\"end\":"<<end<<",\"languageUncertain\":"<<(uncertain?"true":"false")<<",\"tokenConfidence\":"<<mean<<",\"repeatRatio\":"<<repeat;
  if(std::isfinite(noSpeech))out<<",\"noSpeech\":"<<std::clamp(noSpeech,0.0,1.0);
  out<<'}';
 }
 bool available=qualityValid&&comma&&!aggregateTokens.empty()&&lang&&languageConfidence>=0;
 out<<"],\"qualityAvailable\":"<<(available?"true":"false");
 if(available)out<<",\"meanTokenPosterior\":"<<std::exp(aggregateLog/aggregateTokens.size())<<",\"noSpeechProbability\":"<<aggregateNoSpeech/aggregateTokens.size()<<",\"repeatedTrigramRatio\":"<<repetition(aggregateTokens);
#ifndef __EMSCRIPTEN__
 if(available)out<<",\"tokenCount\":"<<aggregateTokens.size();
#endif
 out<<",\"uncertain\":"<<(!available||v.primary==0?"true":"false")<<"}";
 return out.str();
}
}
