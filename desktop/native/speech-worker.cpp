#include "worker-io.h"
#include "speech-engine.h"
#include "cards.h"
#include <cstring>
#include <cmath>
#ifdef SOM_SPEECH_NEURAL
#include "neural.h"
#include <cstdio>
#endif
// som-desktop-speech <model> <voice detector> <threads> [gpu|gpu-fast]. With gpu it answers
// only from a graphics chip, and exits with 7 when none can load the model. gpu:1 is the second
// one that --cards lists; the apps for Windows and Ubuntu name one. gpu-fast also
// asks for the chip's quicker attention, which the app tries on a Mac before it is used.
// On a Mac a Core ML model may follow gpu or gpu-fast: the encoder then runs on the Neural Engine.
// On Windows it is a folder made by prepare, and an NPU. cpu in their place leaves the rest to the processor.
// som-desktop-speech prepare <model> <parts> <folder> makes that model, and exits with 8 where
// there is no Neural Engine or NPU.
int som_wanted_chip=-1; // Read by the engine on Windows and Linux, see CMakeLists.txt.
int main(int argc,char**argv){
#ifdef SOM_SPEECH_NEURAL
 if(argc==5&&std::strcmp(argv[1],"prepare")==0){try{return neural_prepare(argv[2],argv[3],argv[4])?0:8;}catch(const std::exception& e){std::fprintf(stderr,"%s\n",e.what());return 9;}}
 const bool neural=argc==6;if(neural){
#ifdef _WIN32
  neural_use(argv[5],std::atoi(argv[3]));
#else
  neural_use(argv[5]);
#endif
  argc=std::strcmp(argv[4],"cpu")==0?4:5;}
#endif
 if(argc==2&&std::strcmp(argv[1],"--cards")==0)return print_cards();
 binary_stdio();if(argc!=4&&argc!=5)return 2;const int quick=argc==5?card_named(argv[4],"gpu-fast"):-2,plain=argc==5?card_named(argv[4],"gpu"):-2;const bool fast=quick>-2,gpu=fast||plain>-2;if(argc==5&&!gpu)return 2;
 if(!graphics_driver())return 7;
 try{int threads=std::stoi(argv[3]);if(threads<1||threads>16)return 2;som_speech::Engine e(argv[1],argv[2],threads,gpu);e.fast_attention(fast);som_wanted_chip=fast?quick:plain;
  if(gpu){try{e.require_gpu();}catch(...){return 7;}}
#ifdef SOM_SPEECH_NEURAL
  if(neural&&gpu&&!neural_loaded())return 7;
#endif
  for(;;){uint32_t kind,n;if(!read_u32(kind))break;if(!read_u32(n)||n<4||n>1920000||n%4||kind>1)return 3;
   auto b=read_bytes(n,1920000);std::vector<float> pcm(n/4);for(size_t i=0;i<pcm.size();i++){uint32_t bits=uint8_t(b[4*i])|(uint32_t(uint8_t(b[4*i+1]))<<8)|(uint32_t(uint8_t(b[4*i+2]))<<16)|(uint32_t(uint8_t(b[4*i+3]))<<24);std::memcpy(&pcm[i],&bits,4);if(!std::isfinite(pcm[i])||std::abs(pcm[i])>1.001)return 4;}
   if(kind==1&&pcm.size()!=128000)return 5;const std::string answer=kind==1?e.probe_language(pcm):e.transcribe(pcm,"auto");
#if defined(SOM_SPEECH_NEURAL)&&defined(_WIN32)
   if(neural&&neural_failed())return 7;
#endif
   write_bytes(answer);
  }
 }catch(...){return 6;}return 0;
}
