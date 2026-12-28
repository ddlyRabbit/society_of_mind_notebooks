#include "worker-io.h"
#include "speech-engine.h"
#include <cstring>
#include <cmath>
// som-desktop-speech <model> <voice detector> <threads> [gpu|gpu-fast]. With gpu it answers
// only from a graphics chip, and exits with 7 when none can load the model. gpu-fast also
// asks for the chip's quicker attention, which the app tries on a Mac before it is used.
int main(int argc,char**argv){
 binary_stdio();if(argc!=4&&argc!=5)return 2;const bool fast=argc==5&&std::strcmp(argv[4],"gpu-fast")==0,gpu=fast||(argc==5&&std::strcmp(argv[4],"gpu")==0);if(argc==5&&!gpu)return 2;
 try{int threads=std::stoi(argv[3]);if(threads<1||threads>16)return 2;som_speech::Engine e(argv[1],argv[2],threads,gpu);e.fast_attention(fast);
  if(gpu){try{e.require_gpu();}catch(...){return 7;}}
  for(;;){uint32_t kind,n;if(!read_u32(kind))break;if(!read_u32(n)||n<4||n>1920000||n%4||kind>1)return 3;
   auto b=read_bytes(n,1920000);std::vector<float> pcm(n/4);for(size_t i=0;i<pcm.size();i++){uint32_t bits=uint8_t(b[4*i])|(uint32_t(uint8_t(b[4*i+1]))<<8)|(uint32_t(uint8_t(b[4*i+2]))<<16)|(uint32_t(uint8_t(b[4*i+3]))<<24);std::memcpy(&pcm[i],&bits,4);if(!std::isfinite(pcm[i])||std::abs(pcm[i])>1.001)return 4;}
   if(kind==1&&pcm.size()!=128000)return 5;write_bytes(kind==1?e.probe_language(pcm):e.transcribe(pcm,"auto"));
  }
 }catch(...){return 6;}return 0;
}
