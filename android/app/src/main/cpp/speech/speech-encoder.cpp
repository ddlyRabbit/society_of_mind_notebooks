// It takes the place that whisper.cpp keeps for Core ML on a Mac. Only the few functions of LiteRT's C interface that
// are needed are named here; the library is the one that comes with the engine for summaries.
#include "speech-encoder.h"
#include "whisper-encoder.h"
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <dlfcn.h>
#include <stdexcept>
#include <unistd.h>
namespace {
constexpr int64_t FRAMES=3000,MELS=128,HEARD=1500*1280;
std::string program,problem;bool loaded=false;
// As in litert_layout.h, litert_model_types.h.
struct Layout{unsigned rank:7,has_strides:1;int32_t dims[8];uint32_t strides[8];};
struct Type{int element;Layout layout;};static_assert(sizeof(Type)==72,"LiteRT's own size");
struct Lib{
 void* self=dlopen("libLiteRt.so",RTLD_NOW|RTLD_LOCAL);
 template<class... A> void call(const char* name,A... a)const{
  auto f=self?reinterpret_cast<int(*)(A...)>(dlsym(self,name)):nullptr;if(!f)throw std::runtime_error("LiteRT is not in this app");
  const int status=f(a...);if(status)throw std::runtime_error(std::string(name)+" "+std::to_string(status));
 }
};
// Low priority, half precision, OpenCL, and few steps at a time: whoever writes or scrolls comes first on the chip too.
constexpr char HOW[]="priority = 1\nprecision = 1\nbackend = 1\nkernel_batch_size = 4\n";
}
struct whisper_coreml_context{
 Lib lib;void *env=nullptr,*model=nullptr,*options=nullptr,*opaque=nullptr,*run=nullptr,*in=nullptr,*out=nullptr;
 explicit whisper_coreml_context(const char* path){
  lib.call("LiteRtCreateEnvironment",0,static_cast<const void*>(nullptr),&env);lib.call("LiteRtCreateModelFromFile",env,path,&model);
  lib.call("LiteRtCreateOptions",&options);lib.call("LiteRtSetOptionsHardwareAccelerators",options,2);
  lib.call("LiteRtCreateOpaqueOptions",static_cast<const char*>("gpu_options"),static_cast<void*>(strdup(HOW)),static_cast<void(*)(void*)>(std::free),&opaque);lib.call("LiteRtAddOpaqueOptions",options,opaque);
  lib.call("LiteRtCreateCompiledModel",env,model,options,&run);bool all=false;lib.call("LiteRtCompiledModelIsNonCpuFullyAccelerated",run,&all);if(!all)throw std::runtime_error("The chip cannot run all of it");
  const auto buffer=[&](const char* which,int32_t a,int32_t b){Type t{1,{}};t.layout.rank=4;const int32_t shape[]={1,1,a,b};std::memcpy(t.layout.dims,shape,sizeof shape);void *needs=nullptr,*made=nullptr;
   lib.call(which,run,size_t(0),size_t(0),&needs);lib.call("LiteRtCreateManagedTensorBufferFromRequirements",env,static_cast<const Type*>(&t),needs,&made);return made;};
  in=buffer("LiteRtGetCompiledModelInputBufferRequirements",FRAMES,MELS);out=buffer("LiteRtGetCompiledModelOutputBufferRequirements",1500,1280);
 }
 void work(const float* mel,float* heard){
  void* p=nullptr;lib.call("LiteRtLockTensorBuffer",in,&p,1);auto* to=static_cast<float*>(p);
  for(int64_t f=0;f<FRAMES;f++)for(int64_t m=0;m<MELS;m++)to[f*MELS+m]=mel[m*FRAMES+f];
  lib.call("LiteRtUnlockTensorBuffer",in);lib.call("LiteRtRunCompiledModel",run,size_t(0),size_t(1),&in,size_t(1),&out);
  lib.call("LiteRtLockTensorBuffer",out,&p,0);std::memcpy(heard,p,HEARD*sizeof(float));lib.call("LiteRtUnlockTensorBuffer",out);
  for(int64_t i=0;i<HEARD;i+=997)if(!std::isfinite(heard[i]))throw std::runtime_error("Not numbers");
 }
};
namespace som_speech {
void use_encoder(const std::string& p){program=p;problem.clear();loaded=false;}
bool encoder_loaded(){return loaded;}
std::string encoder_problem(){return problem.empty()?"No graphics chip for the speech model":problem;}
}
extern "C" {
whisper_coreml_context* whisper_coreml_init(const char*){
 if(program.empty())return nullptr;try{auto* c=new whisper_coreml_context(program.c_str());loaded=true;return c;}catch(const std::exception& e){problem=e.what();return nullptr;}
}
// The process ends with the engine, see SpeechGpuService, and the driver frees everything then.
void whisper_coreml_free(whisper_coreml_context* c){delete c;}
// whisper.cpp has no way to be told that this failed. The process ends, and the app goes on with the processor.
void whisper_coreml_encode(const whisper_coreml_context* c,int64_t frames,int64_t mels,float* mel,float* out){
 try{if(frames!=FRAMES||mels!=MELS)throw std::runtime_error("Another model");const_cast<whisper_coreml_context*>(c)->work(mel,out);}catch(...){_exit(7);}
}
}
