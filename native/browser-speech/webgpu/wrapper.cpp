// Thin browser ABI around the exact product native speech-engine. The local
// dedicated worker mounts read-only verified File objects in WORKERFS. No
// alternate weights, translation, custom decoding or network inference.
#include "speech-engine.h"
#include <emscripten.h>
#include <memory>
#include <string>
#include <vector>
#ifdef SOM_SPEECH_WEBGPU
#include "ggml-backend.h"
extern "C" uint32_t som_webgpu_completed_graphs();
#endif
namespace { std::unique_ptr<som_speech::Engine> engine; std::string result;
const char* failure(){result="{\"error\":\"Local selected speech engine failed; recording retained\"}";return result.c_str();}
}
extern "C" {
#ifdef SOM_SPEECH_WEBGPU
EMSCRIPTEN_KEEPALIVE int som_gpu_probe(){
 try { ggml_backend_load_all(); for(size_t i=0;i<ggml_backend_dev_count();i++){
  auto type=ggml_backend_dev_type(ggml_backend_dev_get(i));
  if(type==GGML_BACKEND_DEVICE_TYPE_GPU||type==GGML_BACKEND_DEVICE_TYPE_IGPU)return 1;
 } } catch(...){} return 0;
}
EMSCRIPTEN_KEEPALIVE uint32_t som_gpu_graph_count(){return som_webgpu_completed_graphs();}
#endif
EMSCRIPTEN_KEEPALIVE int som_init(){try{
#ifdef SOM_SPEECH_WEBGPU
 if(!som_gpu_probe())return 0;
 const bool gpu=true;
#else
 const bool gpu=false;
#endif
 engine=std::make_unique<som_speech::Engine>("/models/thewhisper.ggml","/models/silero.bin",1,gpu);return 1;
}catch(...){engine.reset();return 0;}}
EMSCRIPTEN_KEEPALIVE const char* som_transcribe(const float* pcm,int count){if(!engine||!pcm||count<1||count>480000)return failure();try{result=engine->transcribe(std::vector<float>(pcm,pcm+count),"auto");return result.c_str();}catch(...){return failure();}}
EMSCRIPTEN_KEEPALIVE const char* som_probe(const float* pcm,int count){if(!engine||!pcm||count!=128000)return failure();try{result=engine->probe_language(std::vector<float>(pcm,pcm+count));return result.c_str();}catch(...){return failure();}}
EMSCRIPTEN_KEEPALIVE void som_close(){engine.reset();result.clear();}
}
