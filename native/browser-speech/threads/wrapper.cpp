// Threaded browser build of the same speech engine, for a cross-origin isolated
// page. Work runs on its own thread so the module's main thread stays free to
// start the others and to serve file reads.
#include "speech-engine.h"
#include <emscripten.h>
#include <atomic>
#include <memory>
#include <string>
#include <thread>
#include <vector>
namespace { std::unique_ptr<som_speech::Engine> engine; std::string result; std::atomic<int> state{0};
void fail(){result="{\"error\":\"Local selected speech engine failed; recording retained\"}";}
template<class F> int run(F f){if(state.load()==1)return 0;state=1;std::thread([f]{try{f();}catch(...){fail();}state=2;}).detach();return 1;}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE int som_start_init(int threads){return run([threads]{engine=std::make_unique<som_speech::Engine>("/models/thewhisper.ggml","/models/silero.bin",threads,false);result="{}";});}
EMSCRIPTEN_KEEPALIVE int som_start_transcribe(const float* pcm,int count){if(!engine||!pcm||count<1||count>480000)return 0;return run([pcm,count]{result=engine->transcribe(std::vector<float>(pcm,pcm+count),"auto");});}
EMSCRIPTEN_KEEPALIVE int som_start_probe(const float* pcm,int count){if(!engine||!pcm||count!=128000)return 0;return run([pcm,count]{result=engine->probe_language(std::vector<float>(pcm,pcm+count));});}
EMSCRIPTEN_KEEPALIVE int som_state(){return state.load();}
EMSCRIPTEN_KEEPALIVE const char* som_result(){return result.c_str();}
}
