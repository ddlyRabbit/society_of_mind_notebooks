#include "speech-engine.h"
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <vector>
int main(int argc,char** argv) {
  if(argc<4) return 2;
  try {
    som_speech::Engine engine(argv[1],argv[2],4,false);
    std::vector<float> samples;
    for(int i=3;i<argc;i++){
    std::string spec=argv[i];bool probe=spec.rfind("probe:",0)==0;
    std::ifstream file(probe?spec.substr(6):spec, std::ios::binary);
    if(!file) return 2;
    samples.clear();
    unsigned char lo,hi;
    while(file.read(reinterpret_cast<char*>(&lo),1) && file.read(reinterpret_cast<char*>(&hi),1)) {
      if(samples.size()>=480000) throw std::runtime_error("Clip too large");
      auto n=static_cast<short>(static_cast<unsigned>(lo)|(static_cast<unsigned>(hi)<<8));samples.push_back(n/32768.f);
    }
    std::cout<<(probe?engine.probe_language(samples):engine.transcribe(samples,"auto"))<<"\n"<<std::flush;
    }
    std::cout<<engine.transcribe(std::vector<float>(16000),"auto")<<"\n";
    try { engine.transcribe({},"auto"); return 3; } catch(const std::invalid_argument&) {}
    engine.cancel();
    try { engine.transcribe(samples,"auto"); return 4; } catch(const std::runtime_error&) {}
    return 0;
  }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}
}
