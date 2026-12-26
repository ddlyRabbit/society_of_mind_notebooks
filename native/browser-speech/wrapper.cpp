// Thin browser ABI around the exact product native speech-engine. The local
// dedicated worker mounts read-only verified File objects in WORKERFS. No
// alternate weights, translation, custom decoding or network inference.
#include "speech-engine.h"
#include <emscripten.h>
#include <memory>
#include <string>
#include <vector>
namespace { std::unique_ptr<som_speech::Engine> engine; std::string result;
const char* failure(){result="{\"error\":\"Local selected speech engine failed; recording retained\"}";return result.c_str();}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE int som_init(){try{engine=std::make_unique<som_speech::Engine>("/models/thewhisper.ggml","/models/silero.bin",1,false);return 1;}catch(...){engine.reset();return 0;}}
EMSCRIPTEN_KEEPALIVE const char* som_transcribe(const float* pcm,int count){if(!engine||!pcm||count<1||count>480000)return failure();try{result=engine->transcribe(std::vector<float>(pcm,pcm+count),"auto");return result.c_str();}catch(...){return failure();}}
EMSCRIPTEN_KEEPALIVE const char* som_probe(const float* pcm,int count){if(!engine||!pcm||count!=128000)return failure();try{result=engine->probe_language(std::vector<float>(pcm,pcm+count));return result.c_str();}catch(...){return failure();}}
EMSCRIPTEN_KEEPALIVE void som_close(){engine.reset();result.clear();}
}
